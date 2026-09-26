import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { decodeHeader, Kind, BROADCASTER_HIGH_WATER } from '@telao/protocol';
import { AudioBroadcaster } from '../src/media/audio-broadcaster.ts';
import { CaptureTimeline } from '../src/media/audio-logic.ts';

let encoder: FakeEncoder;
const dataFrames: Array<{ close: ReturnType<typeof vi.fn> }> = [];
class FakeEncoder {
  static isConfigSupported = async () => ({ supported: true });
  state = 'configured';
  encodeQueueSize = 0;
  constructor(public init: { output: (chunk: any) => void; error: (error: Error) => void }) { encoder = this; }
  configure() {}
  encode = vi.fn();
  close = vi.fn(() => { this.state = 'closed'; });
}
beforeEach(() => {
  dataFrames.length = 0;
  vi.stubGlobal('AudioEncoder', FakeEncoder);
  vi.stubGlobal('AudioData', class {
    close = vi.fn();
    constructor(init: object) { Object.assign(this, init); dataFrames.push(this); }
  });
});
afterEach(() => { vi.unstubAllGlobals(); vi.restoreAllMocks(); });
async function setup() {
  const now = performance.timeOrigin + performance.now();
  const port = { onmessage: null as any, postMessage: vi.fn(), close: vi.fn() };
  const socket = { bufferedAmount: 0, serverNow: () => 1000, sendBinary: vi.fn((_packet: Uint8Array) => true) };
  const state = { epoch: 1, ready: true, socket, timeline: new CaptureTimeline(now - 100) };
  const changed = vi.fn();
  const sender = new AudioBroadcaster(port as any, () => state as any, changed);
  await sender.start();
  const input = (capturedAtMs = now) => port.onmessage({ data: { data: new ArrayBuffer(960 * 2 * 4), capturedAtMs } });
  const output = () => encoder.init.output({ timestamp: encoder.encode.mock.calls.at(-1)![0].timestamp,
    byteLength: 240, copyTo: (dest: Uint8Array) => dest.fill(1) });
  return { sender, port, socket, state, changed, input, output, now };
}
describe('AudioBroadcaster', () => {
  it('fecha o PCM e devolve crédito; pacote leva epoch e timestamp da captura', async () => {
    const t = await setup();
    t.input(); t.output();
    expect(dataFrames[0]!.close).toHaveBeenCalledOnce();
    expect(t.port.postMessage).toHaveBeenCalledWith('ack');
    expect(decodeHeader(t.socket.sendBinary.mock.calls[0]![0] as any)).toMatchObject({ kind: Kind.Audio, epoch: 1, ptsUs: 100_000 });
    expect(t.sender.takeKbps()).toBeGreaterThan(0);
    expect(t.sender.takeKbps()).toBe(0);
    t.sender.stop();
  });
  it('não acumula PCM com rede cheia, encoder lento, captura velha ou config pendente', async () => {
    const t = await setup();
    t.socket.bufferedAmount = BROADCASTER_HIGH_WATER + 1; t.input();
    t.socket.bufferedAmount = 0; encoder.encodeQueueSize = 5; t.input();
    encoder.encodeQueueSize = 0; t.input(t.now - 400);
    t.state.ready = false; t.input();
    expect(encoder.encode).not.toHaveBeenCalled();
    expect(t.port.postMessage).toHaveBeenCalledTimes(4);
    t.sender.stop();
  });
  it('não envia outputs de epoch anterior nem de configuração invalidada', async () => {
    const t = await setup();
    t.input(); t.state.epoch++; t.output();
    t.input(); t.sender.invalidate(); t.output();
    expect(t.socket.sendBinary).not.toHaveBeenCalled();
    t.sender.stop();
    expect(encoder.close).toHaveBeenCalledOnce();
    expect(t.port.close).toHaveBeenCalledOnce();
    expect(t.sender.config).toBeUndefined();
  });
  it('falha no encode fecha AudioData, encoder e porta, e informa vídeo preservado', async () => {
    const t = await setup();
    encoder.encode.mockImplementation(() => { throw new Error('falha simulada'); });
    t.input();
    expect(dataFrames[0]!.close).toHaveBeenCalledOnce();
    expect(encoder.close).toHaveBeenCalledOnce();
    expect(t.port.close).toHaveBeenCalledOnce();
    expect(t.changed.mock.calls.at(-1)).toEqual([false, expect.stringContaining('o vídeo continua')]);
    t.sender.stop();
    expect(encoder.close).toHaveBeenCalledOnce();
  });
});
