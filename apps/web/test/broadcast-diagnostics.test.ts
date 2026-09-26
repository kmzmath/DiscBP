import { describe, expect, it } from 'vitest';
import { BroadcastMeter } from '../src/media/broadcast-meter.ts';
import { BroadcastDiagnostics } from '../src/share/diagnostics.ts';
import type { BroadcastStats } from '../src/media/broadcaster-messages.ts';

describe('medição da transmissão', () => {
  it('mede taxas pelo tempo real quando o timer atrasa com o jogo aberto', () => {
    const meter = new BroadcastMeter(100);
    for (let i = 0; i < 30; i++) {
      meter.capture(200 + i * 90);
      meter.output(210 + i * 90);
      meter.sent(125_000);
    }
    expect(meter.sample(3100, 288)).toEqual({
      elapsedMs: 3000, intervalMs: 3000, captureFps: 10, encodedFps: 10, fps: 10,
      mbps: 10, audioKbps: 96, lastCaptureAgeMs: 290, lastOutputAgeMs: 280,
    });
    expect(meter.sample(4100, 0)).toMatchObject({
      intervalMs: 1000, fps: 0, captureFps: 0, encodedFps: 0, mbps: 0,
      lastCaptureAgeMs: 1290, lastOutputAgeMs: 1280,
    });
  });

  it('distingue captura, saída do encoder e envio aceito pelo socket', () => {
    const meter = new BroadcastMeter(0);
    for (let i = 0; i < 30; i++) meter.capture(i * 20);
    meter.output(600); meter.output(700);
    meter.sent(1000);
    expect(meter.sample(1000, 0)).toMatchObject({ captureFps: 30, encodedFps: 2, fps: 1 });
  });

  it('não inventa captura ou saída antes do primeiro quadro', () => {
    const meter = new BroadcastMeter(500);
    expect(meter.sample(1500, 0)).toMatchObject({
      fps: 0, captureFps: 0, encodedFps: 0, lastCaptureAgeMs: null, lastOutputAgeMs: null,
    });
  });
});

const source = {
  displaySurface: 'window', width: 1920, height: 1080, frameRate: 30,
  audioMode: 'browser-picker' as const, audioRequested: true, audioTrackProvided: true,
};
const sample: BroadcastStats = {
  elapsedMs: 1000, intervalMs: 1000, fps: 2, captureFps: 30, encodedFps: 2,
  mbps: 0.1, audioKbps: 96, droppedEncoder: 28, droppedNetwork: 0,
  encodeQueue: 3, bufferedKiB: 0, overloaded: true, width: 1280, height: 720,
  codec: 'vp8', rttMs: 20, lastCaptureAgeMs: 10, lastOutputAgeMs: 500,
  targetFps: 30, encoderPreference: 'prefer-hardware', reconfiguring: false, connection: 'open',
};

describe('histórico para copiar', () => {
  it('guarda só as últimas 60 amostras, com o relógio do Worker', () => {
    const history = new BroadcastDiagnostics();
    history.reset(source);
    for (let i = 1; i <= 90; i++) history.add({ ...sample, elapsedMs: i * 1000 });
    const report = JSON.parse(history.serialize());
    expect(report.samples).toHaveLength(60);
    expect(report.samples[0].elapsedMs).toBe(31_000);
    expect(report.samples.at(-1).elapsedMs).toBe(90_000);
    expect(report.samples.at(-1).encodedFps).toBe(2);
    expect(report.samples.at(-1).encoderPreference).toBe('prefer-hardware');
  });

  it('preserva a amostra copiada e limpa dados ao iniciar outra transmissão', () => {
    const history = new BroadcastDiagnostics();
    history.reset(source);
    const input = { ...sample };
    history.add(input);
    input.fps = 60;
    expect(JSON.parse(history.serialize()).samples[0].fps).toBe(2);
    history.reset({ ...source, displaySurface: 'monitor' });
    const report = JSON.parse(history.serialize());
    expect(report.samples).toEqual([]);
    expect(report.source.displaySurface).toBe('monitor');
  });

  it('exporta apenas campos permitidos, sem credenciais, URLs ou nome da janela', () => {
    const history = new BroadcastDiagnostics();
    const extra = { session: 'segredo', roomId: 'sala', wsUrl: 'wss://privado', label: 'janela pessoal', deviceId: 'dispositivo' };
    history.reset({ ...source, ...extra });
    history.add({ ...sample, ...extra });
    const report = JSON.parse(history.serialize());
    expect(report.source).toEqual(source);
    expect(report.samples[0]).toEqual(sample);
    expect(history.serialize()).not.toMatch(/segredo|privado|pessoal|dispositivo|roomId/);
  });

  it('mantém o motivo de encerramento junto das amostras e o limpa ao reiniciar', () => {
    const history = new BroadcastDiagnostics();
    history.reset(source);
    history.add(sample);
    history.ended('capture-ended');
    expect(JSON.parse(history.serialize())).toMatchObject({ endReason: 'capture-ended', samples: [sample] });
    history.reset(source);
    expect(JSON.parse(history.serialize())).toMatchObject({ endReason: null, samples: [] });
  });
});
