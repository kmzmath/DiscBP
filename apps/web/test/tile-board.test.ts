import { expect, it, vi } from 'vitest';
import type { BroadcasterInfo, MediaConfig } from '@telao/protocol';
import { TileBoard, type SoundPreference, type Tile, type TileRole } from '../src/activity/tile-board.ts';

const live = (slot: number, id = String(slot)): BroadcasterInfo => ({ slot, user: { id, name: id, avatar: null }, since: 1, config: null });
const config: MediaConfig = { epoch: 1, video: { codec: 'vp8', width: 1280, height: 720, fps: 30, bitrate: 2_000_000 } };

class FakeTile implements Tile {
  readonly configure = vi.fn();
  readonly packet = vi.fn();
  readonly slow = vi.fn();
  readonly tick = vi.fn();
  readonly close = vi.fn();
  readonly places: Array<[TileRole, number]> = [];
  constructor(readonly broadcast: BroadcasterInfo, readonly preference: SoundPreference) {}
  place(role: TileRole, index: number): void { this.places.push([role, index]); }
  get placed(): [TileRole, number] | undefined { return this.places.at(-1); }
}

function setup() {
  const tiles: FakeTile[] = [];
  const layout = vi.fn();
  const failed = vi.fn();
  const board = new TileBoard({
    create: (broadcast, preference) => {
      const tile = new FakeTile(broadcast, preference);
      tiles.push(tile);
      return tile;
    },
    layout,
    failed,
  });
  const tileOf = (slot: number) => tiles.filter((tile) => tile.broadcast.slot === slot).at(-1)!;
  return { board, tiles, layout, failed, tileOf };
}

it('cria um quadro por transmissão aberta e fecha só o que saiu', () => {
  const t = setup();
  t.board.add(live(0)); t.board.add(live(2));
  expect(t.tiles.map((tile) => tile.broadcast.slot)).toEqual([0, 2]);
  t.board.remove(0); t.board.remove(0);
  expect(t.tileOf(0).close).toHaveBeenCalledOnce();
  expect(t.tileOf(2).close).not.toHaveBeenCalled();
});

it('config, pacotes e aviso de atraso chegam só ao quadro do slot', () => {
  const t = setup();
  t.board.add(live(0)); t.board.add(live(1));
  const data = new ArrayBuffer(4);
  t.board.configure(1, config); t.board.packet(1, data); t.board.slow(1); t.board.packet(3, data);
  expect(t.tileOf(1).configure).toHaveBeenCalledWith(config);
  expect(t.tileOf(1).packet).toHaveBeenCalledWith(data);
  expect(t.tileOf(1).slow).toHaveBeenCalledOnce();
  expect(t.tileOf(0).configure).not.toHaveBeenCalled();
  expect(t.tileOf(0).packet).not.toHaveBeenCalled();
  expect(t.tileOf(0).slow).not.toHaveBeenCalled();
});

it('preferência de som é da pessoa e sobrevive à recriação do quadro', () => {
  const t = setup();
  t.board.add(live(0, 'ana'));
  const first = t.tileOf(0).preference;
  expect(first).toEqual({ volume: 1, enabled: false });
  first.volume = 0.3; first.enabled = true;
  t.board.remove(0); t.board.add(live(2, 'ana')); t.board.add(live(1, 'bia'));
  expect(t.tileOf(2).preference).toBe(first);
  expect(t.tileOf(1).preference).toEqual({ volume: 1, enabled: false });
});

it('arranjos: vazio, único, grade na ordem de abertura e foco com faixa', () => {
  const t = setup();
  t.board.arrange([], null);
  expect(t.layout).toHaveBeenLastCalledWith('empty', 0);
  const a = live(2, 'a'), b = live(0, 'b'), c = live(1, 'c');
  t.board.add(a);
  t.board.arrange([a], 2);
  expect(t.layout).toHaveBeenLastCalledWith('single', 1);
  expect(t.tileOf(2).placed).toEqual(['single', 0]);
  t.board.add(b); t.board.add(c);
  t.board.arrange([a, b, c], null);
  expect(t.layout).toHaveBeenLastCalledWith('grid', 3);
  expect([2, 0, 1].map((slot) => t.tileOf(slot).placed)).toEqual([['grid', 0], ['grid', 1], ['grid', 2]]);
  t.board.arrange([a, b, c], 1);
  expect(t.layout).toHaveBeenLastCalledWith('focus', 3);
  expect([1, 2, 0].map((slot) => t.tileOf(slot).placed)).toEqual([['focus', 0], ['strip', 1], ['strip', 2]]);
  t.board.arrange([a, b, c], 3);
  expect(t.layout).toHaveBeenLastCalledWith('grid', 3);
});

it('exceção num quadro é relatada uma vez e não afeta os outros nem quem chamou', () => {
  const t = setup();
  t.board.add(live(0)); t.board.add(live(1));
  t.tileOf(0).packet.mockImplementation(() => { throw new Error('quebrou'); });
  const data = new ArrayBuffer(4);
  expect(() => { t.board.packet(0, data); t.board.packet(0, data); t.board.tick(); }).not.toThrow();
  expect(t.failed).toHaveBeenCalledOnce();
  expect(t.failed).toHaveBeenCalledWith(t.tileOf(0).broadcast, expect.any(Error));
  expect(t.tileOf(0).tick).not.toHaveBeenCalled();
  t.board.packet(1, data); t.board.tick();
  expect(t.tileOf(1).packet).toHaveBeenCalledWith(data);
  expect(t.tileOf(1).tick).toHaveBeenCalledTimes(2);
  t.board.remove(0);
  expect(t.tileOf(0).close).toHaveBeenCalledOnce();
});

it('falha ao criar deixa o slot sem quadro e fora do arranjo', () => {
  const layout = vi.fn(), failed = vi.fn();
  const board = new TileBoard({ create: () => { throw new Error('sem canvas'); }, layout, failed });
  const a = live(0);
  expect(() => board.add(a)).not.toThrow();
  expect(failed).toHaveBeenCalledWith(a, expect.any(Error));
  expect(() => board.packet(0, new ArrayBuffer(1))).not.toThrow();
  board.arrange([a], null);
  expect(layout).toHaveBeenLastCalledWith('empty', 0);
});
