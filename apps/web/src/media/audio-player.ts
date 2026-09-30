import { decodeHeader, Kind, payloadOf, seqGap, type AudioConfig } from '@telao/protocol';
import { PlayoutClock } from './audio-logic.ts';
export interface AudioStatus { available: boolean; enabled: boolean; failed: boolean; message: string }
export class AudioPlayer {
  private config: AudioConfig | undefined;
  private epoch = -1;
  private context: AudioContext | null = null;
  private gain: GainNode | null = null;
  private decoder: AudioDecoder | null = null;
  private enabled = false;
  private error: string | undefined;
  private volume = 1;
  private generation = 0;
  private activation = 0;
  private seq: number | null = null;
  private lastEnd = 0;
  private readonly clock = new PlayoutClock();
  private readonly sources = new Set<AudioBufferSourceNode>();
  constructor(private readonly changed: (status: AudioStatus) => void, private readonly slot = 0) {}
  setConfig(epoch: number, audio?: AudioConfig): void {
    if (this.epoch === epoch && JSON.stringify(this.config) === JSON.stringify(audio)) return;
    this.activation++;
    this.epoch = epoch;
    this.config = audio;
    this.error = undefined;
    this.discontinuity();
    if (!audio) this.mute();
    else if (this.enabled) this.configure();
    this.emit();
  }
  async enable(): Promise<void> {
    if (!this.config) return;
    this.error = undefined;
    const activation = ++this.activation;
    try {
      if (typeof AudioDecoder === 'undefined' || typeof AudioContext === 'undefined') throw new Error('Este cliente não suporta áudio Opus.');
      if (!this.context || this.context.state === 'closed') {
        this.context = new AudioContext({ sampleRate: 48_000, latencyHint: 'interactive' });
        this.gain = this.context.createGain();
        this.gain.gain.value = this.volume;
        this.gain.connect(this.context.destination);
        this.context.onstatechange = () => {
          if (this.context?.state !== 'running') this.discontinuity();
          this.emit();
        };
      }
      // Executado pelo clique do usuário, inclusive em clientes que bloqueiam autoplay.
      await this.context.resume();
      if (activation !== this.activation || !this.config) return;
      if (this.context.state !== 'running') throw new Error('Clique em Ativar som para tentar novamente.');
      this.enabled = true;
      this.configure();
      this.emit();
    } catch (error) { this.fail(String(error)); }
  }
  mute(): void {
    this.activation++;
    this.enabled = false;
    this.discontinuity();
    if (this.context?.state === 'running') void this.context.suspend().catch(() => {});
    this.emit();
  }
  setVolume(volume: number): void {
    this.volume = Math.min(1, Math.max(0, Number.isFinite(volume) ? volume : 0));
    if (this.gain) this.gain.gain.value = this.volume;
  }
  onPacket(packet: ArrayBuffer): void {
    if (!this.config || !this.enabled || this.context?.state !== 'running') return;
    let h;
    const bytes = new Uint8Array(packet);
    try { h = decodeHeader(bytes); } catch { return; }
    if (h.kind !== Kind.Audio || h.slot !== this.slot || h.epoch !== this.epoch) return;
    if (this.seq !== null && seqGap(this.seq, h.seq) > 0) this.discontinuity();
    try {
      if (!this.decoder || this.decoder.state === 'closed' || this.decoder.decodeQueueSize > 12) this.configure();
      this.seq = h.seq;
      this.decoder?.decode(new EncodedAudioChunk({ type: 'key', timestamp: h.ptsUs, data: payloadOf(bytes) }));
    } catch (error) { this.fail(`Áudio indisponível: ${String(error)}`); }
  }
  delayMs(ptsUs: number): number {
    if (!this.enabled || this.context?.state !== 'running' || this.context.currentTime > this.lastEnd + 0.32) return 0;
    return this.clock.delayMs(ptsUs, this.context.currentTime);
  }
  discontinuity(): void {
    this.generation++;
    if (this.decoder && this.decoder.state !== 'closed') this.decoder.close();
    this.decoder = null;
    this.seq = null;
    this.cancelSources();
    this.clock.reset();
    this.lastEnd = 0;
  }
  reset(): void { this.config = undefined; this.epoch = -1; this.error = undefined; this.mute(); }
  close(): void {
    this.reset();
    if (this.context) {
      this.context.onstatechange = null;
      void this.context.close().catch(() => {});
    }
    this.gain?.disconnect();
    this.context = null;
    this.gain = null;
  }
  private configure(): void {
    this.discontinuity();
    if (!this.config || !this.enabled) return;
    const generation = this.generation;
    try {
      this.decoder = new AudioDecoder({ output: (frame) => this.onAudio(frame, generation), error: (e) => {
        if (generation === this.generation) this.fail(`Não foi possível reproduzir o áudio: ${e.message}`);
      } });
      this.decoder.configure(this.config); // Opus cru: não usa description/contêiner Ogg.
    } catch (error) { this.fail(`Áudio indisponível: ${String(error)}`); }
  }
  private onAudio(frame: AudioData, generation: number): void {
    try {
      if (generation !== this.generation || !this.enabled || this.context?.state !== 'running' || !this.gain) return;
      const duration = frame.numberOfFrames / frame.sampleRate;
      if (duration <= 0 || duration > 0.12 || frame.numberOfChannels > 2) return;
      const plan = this.clock.schedule(frame.timestamp, duration, this.context.currentTime);
      if (!plan) return;
      if (plan.reset) this.cancelSources();
      const buffer = this.context.createBuffer(frame.numberOfChannels, frame.numberOfFrames, frame.sampleRate);
      for (let channel = 0; channel < frame.numberOfChannels; channel++) {
        frame.copyTo(buffer.getChannelData(channel), { planeIndex: channel, format: 'f32-planar' });
      }
      const source = this.context.createBufferSource();
      source.buffer = buffer;
      source.connect(this.gain);
      source.onended = () => { source.disconnect(); this.sources.delete(source); };
      this.sources.add(source);
      source.start(plan.at);
      this.lastEnd = plan.at + duration;
    } catch (error) { this.fail(`Áudio indisponível: ${String(error)}`); }
    finally { frame.close(); }
  }
  private cancelSources(): void {
    for (const source of this.sources) { source.onended = null; try { source.stop(); } catch {} source.disconnect(); }
    this.sources.clear();
  }
  private fail(message: string): void { this.error = message; this.mute(); }
  private emit(): void {
    const enabled = this.enabled && this.context?.state === 'running';
    this.changed({ available: !!this.config, enabled, failed: this.error !== undefined,
      message: this.error ?? (!this.config ? 'Transmissão sem áudio.' : enabled ? 'Som ativo' : 'Clique em Ativar som para ouvir a transmissão.') });
  }
}
