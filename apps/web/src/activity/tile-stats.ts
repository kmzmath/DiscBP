// Números de um quadro: a linha na tela (1 s) e o resumo para o transmissor (5 s), com as regras da v0.3.
import type { ClientMessage } from '@telao/protocol';
import type { PlayerStats } from '../media/player.ts';

export function formatTileStats(s: PlayerStats): string {
  if (s.decoderError) return `erro no decoder: ${s.decoderError}`;
  const fps = s.decodedFps > s.fps + 2 ? `${s.fps}/${s.decodedFps} fps` : `${s.fps} fps`;
  const parts = [`${s.width}x${s.height}`, fps, `${s.mbps} Mbps`];
  if (s.latencyMs !== null) parts.push(`${s.latencyMs} ms`);
  if (s.dropped) parts.push(`${s.dropped} descartados`);
  return parts.join(' · ');
}

/** Média de fps, média das medianas de latência disponíveis (0 sem nenhuma) e descartes acumulados do player. */
export function summarizeStats(slot: number, samples: PlayerStats[]): Extract<ClientMessage, { t: 'stats' }> {
  const latencies = samples.flatMap((s) => (s.latencyMs === null ? [] : [s.latencyMs]));
  return {
    t: 'stats',
    slot,
    fps: samples.length ? Math.round(samples.reduce((sum, s) => sum + s.fps, 0) / samples.length) : 0,
    latencyMs: latencies.length ? Math.round(latencies.reduce((sum, l) => sum + l, 0) / latencies.length) : 0,
    dropped: samples.at(-1)?.dropped ?? 0,
  };
}
