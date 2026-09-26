import { decodeHeader, type BroadcasterInfo, type ClientMessage, type MediaConfig, type ServerMessage } from '@telao/protocol';

interface Callbacks {
  send(message: ClientMessage): void;
  added(broadcast: BroadcasterInfo): void;
  removed(slot: number): void;
  changed(broadcasts: BroadcasterInfo[]): void;
  configure(slot: number, config: MediaConfig): void;
  packet(slot: number, data: ArrayBuffer): void;
}

/** Seleção e ordem locais. Cada fonte tem inscrição e ciclo de reprodução independentes. */
export class WatchSelection {
  private broadcasts: BroadcasterInfo[] = [];
  private desired: string[] = [];
  private manual = false;
  private connected = false;
  private active = new Map<number, BroadcasterInfo>();
  private configs = new Map<number, string>();
  constructor(private readonly me: string, private readonly callbacks: Callbacks) {}

  get current(): BroadcasterInfo[] {
    return this.desired.flatMap((id) => [...this.active.values()].filter((b) => b.user.id === id));
  }

  room(broadcasts: BroadcasterInfo[]): void {
    this.connected = true;
    this.broadcasts = broadcasts.filter((b) => b.user.id !== this.me);
    this.desired = this.desired.filter((id) => this.broadcasts.some((b) => b.user.id === id));
    if (!this.manual && this.desired.length === 0 && this.broadcasts[0]) this.desired = [this.broadcasts[0].user.id];
    this.sync();
  }

  toggle(slot: number): void {
    if (!this.connected) return;
    const next = this.broadcasts.find((b) => b.slot === slot);
    if (!next) return;
    this.manual = true;
    this.desired = this.desired.includes(next.user.id)
      ? this.desired.filter((id) => id !== next.user.id) : [...this.desired, next.user.id];
    this.sync();
  }

  promote(slot: number): void {
    const selected = this.active.get(slot);
    if (!selected) return;
    this.desired = [selected.user.id, ...this.desired.filter((id) => id !== selected.user.id)];
    this.callbacks.changed(this.current);
  }

  config(message: Extract<ServerMessage, { t: 'config' }>): void {
    const { epoch, video, audio } = message;
    const config: MediaConfig = { epoch, video, ...(audio ? { audio } : {}) };
    this.broadcasts = this.broadcasts.map((b) => b.slot === message.slot ? { ...b, config } : b);
    const active = this.active.get(message.slot);
    if (active) {
      this.active.set(message.slot, { ...active, config });
      this.applyConfig(message.slot, config);
    }
  }

  ended(slot: number): void {
    const ended = this.broadcasts.find((b) => b.slot === slot);
    this.broadcasts = this.broadcasts.filter((b) => b.slot !== slot);
    if (ended) this.desired = this.desired.filter((id) => id !== ended.user.id);
    this.sync();
  }

  reconnect(): void {
    this.connected = false;
    for (const slot of this.active.keys()) this.callbacks.removed(slot);
    this.active.clear();
    this.configs.clear();
    // A escolha por pessoa sobrevive a mudanças de slot após reiniciar o servidor.
    this.callbacks.changed([]);
  }

  media(data: ArrayBuffer): void {
    let slot: number;
    try { slot = decodeHeader(new Uint8Array(data)).slot; } catch { return; }
    if (this.connected && this.active.has(slot)) this.callbacks.packet(slot, data);
  }

  private applyConfig(slot: number, config: MediaConfig): void {
    const signature = JSON.stringify(config);
    if (signature === this.configs.get(slot)) return;
    this.configs.set(slot, signature);
    this.callbacks.configure(slot, config);
  }

  private sync(): void {
    if (!this.connected) return;
    const wanted = this.desired.flatMap((id) => this.broadcasts.filter((b) => b.user.id === id));
    for (const [slot, previous] of this.active) {
      if (wanted.some((b) => b.slot === slot && b.user.id === previous.user.id && b.since === previous.since)) continue;
      this.callbacks.send({ t: 'unwatch', slot });
      this.callbacks.removed(slot);
      this.active.delete(slot);
      this.configs.delete(slot);
    }
    for (const next of wanted) {
      if (!this.active.has(next.slot)) {
        this.active.set(next.slot, next);
        this.callbacks.added(next);
        // Inscreve antes de configurar: o decoder pode pedir fallback imediatamente.
        this.callbacks.send({ t: 'watch', slot: next.slot, additive: true });
      } else this.active.set(next.slot, next);
      if (next.config) this.applyConfig(next.slot, next.config);
    }
    this.callbacks.changed(this.current);
  }
}
