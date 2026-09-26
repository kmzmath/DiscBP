// Mensagens de controle (frames de texto, JSON com campo `t`). Plano, seção 4.2.
import * as v from 'valibot';
import { MAX_SLOTS, ProtocolError } from './header.ts';
import { MAX_CONTROL_CHARS } from './limits.ts';

const int = (min: number, max: number) => v.pipe(v.number(), v.integer(), v.minValue(min), v.maxValue(max));
const Slot = int(0, MAX_SLOTS - 1);

const AudioConfigSchema = v.object({
  codec: v.literal('opus'),
  sampleRate: v.literal(48_000),
  numberOfChannels: int(1, 2),
  bitrate: int(6_000, 128_000),
});

const VideoConfigSchema = v.object({
  // VP8 é a alternativa para clientes que recusam H.264.
  codec: v.pipe(v.string(), v.regex(/^(avc1\.[0-9a-fA-F]{6}|vp8)$/)),
  width: int(2, 4096),
  height: int(2, 4096),
  fps: int(1, 60),
  bitrate: int(100_000, 20_000_000),
});

const ClientMessageSchema = v.variant('t', [
  v.object({ t: v.literal('hello'), v: v.literal(1), pass: v.pipe(v.string(), v.minLength(1), v.maxLength(2048)) }),
  v.object({ t: v.literal('ping'), c: v.pipe(v.number(), v.finite()) }),
  v.object({ t: v.literal('config'), epoch: int(0, 0xffff), video: VideoConfigSchema, audio: v.optional(AudioConfigSchema) }),
  v.object({ t: v.literal('watch'), slot: Slot, additive: v.optional(v.boolean()) }),
  v.object({ t: v.literal('unwatch'), slot: Slot }),
  v.object({ t: v.literal('need-key'), slot: Slot }),
  v.object({ t: v.literal('video-fallback'), slot: Slot, epoch: int(0, 0xffff) }),
  v.object({
    t: v.literal('stats'),
    slot: v.optional(Slot),
    fps: v.pipe(v.number(), v.finite(), v.minValue(0), v.maxValue(240)),
    latencyMs: v.pipe(v.number(), v.finite(), v.minValue(-60_000), v.maxValue(60_000)),
    dropped: int(0, Number.MAX_SAFE_INTEGER),
  }),
  v.object({ t: v.literal('stop') }),
]);

export type VideoConfig = v.InferOutput<typeof VideoConfigSchema>;
export type AudioConfig = v.InferOutput<typeof AudioConfigSchema>;
export interface MediaConfig { epoch: number; video: VideoConfig; audio?: AudioConfig }
export type ClientMessage = v.InferOutput<typeof ClientMessageSchema>;

/** Valida uma mensagem vinda do cliente (não confiável). Campos extras são descartados. */
export function parseClientMessage(text: string): ClientMessage {
  if (text.length > MAX_CONTROL_CHARS) throw new ProtocolError('too-large');
  let data: unknown;
  try {
    data = JSON.parse(text);
  } catch {
    throw new ProtocolError('json');
  }
  const result = v.safeParse(ClientMessageSchema, data);
  if (!result.success) throw new ProtocolError('schema');
  return result.output;
}

// ── Servidor → cliente ────────────────────────────────────────────────────────

export type Role = 'viewer' | 'broadcaster';

export interface PublicUser {
  id: string;
  name: string;
  /** Hash do avatar do Discord, ou null. */
  avatar: string | null;
}

export interface BroadcasterInfo {
  slot: number;
  user: PublicUser;
  config: MediaConfig | null;
  /** Início da transmissão, relógio do servidor (ms). */
  since: number;
}

export type EndReason = 'stopped' | 'disconnected' | 'left-voice' | 'replaced';

export type ServerMessage =
  | { t: 'welcome'; role: Role; roomId: string; you: PublicUser; serverMs: number }
  | { t: 'pong'; c: number; s: number }
  | { t: 'room'; broadcasters: BroadcasterInfo[]; viewers: PublicUser[] }
  | ({ t: 'config'; slot: number } & MediaConfig)
  | { t: 'key-request' }
  | { t: 'video-fallback'; slot: number; epoch: number }
  | { t: 'slow'; slot: number }
  | { t: 'stats'; from: string; fps: number; latencyMs: number; dropped: number }
  | { t: 'ended'; slot: number; reason: EndReason }
  | { t: 'error'; code: string; message: string };

export const CloseCode = {
  /** Mensagem malformada ou fora do protocolo (código padrão de WebSocket). */
  ProtocolError: 1008,
  AuthFailed: 4001,
  Forbidden: 4003,
  /** Nenhuma mensagem por DEAD_AFTER_MS (o cliente parou de mandar ping). */
  Timeout: 4008,
  RoomBusy: 4009,
  Replaced: 4010,
  RoomClosed: 4011,
} as const;
