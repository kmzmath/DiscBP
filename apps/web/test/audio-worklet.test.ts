import { readFileSync } from 'node:fs';
import { runInNewContext } from 'node:vm';
import { describe, expect, it, vi } from 'vitest';

function setup() {
  let Processor: any;
  const port = { postMessage: vi.fn(), onmessage: null as any };
  const scope = { AudioWorkletProcessor: class { port = port; }, currentFrame: 0, sampleRate: 48_000,
    registerProcessor: (_name: string, processor: any) => { Processor = processor; } };
  runInNewContext(readFileSync(new URL('../src/media/audio-capture.worklet.js', import.meta.url), 'utf8'), scope);
  const processor = new Processor({ processorOptions: { originMs: 1000 } });
  const block = (channels = [new Float32Array(128).fill(0.25)]) => {
    processor.process([channels]); scope.currentFrame += channels[0]!.length;
  };
  return { port, processor, block };
}
describe('captura no AudioWorklet', () => {
  it('monta 20 ms com timestamp da primeira amostra e duplica mono em estéreo', () => {
    const t = setup();
    for (let i = 0; i < 8; i++) t.block();
    expect(t.port.postMessage).toHaveBeenCalledOnce();
    const [message, transfers] = t.port.postMessage.mock.calls[0]!;
    expect(message.capturedAtMs).toBe(1000);
    expect(Array.from(new Float32Array(message.data))).toEqual(Array(1920).fill(0.25));
    expect(transfers).toEqual([message.data]);
  });
  it('limita blocos em trânsito a três e retoma com amostras atuais após crédito', () => {
    const t = setup();
    for (let i = 0; i < 30; i++) t.block(); // Quatro blocos completos, só três enviados.
    expect(t.port.postMessage).toHaveBeenCalledTimes(3);
    t.port.onmessage({ data: 'ack' });
    for (let i = 0; i < 8; i++) t.block();
    expect(t.port.postMessage).toHaveBeenCalledTimes(4);
    expect(t.port.postMessage.mock.calls[3]![0].capturedAtMs).toBe(1080);
  });
});
