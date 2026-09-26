import { describe, expect, it } from 'vitest';
import { DEFAULT_PRESET, PRESETS } from '../src/presets.ts';

// H.264, Tabela A-1: MaxFS (macroblocos por quadro) e MaxMBPS (macroblocos por segundo), só os níveis relevantes.
const H264_LEVELS: Record<number, { maxFs: number; maxMbps: number }> = {
  0x1f: { maxFs: 3600, maxMbps: 108_000 }, // 3.1
  0x20: { maxFs: 5120, maxMbps: 216_000 }, // 3.2
  0x28: { maxFs: 8192, maxMbps: 245_760 }, // 4.0
  0x29: { maxFs: 8192, maxMbps: 245_760 }, // 4.1
  0x2a: { maxFs: 8704, maxMbps: 522_240 }, // 4.2
};

function parseAvc1(codec: string) {
  const m = /^avc1\.([0-9a-f]{2})([0-9a-f]{2})([0-9a-f]{2})$/i.exec(codec);
  if (!m) throw new Error(`codec fora do formato avc1.PPCCLL: ${codec}`);
  return { profile: parseInt(m[1]!, 16), level: parseInt(m[3]!, 16) };
}

describe('presets', () => {
  // Requisito da v0.1: 1080p30 padrão, com 720p30 e 1080p60 como opções.
  it.each([
    ['720p30', 1280, 720, 30],
    ['1080p30', 1920, 1080, 30],
    ['1080p60', 1920, 1080, 60],
  ] as const)('%s tem %ix%i a %i fps', (id, width, height, fps) => {
    expect(PRESETS[id]).toMatchObject({ width, height, fps });
  });

  it('1080p30 é o padrão', () => {
    expect(DEFAULT_PRESET).toBe('1080p30');
  });

  it.each(Object.keys(PRESETS))('%s: perfis certos e nível H.264 que comporta resolução × fps', (id) => {
    const p = PRESETS[id as keyof typeof PRESETS];
    const macroblocks = Math.ceil(p.width / 16) * Math.ceil(p.height / 16);
    for (const [codec, profile] of [
      [p.codecs.main, 0x4d],
      [p.codecs.baseline, 0x42],
    ] as const) {
      const parsed = parseAvc1(codec);
      expect(parsed.profile, codec).toBe(profile);
      const level = H264_LEVELS[parsed.level];
      expect(level, `${codec}: nível desconhecido`).toBeDefined();
      expect(macroblocks, `${codec}: quadro grande demais para o nível`).toBeLessThanOrEqual(level!.maxFs);
      expect(macroblocks * p.fps, `${codec}: taxa alta demais para o nível`).toBeLessThanOrEqual(level!.maxMbps);
    }
  });
});
