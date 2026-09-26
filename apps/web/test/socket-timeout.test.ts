import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { RoomSocket } from '../src/net/room-socket.ts';
let sockets: FakeSocket[];
class FakeSocket {
  static OPEN = 1;
  readyState = 0;
  onopen: (() => void) | null = null;
  onclose: ((event: any) => void) | null = null;
  onmessage: ((event: any) => void) | null = null;
  onerror = null;
  send = vi.fn();
  close = vi.fn(() => { this.readyState = 3; this.onclose?.({ code: 1000 }); });
  constructor() { sockets.push(this); }
}
beforeEach(() => { sockets = []; vi.useFakeTimers(); vi.stubGlobal('WebSocket', FakeSocket); });
afterEach(() => { vi.unstubAllGlobals(); vi.useRealTimers(); });
it('sem welcome fecha conexão travada e tenta de novo; evento antigo não muda o estado', async () => {
  const onStatus = vi.fn(); const onMessage = vi.fn();
  const socket = new RoomSocket({ url: 'ws://localhost/ws', getPass: async () => 'pass', onStatus, onMessage,
    connectTimeoutMs: 100, backoffMs: () => 10 });
  socket.start(); await vi.advanceTimersByTimeAsync(0);
  const old = sockets[0]!; const delayed = old.onmessage!;
  await vi.advanceTimersByTimeAsync(111);
  expect(sockets).toHaveLength(2); expect(old.close).toHaveBeenCalledOnce();
  delayed({ data: JSON.stringify({ t: 'welcome' }) });
  expect(onMessage).not.toHaveBeenCalled();
  expect(onStatus).toHaveBeenCalledWith('reconnecting', expect.stringContaining('respondeu'));
  socket.stop(); expect(vi.getTimerCount()).toBe(0);
});
it('passe que nunca resolve não prende conectando; stop impede conclusão tardia', async () => {
  const getPass = vi.fn(() => new Promise<string>(() => {}));
  const socket = new RoomSocket({ url: 'ws://localhost/ws', getPass, onMessage() {}, connectTimeoutMs: 100, backoffMs: () => 10 });
  socket.start(); await vi.advanceTimersByTimeAsync(111);
  expect(getPass).toHaveBeenCalledTimes(2);
  socket.stop(); await vi.advanceTimersByTimeAsync(200);
  expect(sockets).toHaveLength(0); expect(getPass).toHaveBeenCalledTimes(2);
});
it('conexão aberta mas sem respostas volta a conectar', async () => {
  const socket = new RoomSocket({ url: 'ws://localhost/ws', getPass: async () => 'pass', onMessage() {},
    connectTimeoutMs: 100, pingIntervalMs: 10, responseTimeoutMs: 30, backoffMs: () => 10 });
  socket.start(); await vi.advanceTimersByTimeAsync(0);
  const first = sockets[0]!; first.readyState = 1; first.onopen?.();
  first.onmessage?.({ data: JSON.stringify({ t: 'welcome' }) });
  await vi.advanceTimersByTimeAsync(51);
  expect(sockets).toHaveLength(2);
  socket.stop();
});
