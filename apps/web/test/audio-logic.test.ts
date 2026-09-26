import { describe, expect, it, vi } from 'vitest';
import { decodeHeader, Kind } from '@telao/protocol';
import { AudioPacketizer, CaptureTimeline, PlayoutClock, keepDisplayAudio } from '../src/media/audio-logic.ts';

describe('áudio acompanha a fonte escolhida', () => {
  const surfaces = ['browser', 'window', 'monitor'] as const;
  for (const displaySurface of surfaces) {
    it('preserva áudio autorizado no seletor para ' + displaySurface, () => {
      const audio = { stop: vi.fn() };
      const stream = { getVideoTracks: () => [{ getSettings: () => ({ displaySurface }) }], getAudioTracks: () => [audio] };
      expect(keepDisplayAudio(stream as any)).toBe(true);
      expect(audio.stop).not.toHaveBeenCalled();
    });
  }
  it.each(surfaces)('sem áudio retornado pelo seletor continua sem som em %s', displaySurface => {
    const stream = {getVideoTracks: () => [{getSettings: () => ({displaySurface})}], getAudioTracks: () => []};
    expect(keepDisplayAudio(stream as any)).toBe(false);
  });
  it('encerra todas as trilhas de áudio se a superfície for desconhecida', () => {
    const audios = [{stop: vi.fn()}, {stop: vi.fn()}];
    const stream = {getVideoTracks: () => [{getSettings: () => ({})}], getAudioTracks: () => audios};
    expect(keepDisplayAudio(stream as any)).toBe(false);
    audios.forEach(a => expect(a.stop).toHaveBeenCalledOnce());
  });
  it('não aceita áudio sem uma trilha de vídeo', () => {
    const audio = {stop: vi.fn()};
    expect(keepDisplayAudio({getVideoTracks: () => [], getAudioTracks: () => [audio]} as any)).toBe(false);
    expect(audio.stop).toHaveBeenCalledOnce();
  });
});

describe('relógio compartilhado de captura', () => {
  it('preserva o intervalo A/V mesmo quando áudio ou vídeo começam depois', () => {
    const clock = new CaptureTimeline(1_000);
    expect(clock.video(9_000_000, 1_050)).toBe(50_000);
    expect(clock.audio(1_030)).toBe(30_000);
    expect(clock.video(9_033_333, 1_110)).toBe(83_333); // atraso de entrega não muda o pts
    expect(clock.audio(999)).toBe(0);
  });
  it('pacotes Opus têm sequência própria, epoch e pts sem zerar no primeiro áudio', () => {
    const packets = new AudioPacketizer();
    const chunk = { timestamp: 80_000, byteLength: 2, copyTo: (b: Uint8Array) => b.set([1, 2]) };
    const a = packets.packet(chunk, 3, 123);
    const b = packets.packet({ ...chunk, timestamp: 100_000 }, 4, 143);
    expect(decodeHeader(a)).toMatchObject({ kind: Kind.Audio, key: true, seq: 0, epoch: 3, ptsUs: 80_000, captureMs: 123 });
    expect(decodeHeader(b)).toMatchObject({ seq: 1, epoch: 4, ptsUs: 100_000 });
    expect([...a.subarray(24)]).toEqual([1, 2]);
  });
});

describe('buffer de reprodução A/V', () => {
  it('começa com 80 ms e usa pts para espaçar os pacotes, não o horário de chegada', () => {
    const clock = new PlayoutClock();
    expect(clock.schedule(1_000_000, 0.02, 10)).toEqual({ at: 10.08, reset: true });
    expect(clock.schedule(1_020_000, 0.02, 10.001)!.at).toBeCloseTo(10.10);
    expect(clock.delayMs(1_040_000, 10.02)).toBeCloseTo(100);
  });
  it('acúmulo maior que 320 ms e atraso longo descartam a fila e retomam no presente', () => {
    const clock = new PlayoutClock();
    clock.schedule(0, 0.02, 0);
    expect(clock.schedule(400_000, 0.02, 0.01)).toEqual({ at: 0.09, reset: true });
    expect(clock.schedule(420_000, 0.02, 1)).toEqual({ at: 1.08, reset: true });
  });
  it('ignora timestamp repetido/antigo e limpa o relógio ao silenciar ou mudar de transmissão', () => {
    const clock = new PlayoutClock();
    clock.schedule(50_000, 0.02, 1);
    expect(clock.schedule(50_000, 0.02, 1)).toBeNull();
    expect(clock.schedule(40_000, 0.02, 1)).toBeNull();
    clock.reset();
    expect(clock.delayMs(0, 1)).toBe(0);
    expect(clock.schedule(0, 0.02, 1)).toEqual({ at: 1.08, reset: true });
  });
});
