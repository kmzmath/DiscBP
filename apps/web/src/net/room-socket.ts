// Conexão com /ws: hello com passe novo a cada conexão, ping periódico (o proxy/túnel derruba WS calado em ~125 s),
// estimativa do relógio do servidor e reconexão com espera crescente.
import { type ClientMessage, CloseCode, PING_INTERVAL_MS, type ServerMessage } from '@telao/protocol';
import { withTimeout } from './timeout.ts';

export type SocketStatus = 'connecting' | 'open' | 'reconnecting' | 'stopped';

/** Erro de `getPass` que não adianta repetir (ex.: sem permissão). A mensagem vai para o usuário. */
export class FatalError extends Error {}

export interface RoomSocketOptions {
  url: string;
  /** Chamado a cada (re)conexão: o passe dura 5 min, então sempre pede um novo. */
  getPass: () => Promise<string>;
  onMessage: (msg: ServerMessage) => void;
  onBinary?: (data: ArrayBuffer) => void;
  onStatus?: (status: SocketStatus, detail?: string) => void;
  pingIntervalMs?: number;
  backoffMs?: (attempt: number) => number;
  connectTimeoutMs?: number;
  responseTimeoutMs?: number;
}

/** Fechamentos em que reconectar não adianta (ou atrapalha: duas abas se derrubando em loop). */
const FATAL: Record<number, string> = {
  [CloseCode.RoomBusy]: 'Esta call já tem quatro transmissões. Aguarde alguém encerrar e tente novamente.',
  [CloseCode.Forbidden]: 'sem permissão para esta sala',
  [CloseCode.Replaced]: 'você abriu o Telão em outro lugar',
  [CloseCode.RoomClosed]: 'a sala foi encerrada',
};

/** Motivos de fechamento com explicação própria (mesmo texto do servidor, voice-watch.ts). */
const FATAL_REASONS: Record<string, string> = {
  'left-voice': 'Você saiu do canal de voz da call: a transmissão foi encerrada.',
};

const defaultBackoff =(attempt: number) => Math.min(10_000, 500 * 2 ** (attempt - 1)) * (0.8 + Math.random() * 0.4);

/** Quantas amostras de ping guardar para estimar o relógio (usa a de menor RTT, estilo NTP). */
const CLOCK_SAMPLES = 8;

export class RoomSocket {
  rttMs: number | null = null;
  private clockOffsetMs = 0;
  private samples: Array<{ rtt: number; offset: number }> = [];
  private ws: WebSocket | null = null;
  private attempt = 0;
  private stopped = false;
  private pingTimer: ReturnType<typeof setInterval> | undefined;
  private retryTimer: ReturnType<typeof setTimeout> | undefined;
  private helloTimer: ReturnType<typeof setTimeout> | undefined;
  private generation = 0;
  private lastReceivedAt = 0;

  constructor(private readonly opts: RoomSocketOptions) {}

  start(): void {
    this.stopped = false;
    void this.connect();
  }

  stop(): void {
    this.stopped = true;
    this.generation++;
    clearInterval(this.pingTimer);
    clearTimeout(this.retryTimer);
    clearTimeout(this.helloTimer);
    if (this.ws) this.ws.onclose = null;
    try { this.ws?.close(1000, 'bye'); } catch {}
    this.ws = null;
    this.notify(() => this.opts.onStatus?.('stopped'));
  }

  send(msg: ClientMessage): void {
    if (this.ws?.readyState === WebSocket.OPEN) this.ws.send(JSON.stringify(msg));
  }

  sendBinary(data: BufferSource): boolean {
    if (this.ws?.readyState !== WebSocket.OPEN) return false;
    this.ws.send(data);
    return true;
  }

  /** Bytes esperando para sair (backpressure do transmissor). */
  get bufferedAmount(): number {
    return this.ws?.bufferedAmount ?? 0;
  }

  /** Estimativa do relógio do servidor (ms), usada para medir latência de ponta a ponta. */
  serverNow(): number {
    return Date.now() + this.clockOffsetMs;
  }

  /** Avisos para a interface: um erro lá é registrado e não interrompe a conexão (incidente de 28/09/2026). */
  private notify(callback: () => void): void {
    try {
      callback();
    } catch (error) {
      console.error('[telão] erro ao tratar aviso da conexão:', error);
    }
  }

  private async connect(): Promise<void> {
    const generation = ++this.generation;
    // Nas reconexões, o 'reconnecting' (com o motivo) já foi avisado por scheduleRetry.
    if (this.attempt === 0) this.notify(() => this.opts.onStatus?.('connecting'));
    let pass: string;
    try {
      pass = await withTimeout(this.opts.getPass(), this.opts.connectTimeoutMs ?? 20_000, 'O servidor não respondeu ao pedido de entrada.');
    } catch (e) {
      if (this.stopped || generation !== this.generation) return;
      if (e instanceof FatalError) {
        this.stopped = true;
        const detail = e.message;
        this.notify(() => this.opts.onStatus?.('stopped', detail));
        return;
      }
      this.scheduleRetry(e instanceof Error ? e.message : String(e));
      return;
    }
    if (this.stopped || generation !== this.generation) return;

    const ws = new WebSocket(this.opts.url);
    ws.binaryType = 'arraybuffer';
    this.ws = ws;
    this.helloTimer = setTimeout(() => this.reconnect('O servidor não respondeu à abertura da conexão.'), this.opts.connectTimeoutMs ?? 20_000);

    ws.onopen = () => ws.send(JSON.stringify({ t: 'hello', v: 1, pass } satisfies ClientMessage));
    ws.onmessage = (ev: MessageEvent) => {
      if (this.stopped || generation !== this.generation || this.ws !== ws) return;
      this.lastReceivedAt = Date.now();
      if (typeof ev.data !== 'string') {
        const data = ev.data as ArrayBuffer;
        this.notify(() => this.opts.onBinary?.(data));
        return;
      }
      const msg = JSON.parse(ev.data) as ServerMessage;
      if (msg.t === 'welcome') {
        clearTimeout(this.helloTimer);
        this.attempt = 0;
        this.notify(() => this.opts.onStatus?.('open'));
        this.startPing();
      } else if (msg.t === 'pong') {
        this.updateClock(msg.c, msg.s);
      }
      this.notify(() => this.opts.onMessage(msg));
    };
    ws.onclose = (ev: CloseEvent) => {
      if (generation !== this.generation || this.ws !== ws) return;
      clearTimeout(this.helloTimer);
      clearInterval(this.pingTimer);
      if (this.ws === ws) this.ws = null;
      if (this.stopped) return;
      const fatal = FATAL[ev.code] && (FATAL_REASONS[ev.reason] ?? FATAL[ev.code]);
      if (fatal) {
        this.stopped = true;
        this.notify(() => this.opts.onStatus?.('stopped', fatal));
        return;
      }
      this.scheduleRetry(`conexão caiu (código ${ev.code})`);
    };
  }

  private reconnect(detail: string): void {
    if (this.stopped) return;
    this.generation++;
    clearTimeout(this.helloTimer);
    clearInterval(this.pingTimer);
    const ws = this.ws;
    this.ws = null;
    if (ws) { ws.onclose = null; ws.onmessage = null; try { ws.close(); } catch {} }
    this.scheduleRetry(detail);
  }

  private scheduleRetry(detail: string): void {
    if (this.stopped) return;
    this.attempt++;
    this.notify(() => this.opts.onStatus?.('reconnecting', detail));
    const backoff = this.opts.backoffMs ?? defaultBackoff;
    this.retryTimer = setTimeout(() => void this.connect(), backoff(this.attempt));
  }

  private startPing(): void {
    clearInterval(this.pingTimer);
    const ping = () => {
      if (Date.now() - this.lastReceivedAt > (this.opts.responseTimeoutMs ?? 45_000)) {
        this.reconnect('A conexão deixou de responder.');
        return;
      }
      this.send({ t: 'ping', c: Date.now() });
    };
    ping(); // primeira amostra de relógio logo de cara
    this.pingTimer = setInterval(ping, this.opts.pingIntervalMs ?? PING_INTERVAL_MS);
  }

  private updateClock(sentAt: number, serverAt: number): void {
    const now = Date.now();
    const rtt = now - sentAt;
    this.rttMs = rtt;
    this.samples.push({ rtt, offset: serverAt - (sentAt + rtt / 2) });
    if (this.samples.length > CLOCK_SAMPLES) this.samples.shift();
    this.clockOffsetMs = this.samples.reduce((best, s) => (s.rtt < best.rtt ? s : best)).offset;
  }
}
