// Quadros do palco: um por transmissão aberta, com o arranjo da grade com foco (docs/varias-telas-design.md).
// Sem DOM: o StreamTile implementa Tile. Um quadro com defeito nunca derruba os outros nem quem chamou.
import type { BroadcasterInfo, MediaConfig } from '@telao/protocol';

export type TileRole = 'single' | 'grid' | 'focus' | 'strip';
export type BoardLayout = 'empty' | 'single' | 'grid' | 'focus';

/** Volume e intenção de ouvir, por pessoa, enquanto a Activity estiver aberta. */
export interface SoundPreference { volume: number; enabled: boolean }

export interface Tile {
  configure(config: MediaConfig): void;
  packet(data: ArrayBuffer): void;
  slow(): void;
  tick(): void;
  place(role: TileRole, index: number): void;
  close(): void;
}

export interface TileBoardOptions {
  create(broadcast: BroadcasterInfo, preference: SoundPreference): Tile;
  layout(layout: BoardLayout, count: number): void;
  failed(broadcast: BroadcasterInfo, error: unknown): void;
}

interface Entry { broadcast: BroadcasterInfo; tile: Tile; broken: boolean }

export class TileBoard {
  private readonly tiles = new Map<number, Entry>();
  private readonly preferences = new Map<string, SoundPreference>();
  constructor(private readonly options: TileBoardOptions) {}

  add(broadcast: BroadcasterInfo): void {
    this.remove(broadcast.slot);
    let preference = this.preferences.get(broadcast.user.id);
    if (!preference) {
      preference = { volume: 1, enabled: false };
      this.preferences.set(broadcast.user.id, preference);
    }
    try {
      this.tiles.set(broadcast.slot, { broadcast, tile: this.options.create(broadcast, preference), broken: false });
    } catch (error) {
      this.options.failed(broadcast, error);
    }
  }

  remove(slot: number): void {
    const entry = this.tiles.get(slot);
    if (!entry) return;
    this.tiles.delete(slot);
    // Mesmo em quarentena, o quadro precisa soltar decoder e áudio.
    try {
      entry.tile.close();
    } catch (error) {
      if (!entry.broken) this.options.failed(entry.broadcast, error);
    }
  }

  arrange(open: BroadcasterInfo[], focused: number | null): void {
    const shown = open.flatMap((b) => this.tiles.get(b.slot) ?? []);
    const lead = shown.length > 1 ? shown.find((entry) => entry.broadcast.slot === focused) : undefined;
    const role: TileRole = shown.length === 1 ? 'single' : lead ? 'strip' : 'grid';
    if (lead) this.guard(lead, (tile) => tile.place('focus', 0));
    shown.filter((entry) => entry !== lead).forEach((entry, i) => this.guard(entry, (tile) => tile.place(role, lead ? i + 1 : i)));
    const layout: BoardLayout = shown.length === 0 ? 'empty' : shown.length === 1 ? 'single' : lead ? 'focus' : 'grid';
    this.options.layout(layout, shown.length);
  }

  configure(slot: number, config: MediaConfig): void { this.with(slot, (tile) => tile.configure(config)); }
  packet(slot: number, data: ArrayBuffer): void { this.with(slot, (tile) => tile.packet(data)); }
  slow(slot: number): void { this.with(slot, (tile) => tile.slow()); }
  tick(): void { for (const entry of this.tiles.values()) this.guard(entry, (tile) => tile.tick()); }

  private with(slot: number, action: (tile: Tile) => void): void {
    const entry = this.tiles.get(slot);
    if (entry) this.guard(entry, action);
  }

  /** Primeira exceção de um quadro: relata e põe o quadro em quarentena, sem novas chamadas até fechar. */
  private guard(entry: Entry, action: (tile: Tile) => void): void {
    if (entry.broken) return;
    try {
      action(entry.tile);
    } catch (error) {
      entry.broken = true;
      this.options.failed(entry.broadcast, error);
    }
  }
}
