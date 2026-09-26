import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { FromWorker, ToWorker } from '../src/media/broadcaster-messages.ts';

const socketState = vi.hoisted(() => ({ onStatus: null as null | ((status: string, detail?: string) => void) }));
vi.mock('../src/net/room-socket.ts', () => ({
  FatalError: class extends Error {},
  RoomSocket: class {
    constructor(opts: { onStatus: typeof socketState.onStatus }) { socketState.onStatus = opts.onStatus; }
    start() { socketState.onStatus?.('open'); }
    stop() { socketState.onStatus?.('stopped'); }
    send() {}
    bufferedAmount = 0;
    rttMs = null;
  },
}));

beforeEach(() => { vi.resetModules(); vi.useFakeTimers(); });
afterEach(() => { vi.clearAllTimers(); vi.useRealTimers(); vi.unstubAllGlobals(); });

async function setup() {
  const messages: FromWorker[] = [];
  const ctx = { postMessage: (m: FromWorker) => messages.push(m), onmessage: null as null | ((e: { data: ToWorker }) => void) };
  vi.stubGlobal('self', ctx);
  await import('../src/media/broadcaster.worker.ts');
  let controller!: ReadableStreamDefaultController<VideoFrame>;
  const readable = new ReadableStream<VideoFrame>({ start(c) { controller = c; } });
  ctx.onmessage!({ data: { type: 'start', readable, startedAtMs: performance.timeOrigin + performance.now(),
    preset: '720p30', wsUrl: 'ws://localhost/ws', roomId: 'teste', session: 'teste', firstPass: 'teste' } });
  return { messages, controller, send: (data: ToWorker) => ctx.onmessage!({ data }) };
}

describe('motivo de encerramento da transmissão', () => {
  it('informa quando o fluxo de captura acaba, sem confundir com parada manual', async () => {
    const t = await setup();
    t.controller.close();
    await vi.waitFor(() => expect(t.messages).toContainEqual({ type: 'ended', reason: 'capture-ended' }));
  });

  it('preserva falha de leitura como motivo distinto de fim normal', async () => {
    const t = await setup();
    t.controller.error(new Error('detalhe interno'));
    await vi.waitFor(() => expect(t.messages).toContainEqual({ type: 'ended', reason: 'capture-read-error' }));
    expect(t.messages).not.toContainEqual({ type: 'ended', reason: 'capture-ended' });
  });

  it.each(['capture-ended', 'user-stop'] as const)('preserva o motivo %s recebido da página', async reason => {
    const t = await setup();
    t.send(reason === 'user-stop' ? { type: 'stop' } : { type: 'stop', reason });
    await vi.waitFor(() => expect(t.messages).toContainEqual({ type: 'ended', reason }));
    expect(t.messages.filter(m => m.type === 'ended')).toHaveLength(1);
  });

  it('distingue encerramento da conexão da captura', async () => {
    const t = await setup();
    socketState.onStatus?.('stopped', 'Conexão encerrada no teste.');
    expect(t.messages).toContainEqual({ type: 'ended', reason: 'connection-ended' });
  });

  it('não encerra só porque a captura fica temporariamente sem quadros', async () => {
    const t = await setup();
    await vi.advanceTimersByTimeAsync(3000);
    expect(t.messages.some(m => m.type === 'ended')).toBe(false);
    t.send({ type: 'stop' });
    expect(t.messages).toContainEqual({ type: 'ended', reason: 'user-stop' });
  });
});
