import { expect, it } from 'vitest';
import type { PlayerStats } from '../src/media/player.ts';
import { formatTileStats, summarizeStats } from '../src/activity/tile-stats.ts';

const sample = (over: Partial<PlayerStats> = {}): PlayerStats => ({ fps: 30, decodedFps: 30, latencyMs: 40, mbps: 4.5,
  dropped: 0, width: 1920, height: 1080, decoderError: null, ...over });

it('linha do quadro segue o formato da v0.3', () => {
  expect(formatTileStats(sample())).toBe('1920x1080 · 30 fps · 4.5 Mbps · 40 ms');
  expect(formatTileStats(sample({ fps: 20, decodedFps: 30, latencyMs: null, dropped: 3 })))
    .toBe('1920x1080 · 20/30 fps · 4.5 Mbps · 3 descartados');
  expect(formatTileStats(sample({ decoderError: 'Unsupported configuration' }))).toBe('erro no decoder: Unsupported configuration');
});

it('resumo de 5 s leva o slot, as médias e os descartes acumulados', () => {
  const samples = [sample({ fps: 30, latencyMs: 40 }), sample({ fps: 29, latencyMs: null }), sample({ fps: 31, latencyMs: 50 }),
    sample({ fps: 28, latencyMs: 45 }), sample({ fps: 30, latencyMs: null, dropped: 2 })];
  expect(summarizeStats(2, samples)).toEqual({ t: 'stats', slot: 2, fps: 30, latencyMs: 45, dropped: 2 });
  expect(summarizeStats(1, [sample({ latencyMs: null })])).toEqual({ t: 'stats', slot: 1, fps: 30, latencyMs: 0, dropped: 0 });
  expect(summarizeStats(0, [])).toEqual({ t: 'stats', slot: 0, fps: 0, latencyMs: 0, dropped: 0 });
});
