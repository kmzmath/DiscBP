// Mensagens entre a página de transmissão e o Worker que captura, codifica e envia.
import type { PresetId } from '@telao/protocol';
import type { SocketStatus } from '../net/room-socket.ts';

export type BroadcastEndReason = 'user-stop' | 'capture-ended' | 'capture-read-error' | 'connection-ended';

export type ToWorker =
  | {
      type: 'start';
      /** Quadros da captura (MediaStreamTrackProcessor.readable), transferido para o Worker. */
      readable: ReadableStream<VideoFrame>;
      /** Porta direta do AudioWorklet: a captura continua com a aba minimizada. */
      audioPort?: MessagePort;
      startedAtMs: number;
      preset: PresetId;
      compatibility?: boolean;
      wsUrl: string;
      roomId: string;
      session: string;
      /** Passe do resgate do ticket; depois disso o Worker pede passes novos com a sessão. */
      firstPass: string | null;
    }
  | { type: 'preset'; preset: PresetId }
  | { type: 'audio-stop' }
  | { type: 'compatibility' }
  | { type: 'stop'; reason?: 'capture-ended' };

export interface BroadcastStats {
  /** Tempo desde o início no Worker e duração real da amostra. */
  elapsedMs: number;
  intervalMs: number;
  /** Quadros por segundo aceitos pelo socket para envio, sem confirmação do espectador. */
  fps: number;
  encodedFps: number;
  mbps: number;
  droppedEncoder: number;
  droppedNetwork: number;
  encodeQueue: number;
  bufferedKiB: number;
  overloaded: boolean;
  width: number;
  height: number;
  codec: string | null;
  rttMs: number | null;
  audioKbps: number;
  /** Quadros lidos do processor; não mede a taxa interna da captura do navegador. */
  captureFps: number;
  lastCaptureAgeMs: number | null;
  lastOutputAgeMs: number | null;
  targetFps: number;
  /** Preferência solicitada ao encoder, sem afirmar qual implementação foi escolhida. */
  encoderPreference: HardwareAcceleration | null;
  reconfiguring: boolean;
  connection: SocketStatus;
}

export type FromWorker =
  | { type: 'status'; status: SocketStatus; detail?: string }
  | { type: 'stats'; stats: BroadcastStats }
  | { type: 'viewers'; count: number }
  | { type: 'error'; message: string }
  | { type: 'audio'; enabled: boolean; message: string }
  | { type: 'compatibility'; message: string }
  | { type: 'ended'; reason: BroadcastEndReason };
