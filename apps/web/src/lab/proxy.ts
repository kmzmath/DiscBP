// SPIKE T4 — mede o caminho de rede até o servidor (dentro do Discord: via proxy discordsays.com).
type Log = (line: string) => void;

const KiB = 1024;
const MiB = 1024 * KiB;
export const SIZES = [64 * KiB, 256 * KiB, 1 * MiB, 2 * MiB, 4 * MiB, 8 * MiB];

export interface ProxyOptions {
  streamMbps: number;
  streamSeconds: number;
  idleSeconds: number;
}

export interface TransferResult {
  size: number;
  ok: boolean;
  ms: number | null;
  error?: string;
}

export interface ProxyResults {
  connectMs: number | null;
  wsHeaders: unknown;
  httpHeaders: unknown;
  rtt: { samples: number; minMs: number; medianMs: number; p95Ms: number } | null;
  upload: TransferResult[];
  download: TransferResult[];
  stream: StreamResult | { error: string } | null;
  idle: { seconds: number; survived: boolean; closeCode: number | null; closedAfterS: number | null } | null;
}

export interface StreamResult {
  requestedMbps: number;
  seconds: number;
  received: number;
  serverSent: number | null;
  serverSkipped: number | null;
  serverMaxBufferedKiB: number | null;
  missingSeq: number;
  achievedMbps: number;
  gapP95Ms: number;
  gapMaxMs: number;
  /** Atraso relativo ao menor atraso visto (cancela diferença de relógio): mostra fila acumulando. */
  queueDelayP95Ms: number;
  queueDelayMaxMs: number;
}

class ClosedError extends Error {
  constructor(readonly code: number) {
    super(`conexão fechada (código ${code})`);
  }
}

function wsUrl(): string {
  return `${location.protocol === 'https:' ? 'wss:' : 'ws:'}//${location.host}/lab/ws`;
}

function openSocket(timeoutMs = 10_000): Promise<WebSocket> {
  return new Promise((resolve, reject) => {
    const ws = new WebSocket(wsUrl());
    ws.binaryType = 'arraybuffer';
    const timer = setTimeout(() => {
      ws.close();
      reject(new Error('timeout ao conectar'));
    }, timeoutMs);
    ws.addEventListener('open', () => {
      clearTimeout(timer);
      resolve(ws);
    });
    ws.addEventListener('close', (ev) => {
      clearTimeout(timer);
      reject(new ClosedError(ev.code)); // ignorado se já abriu
    });
  });
}

type Msg = { json?: any; bin?: ArrayBuffer };

function nextMessage(ws: WebSocket, accept: (m: Msg) => boolean, timeoutMs: number): Promise<Msg> {
  return new Promise((resolve, reject) => {
    const cleanup = () => {
      clearTimeout(timer);
      ws.removeEventListener('message', onMessage);
      ws.removeEventListener('close', onClose);
    };
    const onMessage = (ev: MessageEvent) => {
      const m: Msg = typeof ev.data === 'string' ? { json: JSON.parse(ev.data) } : { bin: ev.data as ArrayBuffer };
      if (accept(m)) {
        cleanup();
        resolve(m);
      }
    };
    const onClose = (ev: CloseEvent) => {
      cleanup();
      reject(new ClosedError(ev.code));
    };
    const timer = setTimeout(() => {
      cleanup();
      reject(new Error(`timeout (${timeoutMs / 1000} s)`));
    }, timeoutMs);
    if (ws.readyState !== WebSocket.OPEN) {
      cleanup();
      reject(new Error('socket não está aberto'));
      return;
    }
    ws.addEventListener('message', onMessage);
    ws.addEventListener('close', onClose);
  });
}

function percentile(values: number[], p: number): number {
  if (values.length === 0) return 0;
  const sorted = [...values].sort((a, b) => a - b);
  return sorted[Math.min(sorted.length - 1, Math.floor((p / 100) * sorted.length))]!;
}

const fmtSize = (n: number) => (n >= MiB ? `${n / MiB} MiB` : `${n / KiB} KiB`);

async function measureRtt(ws: WebSocket, count: number): Promise<ProxyResults['rtt']> {
  const samples: number[] = [];
  for (let i = 0; i < count; i++) {
    const t = performance.now();
    ws.send(JSON.stringify({ op: 'ping', t }));
    await nextMessage(ws, (m) => m.json?.op === 'pong' && m.json.t === t, 5000);
    samples.push(performance.now() - t);
  }
  return {
    samples: samples.length,
    minMs: +Math.min(...samples).toFixed(1),
    medianMs: +percentile(samples, 50).toFixed(1),
    p95Ms: +percentile(samples, 95).toFixed(1),
  };
}

/** Roda `fn` num socket vivo; se o teste derrubar a conexão, registra o código e reabre para o próximo. */
async function transfers(
  label: string,
  log: Log,
  state: { ws: WebSocket },
  run: (ws: WebSocket, size: number) => Promise<void>,
): Promise<TransferResult[]> {
  const out: TransferResult[] = [];
  for (const size of SIZES) {
    if (state.ws.readyState !== WebSocket.OPEN) state.ws = await openSocket();
    const t0 = performance.now();
    try {
      await run(state.ws, size);
      const ms = +(performance.now() - t0).toFixed(0);
      out.push({ size, ok: true, ms });
      log(`  ${label} ${fmtSize(size)}: ok em ${ms} ms`);
    } catch (e) {
      out.push({ size, ok: false, ms: null, error: String(e instanceof Error ? e.message : e) });
      log(`  ${label} ${fmtSize(size)}: FALHOU — ${e instanceof Error ? e.message : e}`);
    }
  }
  return out;
}

async function runStream(ws: WebSocket, mbps: number, seconds: number, log: Log): Promise<StreamResult> {
  const fps = 30;
  const arrivals: number[] = [];
  const delays: number[] = [];
  let bytes = 0;
  let lastSeq = -1;
  let missing = 0;
  let done: any = null;

  await new Promise<void>((resolve, reject) => {
    const cleanup = () => {
      clearTimeout(timer);
      ws.removeEventListener('message', onMessage);
      ws.removeEventListener('close', onClose);
    };
    const onMessage = (ev: MessageEvent) => {
      if (typeof ev.data === 'string') {
        const msg = JSON.parse(ev.data);
        if (msg.op === 'stream-done') {
          done = msg;
          cleanup();
          resolve();
        }
        return;
      }
      const buf = ev.data as ArrayBuffer;
      const view = new DataView(buf);
      const seq = view.getUint32(0);
      const sentMs = view.getFloat64(4);
      if (seq !== lastSeq + 1) missing += seq - lastSeq - 1;
      lastSeq = seq;
      arrivals.push(performance.now());
      delays.push(Date.now() - sentMs);
      bytes += buf.byteLength;
      if (arrivals.length % (fps * 10) === 0) log(`  stream: ${arrivals.length / fps} s recebidos…`);
    };
    const onClose = (ev: CloseEvent) => {
      cleanup();
      reject(new ClosedError(ev.code));
    };
    const timer = setTimeout(() => {
      cleanup();
      resolve(); // sem stream-done: resultado parcial
    }, (seconds + 20) * 1000);
    ws.addEventListener('message', onMessage);
    ws.addEventListener('close', onClose);
    ws.send(JSON.stringify({ op: 'stream', mbps, fps, seconds }));
  });

  const gaps = arrivals.slice(1).map((t, i) => t - arrivals[i]!);
  const minDelay = Math.min(...delays);
  const queue = delays.map((d) => d - minDelay);
  const spanS = arrivals.length > 1 ? (arrivals.at(-1)! - arrivals[0]!) / 1000 : 0;
  return {
    requestedMbps: mbps,
    seconds,
    received: arrivals.length,
    serverSent: done?.sent ?? null,
    serverSkipped: done?.skipped ?? null,
    serverMaxBufferedKiB: done ? Math.round(done.maxBuffered / KiB) : null,
    missingSeq: missing,
    achievedMbps: spanS > 0 ? +((bytes * 8) / spanS / 1e6).toFixed(2) : 0,
    gapP95Ms: +percentile(gaps, 95).toFixed(1),
    gapMaxMs: +Math.max(0, ...gaps).toFixed(1),
    queueDelayP95Ms: +percentile(queue, 95).toFixed(1),
    queueDelayMaxMs: +Math.max(0, ...queue).toFixed(1),
  };
}

/** Abre um socket, fica calado por `seconds` e confere se ele ainda responde. */
async function runIdle(seconds: number): Promise<NonNullable<ProxyResults['idle']>> {
  const ws = await openSocket();
  const t0 = performance.now();
  let closeCode: number | null = null;
  let closedAfterS: number | null = null;
  ws.addEventListener('close', (ev) => {
    closeCode = ev.code;
    closedAfterS = +((performance.now() - t0) / 1000).toFixed(1);
  });
  ws.send(JSON.stringify({ op: 'idle-start' }));
  await new Promise((r) => setTimeout(r, seconds * 1000));
  let survived = false;
  if (ws.readyState === WebSocket.OPEN) {
    try {
      ws.send(JSON.stringify({ op: 'ping', t: 1 }));
      await nextMessage(ws, (m) => m.json?.op === 'pong', 5000);
      survived = true;
    } catch {
      /* fechou ou não respondeu */
    }
  }
  ws.close();
  return { seconds, survived, closeCode, closedAfterS };
}

export async function runProxyTests(opts: ProxyOptions, log: Log): Promise<ProxyResults> {
  const results: ProxyResults = {
    connectMs: null,
    wsHeaders: null,
    httpHeaders: null,
    rtt: null,
    upload: [],
    download: [],
    stream: null,
    idle: null,
  };

  // O teste de ociosidade roda em paralelo, num socket próprio, para não somar ao tempo total.
  log(`Ociosidade: socket calado por ${opts.idleSeconds} s (em paralelo)…`);
  const idle = runIdle(opts.idleSeconds).catch((e) => ({
    seconds: opts.idleSeconds,
    survived: false,
    closeCode: e instanceof ClosedError ? e.code : null,
    closedAfterS: null,
  }));

  try {
    results.httpHeaders = await (await fetch('/lab/headers')).json();
  } catch (e) {
    log(`GET /lab/headers falhou: ${e}`);
  }

  const t0 = performance.now();
  const state = { ws: await openSocket() };
  results.connectMs = +(performance.now() - t0).toFixed(0);
  state.ws.send(JSON.stringify({ op: 'hello' }));
  results.wsHeaders = (await nextMessage(state.ws, (m) => m.json?.op === 'hello', 5000)).json.headers;
  log(`Conectado em ${results.connectMs} ms.`);

  results.rtt = await measureRtt(state.ws, 20);
  log(`RTT: mediana ${results.rtt!.medianMs} ms, p95 ${results.rtt!.p95Ms} ms.`);

  log('Upload (cliente → servidor):');
  results.upload = await transfers('↑', log, state, async (ws, size) => {
    ws.send(new Uint8Array(size));
    await nextMessage(ws, (m) => m.json?.op === 'got' && m.json.size === size, 30_000);
  });

  log('Download (servidor → cliente):');
  results.download = await transfers('↓', log, state, async (ws, size) => {
    ws.send(JSON.stringify({ op: 'down', size }));
    const m = await nextMessage(ws, (msg) => msg.bin !== undefined, 30_000);
    if (m.bin!.byteLength !== size) throw new Error(`chegaram ${m.bin!.byteLength} bytes`);
  });

  log(`Vazão: ${opts.streamMbps} Mbps por ${opts.streamSeconds} s (30 msg/s)…`);
  try {
    if (state.ws.readyState !== WebSocket.OPEN) state.ws = await openSocket();
    results.stream = await runStream(state.ws, opts.streamMbps, opts.streamSeconds, log);
    const s = results.stream;
    log(`  recebido ${s.achievedMbps} Mbps; fila p95 ${s.queueDelayP95Ms} ms, máx ${s.queueDelayMaxMs} ms; intervalo máx ${s.gapMaxMs} ms.`);
  } catch (e) {
    results.stream = { error: String(e instanceof Error ? e.message : e) };
    log(`  FALHOU — ${results.stream.error}`);
  }
  state.ws.close();

  log('Aguardando o teste de ociosidade terminar…');
  results.idle = await idle;
  log(results.idle.survived ? `Ociosidade: sobreviveu a ${opts.idleSeconds} s.` : `Ociosidade: caiu (código ${results.idle.closeCode}, após ${results.idle.closedAfterS} s).`);

  return results;
}
