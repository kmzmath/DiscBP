import { Kind, type MediaHeader } from '@telao/protocol';
import { describe, expect, it } from 'vitest';
import { PlayerGate } from '../src/media/player-gate.ts';

const h = (seq: number, { key = false, epoch = 1, kind = Kind.Video as Kind } = {}): MediaHeader => ({
  kind,
  key,
  slot: 0,
  epoch,
  seq,
  ptsUs: seq * 33_333,
  captureMs: 0,
});

/** Porteiro já configurado no epoch 1 e com o primeiro keyframe (seq 0) aceito. */
function live(now = 0) {
  const g = new PlayerGate();
  g.setEpoch(1);
  expect(g.onPacket(h(0, { key: true }), 0, now)).toBe('decode');
  return g;
}

describe('PlayerGate', () => {
  it('sem config, nada é decodificado', () => {
    const g = new PlayerGate();
    expect(g.onPacket(h(0, { key: true }), 0, 0)).toBe('drop');
  });

  it('depois da config, espera o keyframe e então decodifica os deltas', () => {
    const g = new PlayerGate();
    g.setEpoch(1);
    expect(g.onPacket(h(0), 0, 0)).toBe('drop');
    expect(g.onPacket(h(1, { key: true }), 0, 0)).toBe('decode');
    expect(g.onPacket(h(2), 0, 0)).toBe('decode');
  });

  it('pacote de outro epoch é descartado (config antiga ou nova ainda não recebida)', () => {
    const g = live();
    expect(g.onPacket(h(1, { epoch: 2, key: true }), 0, 0)).toBe('drop');
    expect(g.onPacket(h(2), 0, 0)).toBe('decode');
  });

  it('config nova volta a esperar keyframe', () => {
    const g = live();
    g.setEpoch(2);
    expect(g.onPacket(h(1, { epoch: 2 }), 0, 0)).toBe('drop');
    expect(g.onPacket(h(2, { epoch: 2, key: true }), 0, 0)).toBe('decode');
  });

  it('buraco na sequência (o servidor descartou quadros): espera keyframe e pede um', () => {
    const g = live();
    expect(g.onPacket(h(1), 0, 0)).toBe('decode');
    expect(g.onPacket(h(5), 0, 0)).toBe('drop');
    expect(g.takeKeyRequest(0)).toBe(true);
    expect(g.onPacket(h(6), 0, 0)).toBe('drop');
    expect(g.onPacket(h(7, { key: true }), 0, 0)).toBe('decode');
    expect(g.dropped).toBe(2);
  });

  it('keyframe logo depois do buraco decodifica sem esperar mais', () => {
    const g = live();
    expect(g.onPacket(h(9, { key: true }), 0, 0)).toBe('decode');
  });

  it('decoder com mais de 3 quadros na fila: descarta até o próximo keyframe e pede um', () => {
    const g = live();
    expect(g.onPacket(h(1), 3, 0)).toBe('decode');
    expect(g.onPacket(h(2), 4, 0)).toBe('reset');
    expect(g.takeKeyRequest(0)).toBe(true);
    expect(g.onPacket(h(3), 0, 0)).toBe('drop');
    expect(g.onPacket(h(4, { key: true }), 0, 0)).toBe('decode');
  });

  it('erro no decoder: espera keyframe e pede um', () => {
    const g = live();
    g.onDecoderError();
    expect(g.takeKeyRequest(0)).toBe(true);
    expect(g.onPacket(h(1), 0, 0)).toBe('drop');
  });

  it('pedidos de keyframe: no máximo 1 por segundo, e só quando há motivo', () => {
    const g = live();
    expect(g.takeKeyRequest(0)).toBe(false);
    g.onDecoderError();
    expect(g.takeKeyRequest(100)).toBe(true);
    g.onDecoderError();
    expect(g.takeKeyRequest(600)).toBe(false);
    expect(g.takeKeyRequest(1099)).toBe(false);
    expect(g.takeKeyRequest(1100)).toBe(true);
    expect(g.takeKeyRequest(5000)).toBe(false);
  });

  it('áudio não passa pelo porteiro de vídeo', () => {
    const g = live();
    expect(g.onPacket(h(1, { kind: Kind.Audio }), 0, 0)).toBe('drop');
    expect(g.onPacket(h(1), 0, 0)).toBe('decode');
  });
});
