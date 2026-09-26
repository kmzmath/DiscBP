import { encodePacket, Kind, type AudioConfig } from '@telao/protocol';

export const TAB_AUDIO: AudioConfig = { codec: 'opus', sampleRate: 48_000, numberOfChannels: 2, bitrate: 96_000 };
export const AUDIO_BUFFER_S = 0.08;
export const AUDIO_MAX_BUFFER_S = 0.32;
export const AUDIO_FRAMES = 960; // 20 ms a 48 kHz

/** Recebe somente o stream autorizado pelo seletor getDisplayMedia, nunca microfone. */
export function keepDisplayAudio(stream: MediaStream): boolean {
  const tracks = stream.getAudioTracks();
  // Valida a superfície de vídeo, não a origem do áudio: a API não atesta isolamento da janela.
  const surface = stream.getVideoTracks()[0]?.getSettings().displaySurface;
  const allowed = surface === 'browser' || surface === 'window' || surface === 'monitor';
  if (!allowed) tracks.forEach((track) => track.stop());
  return allowed && tracks.length > 0;
}
/** A/V compartilham a origem; a cadência do vídeo usa os timestamps reais da captura. */
export class CaptureTimeline {
  private videoOrigin: { timestampUs: number; ptsUs: number } | null = null;
  constructor(private readonly startedAtMs: number) {}
  video(timestampUs: number, nowMs: number): number {
    this.videoOrigin ??= { timestampUs, ptsUs: this.audio(nowMs) };
    return Math.max(0, Math.round(this.videoOrigin.ptsUs + timestampUs - this.videoOrigin.timestampUs));
  }
  audio(capturedAtMs: number): number { return Math.max(0, Math.round((capturedAtMs - this.startedAtMs) * 1000)); }
}
export class AudioPacketizer {
  private seq = 0;
  packet(chunk: { timestamp: number; byteLength: number; copyTo(dest: Uint8Array): void }, epoch: number, captureMs: number): Uint8Array {
    const data = new Uint8Array(chunk.byteLength);
    chunk.copyTo(data);
    return encodePacket({ kind: Kind.Audio, key: true, slot: 0, epoch, seq: this.seq++, ptsUs: Math.max(0, chunk.timestamp), captureMs }, data);
  }
}
/** Relaciona ptsUs com AudioContext.currentTime; descarta acúmulo em vez de tocar áudio velho. */
export class PlayoutClock {
  private origin: { ptsUs: number; time: number } | null = null;
  private lastPts = -1;
  schedule(ptsUs: number, duration: number, now: number): { at: number; reset: boolean } | null {
    if (ptsUs <= this.lastPts) return null;
    this.lastPts = ptsUs;
    let at = this.origin ? this.origin.time + (ptsUs - this.origin.ptsUs) / 1e6 : now + AUDIO_BUFFER_S;
    const reset = !this.origin || at < now - 0.04 || at + duration - now > AUDIO_MAX_BUFFER_S;
    if (reset) { at = now + AUDIO_BUFFER_S; this.origin = { ptsUs, time: at }; }
    return { at: Math.max(now, at), reset };
  }
  delayMs(ptsUs: number, now: number): number {
    return this.origin ? (this.origin.time + (ptsUs - this.origin.ptsUs) / 1e6 - now) * 1000 : 0;
  }
  reset(): void { this.origin = null; this.lastPts = -1; }
}
