interface Frame { timestamp: number; close(): void }
const MAX_WAIT_MS = 320;
/** Retém apenas a janela curta necessária para sincronizar o desenho com o áudio. */
export class VideoRenderQueue<T extends Frame = Frame> {
  private readonly frames: T[] = [];
  private waitingSince: number | null = null;
  constructor(private readonly now: () => number = () => performance.now()) {}
  get hasFrames(): boolean { return this.frames.length > 0; }
  push(frame: T): void {
    if (this.waitingSince === null) this.waitingSince = this.now();
    this.frames.push(frame);
    while (this.frames.length > 24) this.frames.shift()!.close();
  }
  take(delayMs: (ptsUs: number) => number): T | null {
    let chosen: T | null = null;
    // O áudio pode reajustar seu relógio. Esse reajuste não pode adiar o vídeo para sempre.
    let recover = this.waitingSince !== null && this.now() - this.waitingSince >= MAX_WAIT_MS;
    while (this.frames.length) {
      const delay = delayMs(this.frames[0]!.timestamp);
      recover ||= !Number.isFinite(delay) || delay > MAX_WAIT_MS;
      if (!recover && delay > 0) break;
      chosen?.close();
      chosen = this.frames.shift()!;
    }
    if (chosen) this.waitingSince = this.frames.length ? this.now() : null;
    return chosen;
  }
  clear(): void {
    this.frames.splice(0).forEach((frame) => frame.close());
    this.waitingSince = null;
  }
}
