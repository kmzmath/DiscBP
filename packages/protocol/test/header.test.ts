import { describe, expect, it } from 'vitest';
import {
  decodeHeader,
  elapsedMs,
  encodePacket,
  HEADER_BYTES,
  Kind,
  type MediaHeader,
  payloadOf,
  ProtocolError,
  seqGap,
  setSlot,
} from '../src/header.ts';

// Cabeçalho de referência e seus bytes, calculados à mão a partir da tabela 4.1 do plano (big-endian).
const HEADER: MediaHeader = {
  kind: Kind.Video,
  key: true,
  slot: 2,
  epoch: 0x0102,
  seq: 0x0a0b0c0d,
  ptsUs: 4294967298, // 0x00000001_00000002
  captureMs: 0xdeadbeef,
};
const BYTES = [
  0x01, // version
  0x01, // kind = vídeo
  0x01, // flags: KEY
  0x02, // slot
  0x01, 0x02, // epoch
  0x00, 0x00, // reserved
  0x0a, 0x0b, 0x0c, 0x0d, // seq
  0x00, 0x00, 0x00, 0x01, 0x00, 0x00, 0x00, 0x02, // ptsUs (u64)
  0xde, 0xad, 0xbe, 0xef, // captureMs
  0xaa, 0xbb, // payload
];

function errorReason(fn: () => unknown): string | undefined {
  try {
    fn();
  } catch (e) {
    if (e instanceof ProtocolError) return e.reason;
    throw e;
  }
  return undefined;
}

describe('encodePacket', () => {
  it('escreve os 24 bytes do cabeçalho em big-endian seguidos do payload', () => {
    const packet = encodePacket(HEADER, new Uint8Array([0xaa, 0xbb]));
    expect(HEADER_BYTES).toBe(24);
    expect([...packet]).toEqual(BYTES);
  });

  it('delta (key=false) sai com flags zerado', () => {
    const packet = encodePacket({ ...HEADER, key: false }, new Uint8Array());
    expect(packet[2]).toBe(0x00);
    expect(packet.length).toBe(24);
  });

  it.each([
    ['seq', { seq: 0x1_0000_0005 }, 8, [0x00, 0x00, 0x00, 0x05]],
    ['epoch', { epoch: 0x1_0003 }, 4, [0x00, 0x03]],
    // Date.now() típico: 1790131979475 mod 2^32 = 3425584339 = 0xcc2e44d3
    ['captureMs', { captureMs: 1790131979475 }, 20, [0xcc, 0x2e, 0x44, 0xd3]],
  ])('%s dá a volta (módulo do tamanho do campo)', (_name, patch, offset, expected) => {
    const packet = encodePacket({ ...HEADER, ...patch }, new Uint8Array());
    expect([...packet.subarray(offset, offset + expected.length)]).toEqual(expected);
  });

  it.each([
    ['ptsUs negativo', { ptsUs: -1 }, 'pts'],
    ['ptsUs fracionário', { ptsUs: 1.5 }, 'pts'],
    ['slot 4', { slot: 4 }, 'slot'],
    ['slot negativo', { slot: -1 }, 'slot'],
  ])('recusa %s', (_name, patch, reason) => {
    expect(errorReason(() => encodePacket({ ...HEADER, ...patch }, new Uint8Array()))).toBe(reason);
  });
});

describe('decodeHeader', () => {
  it('lê os campos a partir dos bytes', () => {
    expect(decodeHeader(new Uint8Array(BYTES))).toEqual(HEADER);
  });

  it('lê certo um Buffer que é fatia de um pool (byteOffset ≠ 0)', () => {
    const pool = Buffer.alloc(100, 0xff);
    pool.set(BYTES, 37);
    expect(decodeHeader(pool.subarray(37, 37 + BYTES.length))).toEqual(HEADER);
  });

  it.each([
    ['menos de 24 bytes', BYTES.slice(0, 23), 'short'],
    ['versão desconhecida', [0x02, ...BYTES.slice(1)], 'version'],
    ['kind 0', [0x01, 0x00, ...BYTES.slice(2)], 'kind'],
    ['kind 3', [0x01, 0x03, ...BYTES.slice(2)], 'kind'],
    ['slot 4', [...BYTES.slice(0, 3), 0x04, ...BYTES.slice(4)], 'slot'],
  ])('recusa %s', (_name, bytes, reason) => {
    expect(errorReason(() => decodeHeader(new Uint8Array(bytes)))).toBe(reason);
  });
});

describe('payloadOf', () => {
  it('devolve os bytes depois do cabeçalho sem copiar', () => {
    const packet = new Uint8Array(BYTES);
    const payload = payloadOf(packet);
    expect([...payload]).toEqual([0xaa, 0xbb]);
    expect(payload.buffer).toBe(packet.buffer);
  });
});

describe('setSlot', () => {
  it('reescreve o slot no lugar, inclusive numa fatia de Buffer', () => {
    const pool = Buffer.alloc(100);
    pool.set(BYTES, 10);
    const packet = pool.subarray(10, 10 + BYTES.length);
    setSlot(packet, 3);
    expect(pool[13]).toBe(3);
    expect(decodeHeader(packet).slot).toBe(3);
  });

  it('recusa slot fora de 0–3', () => {
    expect(errorReason(() => setSlot(new Uint8Array(BYTES), 4))).toBe('slot');
  });
});

describe('seqGap', () => {
  it.each([
    [7, 8, 0],
    [5, 8, 2],
    [0xffffffff, 0, 0],
    [0xfffffffe, 1, 2],
  ])('de %i para %i faltam %i pacotes', (prev, next, missing) => {
    expect(seqGap(prev, next)).toBe(missing);
  });
});

describe('elapsedMs', () => {
  it('mede a diferença pelo relógio de 32 bits', () => {
    // captureMs = 1790131979475 mod 2^32 = 3425584339
    expect(elapsedMs(3425584339, 1790131979475 + 120)).toBe(120);
  });

  it('atravessa a volta do u32', () => {
    // captura em 2^32 − 16; agora é 16 ms depois da volta
    expect(elapsedMs(0xfffffff0, 4294967296 * 417 + 16)).toBe(32);
  });

  it('fica negativo quando o relógio estimado adianta', () => {
    expect(elapsedMs(3425584339 + 5, 1790131979475)).toBe(-5);
  });
});
