// Porteiro do espectador: decide o que vai para o VideoDecoder. Plano, seção 4.3 "Espectador".
import { DECODE_QUEUE_MAX, KEY_MIN_INTERVAL_MS, Kind, type MediaHeader, seqGap } from '@telao/protocol';

/** decode: manda para o decoder. drop: descarta. reset: descarta e reinicia o decoder (fila atrasada). */
export type GateDecision = 'decode' | 'drop' | 'reset';

export class PlayerGate {
  /** Quadros de vídeo descartados por falta de keyframe (métrica). */
  dropped = 0;
  private epoch: number | null = null;
  private needKey = true;
  private lastSeq: number | null = null;
  private keyWanted = false;
  private lastKeyRequestAt = -Infinity;

  /** Config nova: só decodifica a partir do próximo keyframe desse epoch. */
  setEpoch(epoch: number): void {
    this.epoch = epoch;
    this.needKey = true;
    this.lastSeq = null;
  }

  onPacket(h: MediaHeader, decodeQueueSize: number, _now: number): GateDecision {
    if (h.kind !== Kind.Video) return 'drop';
    // O seq continua entre epochs: acompanha antes de filtrar o epoch para não ver buraco onde não há.
    const gap = this.lastSeq !== null && seqGap(this.lastSeq, h.seq) > 0;
    this.lastSeq = h.seq;
    if (this.epoch === null || h.epoch !== this.epoch) return 'drop';

    if (gap && !this.needKey) this.wantKey(); // o servidor descartou quadros: o próximo delta não decodifica
    if (this.needKey) {
      if (!h.key) {
        this.dropped++;
        return 'drop';
      }
      this.needKey = false;
      this.keyWanted = false; // o keyframe chegou por conta própria
      return 'decode';
    }
    if (decodeQueueSize > DECODE_QUEUE_MAX) {
      // O decoder não acompanha: joga a fila fora e recomeça do próximo keyframe.
      this.wantKey();
      this.dropped++;
      return 'reset';
    }
    return 'decode';
  }

  onDecoderError(): void {
    this.wantKey();
  }

  /** true quando é hora de mandar `need-key` (com motivo, e no máximo 1 por segundo). */
  takeKeyRequest(now: number): boolean {
    if (!this.keyWanted || now - this.lastKeyRequestAt < KEY_MIN_INTERVAL_MS) return false;
    this.keyWanted = false;
    this.lastKeyRequestAt = now;
    return true;
  }

  private wantKey(): void {
    this.needKey = true;
    this.keyWanted = true;
  }
}
