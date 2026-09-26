/** Contadores do Worker. O timer pode atrasar: as taxas usam a duração real da amostra. */
export class BroadcastMeter {
  private captured = 0;
  private encoded = 0;
  private accepted = 0;
  private bytes = 0;
  private lastCapture: number | null = null;
  private lastOutput: number | null = null;
  private previous: number;

  constructor(private readonly started: number) { this.previous = started; }

  capture(now: number): void { this.captured++; this.lastCapture = now; }
  output(now: number): void { this.encoded++; this.lastOutput = now; }
  sent(bytes: number): void { this.accepted++; this.bytes += bytes; }

  /** audioKbits é a quantidade acumulada desde a última amostra, antes de dividir pelo tempo. */
  sample(now: number, audioKbits: number) {
    const intervalMs = Math.max(1, now - this.previous);
    const seconds = intervalMs / 1000;
    const stats = {
      elapsedMs: Math.round(now - this.started),
      intervalMs: Math.round(intervalMs),
      captureFps: +(this.captured / seconds).toFixed(1),
      encodedFps: +(this.encoded / seconds).toFixed(1),
      fps: +(this.accepted / seconds).toFixed(1),
      mbps: +((this.bytes * 8) / seconds / 1e6).toFixed(2),
      audioKbps: Math.round(audioKbits / seconds),
      lastCaptureAgeMs: this.lastCapture === null ? null : Math.round(now - this.lastCapture),
      lastOutputAgeMs: this.lastOutput === null ? null : Math.round(now - this.lastOutput),
    };
    this.previous = now;
    this.captured = this.encoded = this.accepted = this.bytes = 0;
    return stats;
  }
}
