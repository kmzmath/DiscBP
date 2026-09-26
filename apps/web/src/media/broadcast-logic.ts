// Decisões do transmissor, sem APIs de navegador (testáveis no Node). Plano, seção 4.3 "Transmissor".
import { BROADCASTER_HIGH_WATER, ENCODE_QUEUE_MAX, encodePacket, Kind, type Preset } from '@telao/protocol';

export interface EncoderChoice {
  profile: 'main' | 'baseline' | 'vp8';
  config: VideoEncoderConfig;
}

/** H.264 4:2:0 exige dimensões pares. */
const even = (n: number) => Math.max(2, n - (n % 2));

/** O encoder reduz a imagem quando a captura ignora o tamanho pedido. Nunca amplia nem distorce. */
export function fitVideoSize(width: number, height: number, preset: Preset): { width: number; height: number } {
  const scale = Math.min(1, preset.width / width, preset.height / height);
  return { width: even(Math.floor(width * scale)), height: even(Math.floor(height * scale)) };
}

/** H.264, Tabela A-1: macroblocos por quadro (MaxFS) e por segundo (MaxMBPS), do menor nível para o maior. */
const H264_LEVELS = [
  { idc: 0x1f, maxFs: 3_600, maxMbps: 108_000 }, // 3.1
  { idc: 0x20, maxFs: 5_120, maxMbps: 216_000 }, // 3.2
  { idc: 0x28, maxFs: 8_192, maxMbps: 245_760 }, // 4.0
  { idc: 0x2a, maxFs: 8_704, maxMbps: 522_240 }, // 4.2
  { idc: 0x33, maxFs: 36_864, maxMbps: 983_040 }, // 5.1 (capturas maiores que 1080p)
];

/** Codec com o menor nível que comporta o quadro REAL (a captura pode não ter reduzido para o tamanho do preset). */
function codecFor(profile: 'main' | 'baseline', width: number, height: number, fps: number): string {
  const macroblocks = Math.ceil(width / 16) * Math.ceil(height / 16);
  const level =
    H264_LEVELS.find((l) => macroblocks <= l.maxFs && macroblocks * fps <= l.maxMbps) ?? H264_LEVELS.at(-1)!;
  const hex = level.idc.toString(16).padStart(2, '0');
  return profile === 'main' ? `avc1.4d00${hex}` : `avc1.42e0${hex}`;
}

/** Main por hardware → Main sem preferência → Baseline por hardware → Baseline sem preferência. */
export async function chooseEncoderConfig(
  preset: Preset,
  width: number,
  height: number,
  isSupported: (c: VideoEncoderConfig) => Promise<boolean>,
  codec: 'h264' | 'vp8' = 'h264',
): Promise<EncoderChoice | null> {
  for (const profile of codec === 'vp8' ? ['vp8'] as const : ['main', 'baseline'] as const) {
    for (const hardwareAcceleration of ['prefer-hardware', 'no-preference'] as const) {
      const config: VideoEncoderConfig = {
        codec: profile === 'vp8' ? 'vp8' : codecFor(profile, even(width), even(height), preset.fps),
        width: even(width),
        height: even(height),
        bitrate: preset.bitrate,
        framerate: preset.fps,
        bitrateMode: 'variable',
        latencyMode: 'realtime',
        hardwareAcceleration,
        ...(profile === 'vp8' ? {} : { avc: { format: 'annexb' as const } }),
      };
      if (await isSupported(config)) return { profile, config };
    }
  }
  return null;
}

export interface FrameInput {
  width: number;
  height: number;
  encodeQueueSize: number;
  bufferedAmount: number;
  now: number;
}

export type FrameDecision =
  | { action: 'drop'; reason: 'encoder' | 'network' }
  | { action: 'encode'; keyFrame: boolean; reconfigure: { width: number; height: number } | null };

const OVERLOAD_WINDOW_MS = 3_000;
const OVERLOAD_MIN_FRAMES = 10;
const OVERLOAD_DROP_RATIO = 0.25;

/**
 * Quadro a quadro: descarta ANTES de codificar quando o encoder ou a rede estão atrasados. Quadro que nem entrou
 * no encoder não quebra a cadeia de referência, então descartar aqui não exige keyframe.
 */
export class FramePolicy {
  private size: { width: number; height: number } | null = null;
  private keyRequested = false;
  private recent: Array<{ at: number; encoderDrop: boolean }> = [];

  /** PC não está dando conta: 1/4 ou mais dos quadros dos últimos 3 s descartados pelo encoder. */
  get overloaded(): boolean {
    if (this.recent.length < OVERLOAD_MIN_FRAMES) return false;
    const drops = this.recent.filter((r) => r.encoderDrop).length;
    return drops / this.recent.length >= OVERLOAD_DROP_RATIO;
  }

  requestKey(): void {
    this.keyRequested = true;
  }

  /** Há keyframe pedido e ainda não codificado (com a tela parada, o Worker reenvia o último quadro). */
  get keyPending(): boolean {
    return this.keyRequested;
  }

  decide(f: FrameInput): FrameDecision {
    const width = even(f.width);
    const height = even(f.height);
    let decision: FrameDecision;

    if (!this.size || this.size.width !== width || this.size.height !== height) {
      // Tamanho novo: o espectador precisa de config nova + keyframe, então este quadro não pode ser descartado.
      this.size = { width, height };
      this.keyRequested = false;
      decision = { action: 'encode', keyFrame: true, reconfigure: { width, height } };
    } else if (f.encodeQueueSize > ENCODE_QUEUE_MAX) {
      decision = { action: 'drop', reason: 'encoder' };
    } else if (f.bufferedAmount > BROADCASTER_HIGH_WATER) {
      decision = { action: 'drop', reason: 'network' };
    } else {
      decision = { action: 'encode', keyFrame: this.keyRequested, reconfigure: null };
      this.keyRequested = false;
    }

    this.recent.push({ at: f.now, encoderDrop: decision.action === 'drop' && decision.reason === 'encoder' });
    while (this.recent.length && f.now - this.recent[0]!.at > OVERLOAD_WINDOW_MS) this.recent.shift();
    return decision;
  }
}

export interface ChunkLike {
  type: 'key' | 'delta';
  timestamp: number;
  byteLength: number;
  copyTo(dest: Uint8Array): void;
}

/** EncodedVideoChunk → pacote do protocolo (seq, epoch, tempo desde o primeiro quadro). */
export class VideoPacketizer {
  private epoch = 0;
  private seq = 0;
  private t0: number | null = null;

  setEpoch(epoch: number): void {
    this.epoch = epoch;
  }

  packet(chunk: ChunkLike, captureMs: number, ptsUs?: number): Uint8Array {
    this.t0 ??= chunk.timestamp;
    const data = new Uint8Array(chunk.byteLength);
    chunk.copyTo(data);
    return encodePacket(
      {
        kind: Kind.Video,
        key: chunk.type === 'key',
        slot: 0,
        epoch: this.epoch,
        seq: this.seq++,
        ptsUs: ptsUs ?? Math.max(0, chunk.timestamp - this.t0),
        captureMs,
      },
      data,
    );
  }
}
