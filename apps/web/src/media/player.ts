// Player: pacotes → VideoDecoder → canvas. Não sabe nada de Discord (será reusado no modo link).
// Regras: só o quadro mais recente é desenhado; TODO VideoFrame é fechado (vazamento esgota a memória de vídeo).
import { type ClientMessage, decodeHeader, elapsedMs, Kind, payloadOf, type VideoConfig } from '@telao/protocol';
import { PlayerGate } from './player-gate.ts';
import { VideoRenderQueue } from './video-render-queue.ts';

export interface PlayerStats {
  /** Quadros desenhados por segundo. */
  fps: number;
  /** Quadros que saíram do decoder por segundo (maior que fps = o desenho é o gargalo, ou a tela não está visível). */
  decodedFps: number;
  /** Mediana, captura no transmissor → quadro desenhado aqui. */
  latencyMs: number | null;
  mbps: number;
  /** Total desde o início. */
  dropped: number;
  width: number;
  height: number;
  decoderError: string | null;
}

export interface PlayerOptions {
  slot?: number;
  send(msg: ClientMessage): void;
  /** Relógio do servidor estimado (RoomSocket.serverNow). */
  serverNow(): number;
  onFirstFrame?(): void;
  /** Tempo até desenhar este pts, usando o mesmo relógio do áudio. Zero quando o som está desligado. */
  videoDelayMs?(ptsUs: number): number;
}

/** Guarda o horário de captura dos últimos quadros enviados ao decoder (ptsUs → captureMs). */
const CAPTURE_MAP_MAX = 120;

export class Player {
  private decoder: VideoDecoder | null = null;
  private config: { epoch: number; video: VideoConfig } | null = null;
  private gate = new PlayerGate();
  private readonly pending = new VideoRenderQueue<VideoFrame>();
  private generation = 0;
  private raf = 0;
  private drawTimer: ReturnType<typeof setTimeout> | null = null;
  private drawTicket = 0;
  private readonly captureAt = new Map<number, number>();
  private readonly ctx: CanvasRenderingContext2D;
  private drawn = 0;
  private decoded = 0;
  private bytes = 0;
  private latencies: number[] = [];
  private firstFrameSeen = false;
  private lastError: string | null = null;
  private hardware: HardwareAcceleration = 'no-preference';
  private blocked = false;
  private fallbackRequested = false;

  constructor(
    private readonly canvas: HTMLCanvasElement,
    private readonly opts: PlayerOptions,
  ) {
    this.ctx = canvas.getContext('2d', { alpha: false })!;
  }

  setConfig(epoch: number, video: VideoConfig): void {
    if (this.config?.epoch === epoch && JSON.stringify(this.config.video) === JSON.stringify(video)) return;
    this.config = { epoch, video };
    this.hardware = 'no-preference';
    this.fallbackRequested = false;
    this.blocked = false;
    this.lastError = null;
    this.pending.clear();
    this.cancelDraw();
    this.captureAt.clear();
    if (this.decoder && this.decoder.state !== 'closed') this.decoder.close();
    this.decoder = null;
    this.generation++;
    this.gate.setEpoch(epoch);
    this.configureDecoder();
  }

  onPacket(buffer: ArrayBuffer): void {
    const bytes = new Uint8Array(buffer);
    let header;
    try {
      header = decodeHeader(bytes);
    } catch {
      return;
    }
    if (header.kind !== Kind.Video || header.slot !== (this.opts.slot ?? 0)) return;
    this.bytes += bytes.byteLength;
    if (this.blocked) return;
    if (this.config && (!this.decoder || this.decoder.state === 'closed')) this.configureDecoder();
    if (this.blocked) return;
    try {
      const decision = this.gate.onPacket(header, this.decoder?.decodeQueueSize ?? 0, performance.now());
      if (decision === 'reset') {
        this.releaseDecoder();
        this.configureDecoder();
      } else if (decision === 'decode' && this.decoder?.state === 'configured') {
        this.captureAt.set(header.ptsUs, header.captureMs);
        if (this.captureAt.size > CAPTURE_MAP_MAX) this.captureAt.delete(this.captureAt.keys().next().value!);
        this.decoder.decode(
          new EncodedVideoChunk({ type: header.key ? 'key' : 'delta', timestamp: header.ptsUs, data: payloadOf(bytes) }),
        );
      }
    } catch (error) { this.onError(error); }
    if (this.gate.takeKeyRequest(performance.now())) this.opts.send({ t: 'need-key', slot: this.opts.slot ?? 0 });
  }

  /** Tentativa explícita, sem recarregar a Activity nem interromper o som. */
  retry(): void {
    if (!this.config) return;
    this.releaseDecoder();
    this.blocked = false;
    this.hardware = 'no-preference';
    this.lastError = null;
    this.gate.setEpoch(this.config.epoch);
    this.configureDecoder();
    this.gate.onDecoderError();
    if (this.gate.takeKeyRequest(performance.now())) this.opts.send({ t: 'need-key', slot: this.opts.slot ?? 0 });
  }

  /** A transmissão acabou: solta o decoder e limpa a tela. */
  reset(): void {
    if (this.decoder && this.decoder.state !== 'closed') this.decoder.close();
    this.decoder = null;
    this.config = null;
    this.gate = new PlayerGate();
    this.pending.clear();
    this.cancelDraw();
    this.generation++;
    this.captureAt.clear();
    this.firstFrameSeen = false;
    this.lastError = null;
    this.blocked = false;
    this.hardware = 'no-preference';
    this.drawn = this.decoded = this.bytes = 0;
    this.latencies = [];
    this.ctx.clearRect(0, 0, this.canvas.width, this.canvas.height);
  }

  /** Números do último intervalo (fps, Mbps e latência zeram a cada chamada). */
  takeStats(intervalMs: number): PlayerStats {
    const sorted = [...this.latencies].sort((a, b) => a - b);
    const stats: PlayerStats = {
      fps: Math.round((this.drawn * 1000) / intervalMs),
      decodedFps: Math.round((this.decoded * 1000) / intervalMs),
      latencyMs: sorted.length ? sorted[Math.floor(sorted.length / 2)]! : null,
      mbps: +((this.bytes * 8) / (intervalMs * 1000)).toFixed(2),
      dropped: this.gate.dropped,
      width: this.config?.video.width ?? this.canvas.width,
      height: this.config?.video.height ?? this.canvas.height,
      decoderError: this.lastError,
    };
    this.drawn = 0;
    this.decoded = 0;
    this.bytes = 0;
    this.latencies = [];
    return stats;
  }

  private configureDecoder(): void {
    if (!this.config || this.blocked) return;
    try {
      if (typeof VideoDecoder === 'undefined') throw new Error('VideoDecoder indisponível neste cliente. Tente o Discord web no Chrome/Edge.');
      if (!this.decoder || this.decoder.state === 'closed') {
        const generation = this.generation;
        this.decoder = new VideoDecoder({ output: (f) => {
          if (generation === this.generation) this.onFrame(f); else f.close();
        }, error: (e) => { if (generation === this.generation) this.onError(e); } });
      }
      const { codec, width, height } = this.config.video;
      // Nunca 'prefer-software': no Discord desktop o H.264 por software falha (docs/medicoes.md, D5).
      this.decoder.configure({ codec, codedWidth: width, codedHeight: height, optimizeForLatency: true, hardwareAcceleration: this.hardware });
    } catch (error) { this.onError(error); }
  }

  private onFrame(frame: VideoFrame): void {
    this.decoded++;
    this.pending.push(frame);
    this.scheduleDraw();
  }

  private cancelDraw(): void {
    this.drawTicket++;
    cancelAnimationFrame(this.raf);
    this.raf = 0;
    if (this.drawTimer !== null) clearTimeout(this.drawTimer);
    this.drawTimer = null;
  }

  private scheduleDraw(): void {
    if (this.drawTimer !== null) return;
    const ticket = ++this.drawTicket;
    const run = () => {
      if (ticket !== this.drawTicket) return;
      this.cancelDraw();
      this.draw();
    };
    this.raf = requestAnimationFrame(run);
    // Recupera o desenho caso o cliente deixe de entregar RAF. Apenas uma das chamadas vence.
    this.drawTimer = setTimeout(run, 100);
  }

  private draw(): void {
    const frame = this.pending.take((ptsUs) => this.opts.videoDelayMs?.(ptsUs) ?? 0);
    if (this.pending.hasFrames) this.scheduleDraw();
    if (!frame) return;
    try {
      if (this.canvas.width !== frame.displayWidth || this.canvas.height !== frame.displayHeight) {
        this.canvas.width = frame.displayWidth;
        this.canvas.height = frame.displayHeight;
      }
      this.ctx.drawImage(frame, 0, 0, this.canvas.width, this.canvas.height);
      const captured = this.captureAt.get(frame.timestamp);
      if (captured !== undefined) {
        this.captureAt.delete(frame.timestamp);
        this.latencies.push(elapsedMs(captured, this.opts.serverNow()));
      }
      this.drawn++;
      this.lastError = null;
      if (!this.firstFrameSeen) {
        this.firstFrameSeen = true;
        this.opts.onFirstFrame?.();
      }
    } finally {
      frame.close();
    }
  }

  private releaseDecoder(): void {
    this.generation++;
    if (this.decoder && this.decoder.state !== 'closed') this.decoder.close();
    this.decoder = null;
    this.pending.clear();
    this.cancelDraw();
    this.captureAt.clear();
  }

  private onError(error: unknown): void {
    const detail = error instanceof Error ? `${error.name}: ${error.message}` : String(error);
    const video = this.config?.video;
    this.lastError = `${detail}${video ? ` (${video.codec}, ${video.width}×${video.height}, ${this.hardware})` : ''}`;
    this.releaseDecoder();
    this.gate.onDecoderError();
    // Alguns clientes Electron só oferecem H.264 por hardware. Uma alternativa por config; sem loop por pacote.
    if (this.hardware === 'no-preference' && typeof VideoDecoder !== 'undefined') {
      this.hardware = 'prefer-hardware';
      this.configureDecoder();
    } else {
      this.blocked = true;
      if (video?.codec.startsWith('avc1.') && !this.fallbackRequested && typeof VideoDecoder !== 'undefined') {
        this.fallbackRequested = true;
        this.opts.send({ t: 'video-fallback', slot: this.opts.slot ?? 0, epoch: this.config!.epoch });
      }
    }
    // Tela parada pode não enviar outro pacote; pedir a recuperação agora.
    if (!this.blocked && this.gate.takeKeyRequest(performance.now())) this.opts.send({ t: 'need-key', slot: this.opts.slot ?? 0 });
  }
}
