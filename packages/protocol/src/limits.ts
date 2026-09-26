// Limites e tempos compartilhados entre servidor e navegador (plano, seção 4.4; medições em docs/medicoes.md).

const KiB = 1024;
const MiB = 1024 * KiB;

/** Servidor: espectador com mais que isso na fila de saída perde quadros até o próximo keyframe. */
export const VIEWER_HIGH_WATER = 2 * MiB;
/** Transmissor: com mais que isso na fila do WS, descarta quadros antes de codificar. */
export const BROADCASTER_HIGH_WATER = 1 * MiB;
export const ENCODE_QUEUE_MAX = 2;
export const DECODE_QUEUE_MAX = 3;
/** Intervalo mínimo entre pedidos de keyframe ao mesmo transmissor. */
export const KEY_MIN_INTERVAL_MS = 1000;

export const SHARE_TICKET_TTL_MS = 60_000;
export const PASS_TTL_MS = 5 * 60_000;
export const SESSION_TTL_MS = 12 * 60 * 60_000;

/** A transmissão sobrevive a uma queda do transmissor por este tempo (sala vazia não guarda outro estado). */
export const BROADCASTER_RECONNECT_GRACE_MS = 10_000;
/** O proxy derruba WS calado em ~125 s (medido); 15 s dá folga de sobra. */
export const PING_INTERVAL_MS = 15_000;
export const DEAD_AFTER_MS = 45_000;
export const VOICE_RECHECK_MS = 60_000;

/** 8 MiB passaram pelo proxy nos dois sentidos; keyframes reais ficam em 100–300 KB. */
export const MAX_PACKET_BYTES = 4 * MiB;
/** Mensagens de controle (JSON), em caracteres. */
export const MAX_CONTROL_CHARS = 16 * KiB;
