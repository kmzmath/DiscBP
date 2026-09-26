import type { BroadcastEndReason, BroadcastStats } from '../media/broadcaster-messages.ts';

interface CaptureSource {
  displaySurface: string | null;
  width: number | null;
  height: number | null;
  frameRate: number | null;
  audioMode: 'browser-picker';
  audioRequested: boolean;
  audioTrackProvided: boolean;
}

/** Histórico só em memória. Nunca serializar sessão, URL, track ou mensagem de erro arbitrária. */
export class BroadcastDiagnostics {
  private source: CaptureSource | null = null;
  private samples: BroadcastStats[] = [];
  private endReason: BroadcastEndReason | null = null;

  reset(source: CaptureSource): void {
    const { displaySurface, width, height, frameRate, audioMode, audioRequested, audioTrackProvided } = source;
    this.source = { displaySurface, width, height, frameRate, audioMode, audioRequested, audioTrackProvided };
    this.samples = [];
    this.endReason = null;
  }

  ended(reason: BroadcastEndReason): void { this.endReason = reason; }

  add(s: BroadcastStats): void {
    // Lista explícita para impedir que campos futuros de autenticação entrem no relatório.
    const { elapsedMs, intervalMs, fps, captureFps, encodedFps, mbps, audioKbps, droppedEncoder,
      droppedNetwork, encodeQueue, bufferedKiB, overloaded, width, height, codec, rttMs,
      lastCaptureAgeMs, lastOutputAgeMs, targetFps, encoderPreference, reconfiguring, connection } = s;
    this.samples.push({ elapsedMs, intervalMs, fps, captureFps, encodedFps, mbps, audioKbps, droppedEncoder,
      droppedNetwork, encodeQueue, bufferedKiB, overloaded, width, height, codec, rttMs,
      lastCaptureAgeMs, lastOutputAgeMs, targetFps, encoderPreference, reconfiguring, connection });
    if (this.samples.length > 60) this.samples.shift();
  }

  serialize(): string {
    return JSON.stringify({ format: 'telao-broadcast-diagnostics-v1',
      source: this.source, endReason: this.endReason, samples: this.samples }, null, 2);
  }
}
