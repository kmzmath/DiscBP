import { BROADCASTER_HIGH_WATER, type AudioConfig } from '@telao/protocol';
import { AUDIO_FRAMES, AudioPacketizer, TAB_AUDIO, type CaptureTimeline } from './audio-logic.ts';
import type { RoomSocket } from '../net/room-socket.ts';

interface AudioState { epoch: number; ready: boolean; socket: RoomSocket | null; timeline: CaptureTimeline }

/** PCM do Worklet → Opus. Falha de áudio não interrompe o vídeo. */
export class AudioBroadcaster {
  config: AudioConfig | undefined;
  private encoder: AudioEncoder | null = null;
  private stopped = false;
  private bytes = 0;
  private readonly packets = new AudioPacketizer();
  private readonly captured = new Map<number, { epoch: number; captureMs: number }>();
  constructor(private readonly port: MessagePort, private readonly state: () => AudioState,
    private readonly changed: (enabled: boolean, message: string) => void) {}

  async start(): Promise<void> {
    this.port.onmessage = () => this.port.postMessage('ack');
    const config: AudioEncoderConfig = { ...TAB_AUDIO, opus: { format: 'opus', frameDuration: 20_000 } };
    try {
      if (typeof AudioEncoder === 'undefined' || !(await AudioEncoder.isConfigSupported(config)).supported) {
        throw new Error('Este navegador não consegue codificar Opus.');
      }
      if (this.stopped) return;
      this.encoder = new AudioEncoder({
        output: (chunk) => {
          const stamp = this.captured.get(chunk.timestamp);
          this.captured.delete(chunk.timestamp);
          const state = this.state();
          if (!stamp || !state.ready || stamp.epoch !== state.epoch || this.stopped) return;
          const packet = this.packets.packet(chunk, stamp.epoch, stamp.captureMs);
          if (state.socket?.sendBinary(packet as Uint8Array<ArrayBuffer>)) this.bytes += packet.byteLength;
        },
        error: (error) => this.stop(`Áudio indisponível (${error.message}); o vídeo continua.`),
      });
      this.encoder.configure(config);
      this.config = TAB_AUDIO;
      this.port.onmessage = (event: MessageEvent<{ data: ArrayBuffer; capturedAtMs: number }>) => {
        let data: AudioData | null = null;
        try {
          const { socket, ready, epoch, timeline } = this.state();
          if (!ready || !socket || this.encoder?.state !== 'configured' || this.stopped) return;
          if (this.encoder.encodeQueueSize > 4 || socket.bufferedAmount > BROADCASTER_HIGH_WATER) return;
          const age = performance.timeOrigin + performance.now() - event.data.capturedAtMs;
          if (age > 320) return;
          const timestamp = timeline.audio(event.data.capturedAtMs);
          data = new AudioData({ format: 'f32-planar', sampleRate: 48_000, numberOfFrames: AUDIO_FRAMES,
            numberOfChannels: 2, timestamp, data: event.data.data });
          this.captured.set(timestamp, { epoch, captureMs: Math.round(socket.serverNow() - age) });
          if (this.captured.size > 64) this.captured.delete(this.captured.keys().next().value!);
          this.encoder.encode(data);
        } catch (error) {
          this.stop(`Áudio indisponível (${String(error)}); o vídeo continua.`);
        } finally {
          data?.close();
          if (!this.stopped) this.port.postMessage('ack');
        }
      };
      this.changed(true, 'Áudio compartilhado ativo.');
    } catch (error) { this.stop(`${String(error)} O vídeo continua sem áudio.`); }
  }
  invalidate(): void { this.captured.clear(); }
  takeKbps(): number { const kbps = Math.round(this.bytes * 8 / 1000); this.bytes = 0; return kbps; }
  stop(message = 'A captura de áudio terminou; o vídeo continua.'): void {
    if (this.stopped) return;
    this.stopped = true;
    this.port.close();
    if (this.encoder && this.encoder.state !== 'closed') this.encoder.close();
    this.encoder = null;
    this.config = undefined;
    this.captured.clear();
    this.changed(false, message);
  }
}
