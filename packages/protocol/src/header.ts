// Cabeçalho binário dos pacotes de mídia (24 bytes, big-endian). Ver docs/protocolo.md.
//
//  0 u8  version   · 1 u8 kind · 2 u8 flags (bit0 = KEY) · 3 u8 slot
//  4 u16 epoch     · 6 u16 reserved (0)
//  8 u32 seq       · 12 u64 ptsUs · 20 u32 captureMs · 24… payload

export const HEADER_BYTES = 24;
export const PROTOCOL_VERSION = 1;
export const MAX_SLOTS = 4;
const FLAG_KEY = 0x01;

export const Kind = { Video: 1, Audio: 2 } as const;
export type Kind = (typeof Kind)[keyof typeof Kind];

export interface MediaHeader {
  kind: Kind;
  /** Quadro-chave: o decoder consegue começar por aqui. */
  key: boolean;
  /** Transmissor na sala (0–3). Quem envia manda 0; o servidor sobrescreve. */
  slot: number;
  /** Muda a cada reconfiguração do encoder; u16 com volta. */
  epoch: number;
  /** Por (slot, kind); u32 com volta. */
  seq: number;
  /** Tempo de mídia em µs desde o início da transmissão. */
  ptsUs: number;
  /** Relógio do servidor em ms (mod 2³²) na hora do encode; só para medir latência. */
  captureMs: number;
}

export type ProtocolErrorReason =
  // pacotes binários
  | 'short'
  | 'version'
  | 'kind'
  | 'slot'
  | 'pts'
  // mensagens de controle
  | 'too-large'
  | 'json'
  | 'schema';

export class ProtocolError extends Error {
  constructor(readonly reason: ProtocolErrorReason) {
    super(`protocolo: ${reason}`);
  }
}

// Buffers do Node costumam ser fatias de um pool: o DataView precisa respeitar byteOffset.
function viewOf(bytes: Uint8Array): DataView {
  return new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
}

function checkSlot(slot: number): void {
  if (!Number.isInteger(slot) || slot < 0 || slot >= MAX_SLOTS) throw new ProtocolError('slot');
}

export function encodePacket(header: MediaHeader, payload: Uint8Array): Uint8Array {
  checkSlot(header.slot);
  if (!Number.isSafeInteger(header.ptsUs) || header.ptsUs < 0) throw new ProtocolError('pts');

  const packet = new Uint8Array(HEADER_BYTES + payload.byteLength);
  const view = viewOf(packet);
  view.setUint8(0, PROTOCOL_VERSION);
  view.setUint8(1, header.kind);
  view.setUint8(2, header.key ? FLAG_KEY : 0);
  view.setUint8(3, header.slot);
  view.setUint16(4, header.epoch & 0xffff);
  view.setUint32(8, header.seq >>> 0);
  view.setBigUint64(12, BigInt(header.ptsUs));
  view.setUint32(20, header.captureMs >>> 0);
  packet.set(payload, HEADER_BYTES);
  return packet;
}

export function decodeHeader(packet: Uint8Array): MediaHeader {
  if (packet.byteLength < HEADER_BYTES) throw new ProtocolError('short');
  const view = viewOf(packet);
  if (view.getUint8(0) !== PROTOCOL_VERSION) throw new ProtocolError('version');
  const kind = view.getUint8(1);
  if (kind !== Kind.Video && kind !== Kind.Audio) throw new ProtocolError('kind');
  const slot = view.getUint8(3);
  if (slot >= MAX_SLOTS) throw new ProtocolError('slot');
  return {
    kind,
    key: (view.getUint8(2) & FLAG_KEY) !== 0,
    slot,
    epoch: view.getUint16(4),
    seq: view.getUint32(8),
    ptsUs: Number(view.getBigUint64(12)),
    captureMs: view.getUint32(20),
  };
}

export function payloadOf(packet: Uint8Array): Uint8Array {
  return packet.subarray(HEADER_BYTES);
}

/** Usado pelo servidor no relay: carimba o slot sem copiar o pacote. */
export function setSlot(packet: Uint8Array, slot: number): void {
  checkSlot(slot);
  packet[3] = slot;
}

/** Quantos pacotes faltam entre dois `seq` consecutivos recebidos (0 = nenhum), considerando a volta do u32. */
export function seqGap(prev: number, next: number): number {
  return (next - prev - 1) >>> 0;
}

/** `nowMs − captureMs` no relógio de 32 bits, com sinal (negativo se a estimativa do relógio adiantou). */
export function elapsedMs(captureMs: number, nowMs: number): number {
  return ((nowMs >>> 0) - captureMs) | 0;
}
