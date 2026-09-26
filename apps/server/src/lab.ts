// SPIKE T4/T5 — código descartável. Mede o que o proxy do Discord deixa passar
// (tamanho de mensagem, vazão, ociosidade, cabeçalhos) e guarda os resultados em disco.
// Só é registrado com LAB=1; remover depois que docs/medicoes.md estiver preenchido.
import { mkdirSync, writeFileSync } from 'node:fs';
import type { IncomingHttpHeaders, IncomingMessage } from 'node:http';
import { join } from 'node:path';
import type { FastifyBaseLogger, FastifyInstance } from 'fastify';
import { type RawData, WebSocket, WebSocketServer } from 'ws';
import type { UpgradeHandler } from './app.ts';
import type { Config } from './config.ts';

const MiB = 1024 * 1024;
const MAX_LAB_MESSAGE = 64 * MiB;
const STREAM_HIGH_WATER = 8 * MiB;

const VISIBLE_HEADERS = [
  'host',
  'origin',
  'user-agent',
  'forwarded',
  'via',
  'x-forwarded-for',
  'x-forwarded-host',
  'x-forwarded-proto',
  'x-real-ip',
  'cf-connecting-ip',
  'cf-ipcountry',
  'cf-ray',
  'sec-websocket-extensions',
];

/** Nomes de todos os cabeçalhos + valores só dos que não são sensíveis. */
export function describeHeaders(headers: IncomingHttpHeaders) {
  const values: Record<string, string> = {};
  for (const [name, value] of Object.entries(headers)) {
    const visible =
      VISIBLE_HEADERS.includes(name) || name.startsWith('x-discord') || name.startsWith('x-signature');
    if (visible && value !== undefined) values[name] = Array.isArray(value) ? value.join(', ') : value;
  }
  return { names: Object.keys(headers).sort(), values };
}

function clamp(value: unknown, min: number, max: number, fallback: number): number {
  const n = Number(value);
  return Number.isFinite(n) ? Math.min(max, Math.max(min, n)) : fallback;
}

function byteLength(data: RawData): number {
  if (Array.isArray(data)) return data.reduce((sum, b) => sum + b.length, 0);
  return data instanceof ArrayBuffer ? data.byteLength : data.length;
}

function send(ws: WebSocket, msg: object): void {
  if (ws.readyState === WebSocket.OPEN) ws.send(JSON.stringify(msg));
}

/**
 * Simula um transmissor: `fps` mensagens binárias por segundo somando `mbps`.
 * Cada mensagem começa com seq (u32) + horário de envio (f64) para o cliente medir atraso e buracos.
 */
function startStream(ws: WebSocket, mbps: number, fps: number, seconds: number): () => void {
  const size = Math.max(16, Math.round((mbps * 1e6) / 8 / fps));
  const startedAt = Date.now();
  const total = Math.round(seconds * fps);
  let seq = 0;
  let skipped = 0;
  let maxBuffered = 0;

  // O timer do Windows tem ~15,6 ms de resolução: um setInterval de 33 ms vira ~47 ms.
  // Por isso cada tick envia o que "já devia ter saído" desde o início, mantendo a taxa média exata.
  const timer = setInterval(() => {
    if (ws.readyState !== WebSocket.OPEN) {
      clearInterval(timer);
      return;
    }
    const due = Math.min(total, Math.floor(((Date.now() - startedAt) / 1000) * fps));
    while (seq + skipped < due) {
      maxBuffered = Math.max(maxBuffered, ws.bufferedAmount);
      if (ws.bufferedAmount > STREAM_HIGH_WATER) {
        skipped++;
        continue;
      }
      const buf = Buffer.alloc(size, 0x33);
      buf.writeUInt32BE(seq++, 0);
      buf.writeDoubleBE(Date.now(), 4);
      ws.send(buf);
    }
    if (seq + skipped >= total) {
      clearInterval(timer);
      send(ws, { op: 'stream-done', sent: seq, skipped, maxBuffered, size });
    }
  }, 5);

  return () => clearInterval(timer);
}

function onConnection(ws: WebSocket, req: IncomingMessage, log: FastifyBaseLogger): void {
  const headers = describeHeaders(req.headers);
  log.info({ headers: headers.values }, 'lab: WS conectado');
  let stopStream: (() => void) | null = null;

  ws.on('message', (data, isBinary) => {
    if (isBinary) {
      send(ws, { op: 'got', size: byteLength(data) });
      return;
    }
    let msg: { op?: string; [k: string]: unknown };
    try {
      msg = JSON.parse(data.toString());
    } catch {
      return;
    }
    switch (msg.op) {
      case 'hello':
        send(ws, { op: 'hello', headers, serverMs: Date.now() });
        break;
      case 'ping':
        send(ws, { op: 'pong', t: msg.t, s: Date.now() });
        break;
      case 'down': {
        const size = clamp(msg.size, 1, MAX_LAB_MESSAGE, 1024);
        ws.send(Buffer.alloc(size, 0x5a));
        break;
      }
      case 'stream':
        stopStream?.();
        stopStream = startStream(
          ws,
          clamp(msg.mbps, 0.5, 50, 10),
          clamp(msg.fps, 1, 60, 30),
          clamp(msg.seconds, 1, 300, 120),
        );
        break;
      // 'idle-start' e qualquer outra coisa: silêncio de propósito (teste de ociosidade).
    }
  });

  ws.on('close', (code) => {
    stopStream?.();
    log.info({ code }, 'lab: WS fechado');
  });
}

export function registerLab(
  app: FastifyInstance,
  config: Config,
  upgradeHandlers: Map<string, UpgradeHandler>,
): void {
  app.log.warn('LAB=1: rotas /lab/* habilitadas (spike, não use em produção)');

  app.get('/lab/headers', async (req) => describeHeaders(req.headers));

  app.post<{ Body: { label?: unknown } }>('/lab/results', async (req, reply) => {
    if (typeof req.body !== 'object' || req.body === null) {
      return reply.code(400).send({ error: 'JSON esperado' });
    }
    const label = String(req.body.label ?? 'sem-rotulo')
      .toLowerCase()
      .replace(/[^a-z0-9-]+/g, '-')
      .slice(0, 40);
    const file = `${new Date().toISOString().replace(/[:.]/g, '-')}-${label}.json`;
    mkdirSync(config.labResultsDir, { recursive: true });
    writeFileSync(join(config.labResultsDir, file), JSON.stringify(req.body, null, 2));
    app.log.info({ file }, 'lab: resultado salvo');
    return { ok: true, file };
  });

  const wss = new WebSocketServer({
    noServer: true,
    perMessageDeflate: false,
    maxPayload: MAX_LAB_MESSAGE,
  });
  upgradeHandlers.set('/lab/ws', (req, socket, head) => {
    wss.handleUpgrade(req, socket, head, (ws) => onConnection(ws, req, app.log));
  });
  app.addHook('preClose', async () => {
    for (const client of wss.clients) client.terminate();
    wss.close();
  });
}
