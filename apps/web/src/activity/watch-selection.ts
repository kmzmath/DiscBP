import { decodeHeader, type BroadcasterInfo, type ClientMessage, type MediaConfig, type ServerMessage } from '@telao/protocol';

interface Callbacks {
  send(message: ClientMessage): void;
  added(broadcast: BroadcasterInfo): void;
  removed(slot: number): void;
  changed(open: BroadcasterInfo[], focused: number | null): void;
  configure(slot: number, config: MediaConfig): void;
  packet(slot: number, data: ArrayBuffer): void;
}

/** Seleção, ordem e foco locais, guardados por pessoa. Cada fonte tem inscrição e ciclo de reprodução independentes. */
export class WatchSelection {
  private broadcasts: BroadcasterInfo[] = [];
  /** Pessoas escolhidas, na ordem de abertura. Retratos incompletos não tiram ninguém daqui; só `toggle`,
   * `ended` e a abertura automática (quando nada escolhido está no ar) mudam a lista. */
  private desired: string[] = [];
  private focusedUser: string | null = null;
  private manual = false;
  private connected = false;
  private active = new Map<number, BroadcasterInfo>();
  private configs = new Map<number, string>();
  constructor(private readonly me: string, private readonly callbacks: Callbacks) {}

  /** Transmissões abertas, na ordem de abertura. */
  get current(): BroadcasterInfo[] {
    return this.desired.flatMap((id) => [...this.active.values()].filter((b) => b.user.id === id));
  }

  /** Slot em foco; só existe com duas ou mais transmissões abertas. */
  get focused(): number | null {
    const open = this.current;
    if (open.length < 2) return null;
    return open.find((b) => b.user.id === this.focusedUser)?.slot ?? null;
  }

  room(broadcasts: BroadcasterInfo[]): void {
    this.connected = true;
    this.broadcasts = broadcasts.filter((b) => b.user.id !== this.me);
    // Quem sumiu do retrato sem `ended` (queda, servidor reiniciado) continua escolhido e volta a abrir.
    this.autoOpen();
    this.sync();
  }

  toggle(slot: number): void {
    if (!this.connected) return;
    const next = this.broadcasts.find((b) => b.slot === slot);
    if (!next) return;
    this.manual = true;
    if (this.desired.includes(next.user.id)) this.forget(next.user.id);
    else this.desired = [...this.desired, next.user.id];
    this.sync();
  }

  focus(slot: number): void {
    const selected = this.active.get(slot);
    if (!selected) return;
    this.focusedUser = this.focusedUser === selected.user.id ? null : selected.user.id;
    this.notify();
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
    if (ended && this.desired.includes(ended.user.id)) {
      this.forget(ended.user.id);
      // A última aberta terminou sem a pessoa fechar: abre a primeira disponível, como na v0.3.
      if (this.wanted().length === 0) this.manual = false;
      this.autoOpen();
    }
    this.sync();
  }

  reconnect(): void {
    this.connected = false;
    for (const slot of this.active.keys()) this.callbacks.removed(slot);
    this.active.clear();
    this.configs.clear();
    // Escolhas e foco são por pessoa e sobrevivem a mudanças de slot após reiniciar o servidor.
    this.callbacks.changed([], null);
  }

  media(data: ArrayBuffer): void {
    let slot: number;
    try { slot = decodeHeader(new Uint8Array(data)).slot; } catch { return; }
    if (this.connected && this.active.has(slot)) this.callbacks.packet(slot, data);
  }

  /** Escolhidas que estão transmitindo agora, na ordem de abertura. */
  private wanted(): BroadcasterInfo[] {
    return this.desired.flatMap((id) => this.broadcasts.filter((b) => b.user.id === id));
  }

  /** Sem escolha manual e sem escolhida no ar, abre a primeira transmissão de outra pessoa. */
  private autoOpen(): void {
    const first = this.broadcasts[0];
    if (this.manual || this.wanted().length > 0 || !first) return;
    this.desired = [first.user.id];
    // O foco só vale para quem continua na seleção.
    if (this.focusedUser !== first.user.id) this.focusedUser = null;
  }

  private forget(id: string): void {
    this.desired = this.desired.filter((other) => other !== id);
    if (this.focusedUser === id) this.focusedUser = null;
  }

  private notify(): void {
    this.callbacks.changed(this.current, this.focused);
  }

  private applyConfig(slot: number, config: MediaConfig): void {
    const signature = JSON.stringify(config);
    if (signature === this.configs.get(slot)) return;
    this.configs.set(slot, signature);
    this.callbacks.configure(slot, config);
  }

  private sync(): void {
    if (!this.connected) return;
    const wanted = this.wanted();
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
    this.notify();
  }
}
