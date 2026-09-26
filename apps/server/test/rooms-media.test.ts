import { decodeHeader, encodePacket, Kind, type VideoConfig } from '@telao/protocol';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { Rooms } from '../src/rooms.ts';
import { type FakePeer, fakePeer } from './helpers/peers.ts';

const ROOM = 'g:c';
const VIDEO: VideoConfig = { codec: 'avc1.4d0028', width: 1920, height: 1080, fps: 30, bitrate: 4_500_000 };
const MiB = 1024 * 1024;

/** Pacote de mídia; o payload carrega o seq para facilitar a leitura dos testes. */
function pkt(
  seq: number,
  { key = false, kind = Kind.Video as Kind, slot = 0, epoch = 1 }: { key?: boolean; kind?: Kind; slot?: number; epoch?: number } = {},
): Uint8Array {
  return encodePacket({ kind, key, slot, epoch, seq, ptsUs: seq * 33_333, captureMs: 0 }, new Uint8Array([seq & 0xff]));
}

beforeEach(() => {
  vi.useFakeTimers();
  vi.setSystemTime(1_790_000_000_000);
});
afterEach(() => vi.useRealTimers());

/** Sala com um transmissor (Tx) e os espectadores pedidos, todos já dentro. */
function setup(...viewerNames: string[]) {
  const rooms = new Rooms();
  const tx = fakePeer('tx', 'Tx', 'broadcaster');
  const viewers = viewerNames.map((n, i) => fakePeer(`v${i}`, n));
  for (const v of viewers) rooms.join(ROOM, v);
  rooms.join(ROOM, tx);
  return { rooms, tx, viewers };
}

const keyRequests = (p: FakePeer) => p.of('key-request').length;

describe('transmissor na sala', () => {
  it('pedido de compatibilidade exige espectador assistindo e epoch atual; só encaminha uma vez', () => {
    const { rooms, tx, viewers } = setup('Ana');
    const viewer = viewers[0]!;
    rooms.onControl(tx, { t: 'config', epoch: 3, video: VIDEO });
    const request = { t: 'video-fallback', slot: 0, epoch: 3 } as const;
    rooms.onControl(viewer, request);
    expect(tx.of('video-fallback')).toHaveLength(0);
    rooms.onControl(viewer, { t: 'watch', slot: 0 });
    rooms.onControl(viewer, { ...request, epoch: 2 });
    rooms.onControl(viewer, { ...request, slot: 1 });
    expect(tx.of('video-fallback')).toHaveLength(0);
    rooms.onControl(viewer, request); rooms.onControl(viewer, request);
    expect(tx.of('video-fallback')).toEqual([request]);
    rooms.onControl(tx, { t: 'config', epoch: 4, video: { ...VIDEO, codec: 'vp8' } });
    rooms.onControl(viewer, { ...request, epoch: 4 });
    expect(tx.of('video-fallback')).toHaveLength(1);
  });
  it('entra no slot 0 e aparece no retrato da sala para todos', () => {
    const { viewers, tx } = setup('Ana');
    const expected = [{ slot: 0, user: tx.user, config: null, since: 1_790_000_000_000 }];
    expect(viewers[0]!.lastRoom()?.broadcasters).toEqual(expected);
    expect(tx.lastRoom()?.broadcasters).toEqual(expected);
  });

  it('outra pessoa pode transmitir no próximo slot', () => {
    const { rooms, viewers } = setup('Ana');
    const intruder = fakePeer('outro', 'Outro', 'broadcaster');
    rooms.join(ROOM, intruder);
    expect(intruder.closed).toEqual([]);
    expect(viewers[0]!.lastRoom()?.broadcasters.map((b) => b.user.id)).toEqual(['tx', 'outro']);
  });

  it('config do transmissor vai para todos e entra no retrato de quem chega depois', () => {
    const { rooms, tx, viewers } = setup('Ana');
    rooms.onControl(tx, { t: 'config', epoch: 3, video: VIDEO });
    expect(viewers[0]!.of('config')).toEqual([{ t: 'config', slot: 0, epoch: 3, video: VIDEO }]);
    const late = fakePeer('late', 'Late');
    rooms.join(ROOM, late);
    expect(late.lastRoom()?.broadcasters[0]?.config).toEqual({ epoch: 3, video: VIDEO });
  });

  it('config vindo de espectador é violação de protocolo (1008) e não é repassado', () => {
    const { rooms, viewers } = setup('Ana', 'Bia');
    rooms.onControl(viewers[0]!, { t: 'config', epoch: 3, video: VIDEO });
    expect(viewers[0]!.closed).toEqual([{ code: 1008, reason: 'not broadcaster' }]);
    expect(viewers[1]!.of('config')).toEqual([]);
  });

  it('stop encerra a transmissão: ended "stopped", retrato sem transmissor e conexão fechada', () => {
    const { rooms, tx, viewers } = setup('Ana');
    rooms.onControl(tx, { t: 'stop' });
    expect(viewers[0]!.of('ended')).toEqual([{ t: 'ended', slot: 0, reason: 'stopped' }]);
    expect(viewers[0]!.lastRoom()?.broadcasters).toEqual([]);
    expect(tx.closed).toEqual([{ code: 1000, reason: 'stopped' }]);
  });

  it('se o transmissor cair, espera 10 s antes de avisar "disconnected"', () => {
    const { rooms, tx, viewers } = setup('Ana');
    rooms.leave(tx);
    vi.advanceTimersByTime(9_999);
    expect(viewers[0]!.of('ended')).toEqual([]);
    vi.advanceTimersByTime(1);
    expect(viewers[0]!.of('ended')).toEqual([{ t: 'ended', slot: 0, reason: 'disconnected' }]);
    expect(viewers[0]!.lastRoom()?.broadcasters).toEqual([]);
  });

  it('se o mesmo transmissor voltar dentro dos 10 s, a transmissão continua e quem assistia pede keyframe', () => {
    const { rooms, tx, viewers } = setup('Ana');
    rooms.onControl(viewers[0]!, { t: 'watch', slot: 0 });
    rooms.onMedia(tx, pkt(1, { key: true }));
    rooms.leave(tx);
    vi.advanceTimersByTime(5_000);
    const back = fakePeer('tx', 'Tx', 'broadcaster');
    rooms.join(ROOM, back);
    vi.advanceTimersByTime(10_000);
    expect(viewers[0]!.of('ended')).toEqual([]);
    expect(keyRequests(back)).toBe(1);
    // Depois de voltar, delta não passa até chegar um keyframe novo.
    rooms.onMedia(back, pkt(2));
    rooms.onMedia(back, pkt(3, { key: true }));
    expect(viewers[0]!.seqs()).toEqual([1, 3]);
  });

  it('o mesmo usuário transmitindo de novo substitui a conexão antiga sem encerrar a transmissão', () => {
    const { rooms, tx, viewers } = setup('Ana');
    const again = fakePeer('tx', 'Tx', 'broadcaster');
    rooms.join(ROOM, again);
    expect(tx.closed).toEqual([{ code: 4010, reason: 'replaced' }]);
    rooms.leave(tx); // o close da conexão antiga chega depois
    vi.advanceTimersByTime(20_000);
    expect(viewers[0]!.of('ended')).toEqual([]);
    expect(viewers[0]!.lastRoom()?.broadcasters.map((b) => b.user.id)).toEqual(['tx']);
  });
});

describe('kickBroadcaster', () => {
  it('não derruba quem passou a transmitir depois da conferência começar', () => {
    const { rooms, tx, viewers } = setup('Ana');
    rooms.onControl(tx, { t: 'stop' });
    const next = fakePeer('outro', 'Outro', 'broadcaster');
    rooms.join(ROOM, next);
    rooms.kickBroadcaster(ROOM, 'tx', 'left-voice', 'saiu');
    expect(next.closed).toEqual([]);
    expect(viewers[0]!.lastRoom()?.broadcasters.map((b) => b.user.id)).toEqual(['outro']);
  });
});

describe('assistir e quadros-chave', () => {
  it('watch pede keyframe; deltas antes dele são descartados; depois do keyframe tudo passa', () => {
    const { rooms, tx, viewers } = setup('Ana');
    rooms.onControl(viewers[0]!, { t: 'watch', slot: 0 });
    expect(keyRequests(tx)).toBe(1);
    rooms.onMedia(tx, pkt(1));
    rooms.onMedia(tx, pkt(2, { key: true }));
    rooms.onMedia(tx, pkt(3));
    expect(viewers[0]!.seqs()).toEqual([2, 3]);
  });

  it('quem não deu watch não recebe mídia', () => {
    const { rooms, tx, viewers } = setup('Ana', 'Bia');
    rooms.onControl(viewers[0]!, { t: 'watch', slot: 0 });
    rooms.onMedia(tx, pkt(1, { key: true }));
    expect(viewers[0]!.seqs()).toEqual([1]);
    expect(viewers[1]!.binary).toEqual([]);
  });

  it('o servidor carimba o slot do transmissor no pacote', () => {
    const { rooms, tx, viewers } = setup('Ana');
    rooms.onControl(viewers[0]!, { t: 'watch', slot: 0 });
    rooms.onMedia(tx, pkt(1, { key: true, slot: 3 }));
    expect(decodeHeader(viewers[0]!.binary[0]!).slot).toBe(0);
  });

  it('pedidos de keyframe viram no máximo 1 por segundo', () => {
    const { rooms, tx, viewers } = setup('Ana', 'Bia', 'Caio');
    rooms.onControl(viewers[0]!, { t: 'watch', slot: 0 });
    vi.advanceTimersByTime(100);
    rooms.onControl(viewers[1]!, { t: 'watch', slot: 0 });
    vi.advanceTimersByTime(100);
    rooms.onControl(viewers[2]!, { t: 'need-key', slot: 0 }); // nem está assistindo: ignorado
    rooms.onControl(viewers[2]!, { t: 'watch', slot: 0 });
    expect(keyRequests(tx)).toBe(1);
    vi.advanceTimersByTime(799);
    expect(keyRequests(tx)).toBe(1);
    vi.advanceTimersByTime(1);
    expect(keyRequests(tx)).toBe(2);
    vi.advanceTimersByTime(5_000);
    expect(keyRequests(tx)).toBe(2);
  });

  it('need-key volta a esperar keyframe e pede um', () => {
    const { rooms, tx, viewers } = setup('Ana');
    rooms.onControl(viewers[0]!, { t: 'watch', slot: 0 });
    rooms.onMedia(tx, pkt(1, { key: true }));
    vi.advanceTimersByTime(2_000);
    rooms.onControl(viewers[0]!, { t: 'need-key', slot: 0 });
    expect(keyRequests(tx)).toBe(2);
    rooms.onMedia(tx, pkt(2));
    rooms.onMedia(tx, pkt(3, { key: true }));
    expect(viewers[0]!.seqs()).toEqual([1, 3]);
  });

  it('unwatch para de receber', () => {
    const { rooms, tx, viewers } = setup('Ana');
    rooms.onControl(viewers[0]!, { t: 'watch', slot: 0 });
    rooms.onMedia(tx, pkt(1, { key: true }));
    rooms.onControl(viewers[0]!, { t: 'unwatch', slot: 0 });
    rooms.onMedia(tx, pkt(2, { key: true }));
    expect(viewers[0]!.seqs()).toEqual([1]);
  });

  it('config nova (outro epoch) faz quem assiste esperar o próximo keyframe', () => {
    const { rooms, tx, viewers } = setup('Ana');
    rooms.onControl(viewers[0]!, { t: 'watch', slot: 0 });
    rooms.onMedia(tx, pkt(1, { key: true }));
    rooms.onControl(tx, { t: 'config', epoch: 2, video: VIDEO });
    rooms.onMedia(tx, pkt(2, { epoch: 2 }));
    rooms.onMedia(tx, pkt(3, { key: true, epoch: 2 }));
    expect(viewers[0]!.seqs()).toEqual([1, 3]);
  });

  it('watch sem ninguém transmitindo é ignorado', () => {
    const rooms = new Rooms();
    const ana = fakePeer('a', 'Ana');
    rooms.join(ROOM, ana);
    rooms.onControl(ana, { t: 'watch', slot: 0 });
    expect(ana.closed).toEqual([]);
  });
});

describe('espectador lento (backpressure)', () => {
  it('com a fila acima de 2 MiB: descarta, avisa "slow" uma vez e só pede keyframe quando a fila esvaziar', () => {
    const { rooms, tx, viewers } = setup('Ana');
    const ana = viewers[0]!;
    rooms.onControl(ana, { t: 'watch', slot: 0 });
    rooms.onMedia(tx, pkt(1, { key: true }));
    vi.advanceTimersByTime(2_000);

    ana.setBuffered(2 * MiB + 1);
    rooms.onMedia(tx, pkt(2)); // descartado: vira waitKey
    rooms.onMedia(tx, pkt(3, { key: true })); // keyframe com a fila ainda cheia: pulado também
    expect(ana.of('slow')).toEqual([{ t: 'slow', slot: 0 }]);
    // Pedir keyframe agora seria desperdício (ele seria pulado) e, repetido, um keyframe por segundo para todos.
    expect(keyRequests(tx)).toBe(1);

    ana.setBuffered(0);
    rooms.onMedia(tx, pkt(4)); // fila esvaziou: agora sim pede, mas este delta não decodifica
    expect(keyRequests(tx)).toBe(2);
    rooms.onMedia(tx, pkt(5, { key: true }));
    rooms.onMedia(tx, pkt(6));
    expect(ana.seqs()).toEqual([1, 5, 6]);
  });

  it('exatamente 2 MiB na fila ainda recebe', () => {
    const { rooms, tx, viewers } = setup('Ana');
    rooms.onControl(viewers[0]!, { t: 'watch', slot: 0 });
    rooms.onMedia(tx, pkt(1, { key: true }));
    viewers[0]!.setBuffered(2 * MiB);
    rooms.onMedia(tx, pkt(2));
    expect(viewers[0]!.seqs()).toEqual([1, 2]);
  });

  it('um espectador lento não atrasa os outros', () => {
    const { rooms, tx, viewers } = setup('Lento', 'Rapido');
    for (const v of viewers) rooms.onControl(v, { t: 'watch', slot: 0 });
    rooms.onMedia(tx, pkt(1, { key: true }));
    viewers[0]!.setBuffered(3 * MiB);
    for (let s = 2; s <= 5; s++) rooms.onMedia(tx, pkt(s));
    expect(viewers[1]!.seqs()).toEqual([1, 2, 3, 4, 5]);
    expect(viewers[0]!.seqs()).toEqual([1]);
  });
});

describe('áudio, stats e pacotes inválidos', () => {
  it('preserva config de áudio no relay e para quem entra depois; pode voltar a só vídeo', () => {
    const { rooms, tx, viewers } = setup('Ana');
    const audio = { codec: 'opus' as const, sampleRate: 48_000 as const, numberOfChannels: 2, bitrate: 96_000 };
    rooms.onControl(tx, { t: 'config', epoch: 2, video: VIDEO, audio });
    expect(viewers[0]!.of('config').at(-1)).toMatchObject({ audio });
    expect(rooms.snapshot(ROOM)?.broadcasters[0]?.config).toMatchObject({ audio });
    rooms.onControl(tx, { t: 'config', epoch: 3, video: VIDEO });
    expect(rooms.snapshot(ROOM)?.broadcasters[0]?.config).not.toHaveProperty('audio');
  });

  it('recusa áudio sem config ou de epoch antigo, mesmo quando o vídeo já está live', () => {
    const { rooms, tx, viewers } = setup('Ana');
    rooms.onControl(viewers[0]!, { t: 'watch', slot: 0 });
    rooms.onMedia(tx, pkt(1, { key: true }));
    rooms.onMedia(tx, pkt(2, { kind: Kind.Audio }));
    expect(viewers[0]!.seqs()).toEqual([1]);
    rooms.onControl(tx, { t: 'config', epoch: 2, video: VIDEO, audio: { codec: 'opus', sampleRate: 48_000, numberOfChannels: 2, bitrate: 96_000 } });
    rooms.onMedia(tx, pkt(3, { key: true, epoch: 2 }));
    rooms.onMedia(tx, pkt(4, { kind: Kind.Audio, epoch: 1 }));
    rooms.onMedia(tx, pkt(5, { kind: Kind.Audio, epoch: 2 }));
    viewers[0]!.setBuffered(3 * MiB);
    rooms.onMedia(tx, pkt(6, { kind: Kind.Audio, epoch: 2 }));
    expect(viewers[0]!.seqs()).toEqual([1, 3, 5]);
  });

  it('áudio só vai para quem já está recebendo vídeo', () => {
    const { rooms, tx, viewers } = setup('Ana');
    rooms.onControl(tx, { t: 'config', epoch: 1, video: VIDEO, audio: { codec: 'opus', sampleRate: 48_000, numberOfChannels: 2, bitrate: 96_000 } });
    rooms.onControl(viewers[0]!, { t: 'watch', slot: 0 });
    rooms.onMedia(tx, pkt(1, { kind: Kind.Audio }));
    rooms.onMedia(tx, pkt(2, { key: true }));
    rooms.onMedia(tx, pkt(3, { kind: Kind.Audio }));
    expect(viewers[0]!.seqs()).toEqual([2, 3]);
  });

  it('stats de um espectador chegam ao transmissor com o id de quem mandou', () => {
    const { rooms, tx, viewers } = setup('Ana');
    rooms.onControl(viewers[0]!, { t: 'watch', slot: 0 });
    rooms.onControl(viewers[0]!, { t: 'stats', fps: 29.5, latencyMs: 140, dropped: 2 });
    expect(tx.of('stats')).toEqual([{ t: 'stats', from: 'v0', fps: 29.5, latencyMs: 140, dropped: 2 }]);
  });

  it('mídia enviada por espectador fecha a conexão dele com 1008 e não é repassada', () => {
    const { rooms, viewers } = setup('Ana', 'Bia');
    rooms.onControl(viewers[1]!, { t: 'watch', slot: 0 });
    rooms.onMedia(viewers[0]!, pkt(1, { key: true }));
    expect(viewers[0]!.closed).toEqual([{ code: 1008, reason: 'not broadcaster' }]);
    expect(viewers[1]!.binary).toEqual([]);
  });

  it('pacote malformado do transmissor é ignorado sem derrubar ninguém', () => {
    const { rooms, tx, viewers } = setup('Ana');
    rooms.onControl(viewers[0]!, { t: 'watch', slot: 0 });
    rooms.onMedia(tx, new Uint8Array(10));
    rooms.onMedia(tx, pkt(1, { key: true }));
    expect(tx.closed).toEqual([]);
    expect(viewers[0]!.seqs()).toEqual([1]);
  });

  it('a mídia de uma sala não vaza para outra', () => {
    const { rooms, tx } = setup('Ana');
    const other = fakePeer('o', 'Outra sala');
    rooms.join('g:outra', other);
    rooms.onControl(other, { t: 'watch', slot: 0 });
    rooms.onMedia(tx, pkt(1, { key: true }));
    expect(other.binary).toEqual([]);
  });
});
