// Estado das salas, sem I/O. Plano, seção 4.3.
// Presença (T9), transmissor, assistir, gating de keyframe e backpressure (T10).
import {
  BROADCASTER_RECONNECT_GRACE_MS,
  type BroadcasterInfo,
  type ClientMessage,
  CloseCode,
  decodeHeader,
  type EndReason,
  KEY_MIN_INTERVAL_MS,
  MAX_SLOTS,
  Kind,
  ProtocolError,
  type PublicUser,
  type Role,
  type ServerMessage,
  setSlot,
  type MediaConfig,
  VIEWER_HIGH_WATER,
} from '@telao/protocol';

export interface Peer {
  readonly connId: string;
  readonly user: PublicUser;
  readonly role: Role;
  send(msg: ServerMessage): void;
  sendBinary(data: Uint8Array): void;
  /** Bytes esperando na fila de saída do socket (backpressure). */
  readonly bufferedAmount: number;
  close(code: number, reason: string): void;
}

interface Broadcast {
  slot: number;
  user: PublicUser;
  /** null enquanto espera o transmissor reconectar. */
  peer: Peer | null;
  since: number;
  config: MediaConfig | null;
  lastKeyRequestAt: number;
  fallbackRequested: boolean;
  keyTimer: ReturnType<typeof setTimeout> | null;
  graceTimer: ReturnType<typeof setTimeout> | null;
}

interface Watch {
  slot: number;
  /** waitKey: descarta tudo até um keyframe. live: recebe tudo. */
  mode: 'waitKey' | 'live';
  /** Precisa de keyframe, mas a fila está cheia: pede quando esvaziar. */
  pendingKeyRequest: boolean;
}

interface Room {
  /** Por ordem de chegada. */
  peers: Peer[];
  broadcasts: Map<number, Broadcast>;
  watchers: Map<Peer, Map<number, Watch>>;
}

export class Rooms {
  private readonly rooms = new Map<string, Room>();
  private readonly roomOfPeer = new Map<Peer, string>();

  join(roomId: string, peer: Peer): void {
    const room: Room = this.rooms.get(roomId) ?? { peers: [], broadcasts: new Map(), watchers: new Map() };
    this.rooms.set(roomId, room);

    const existing = [...room.broadcasts.values()].find((b) => b.user.id === peer.user.id);
    if (peer.role === 'broadcaster' && !existing && room.broadcasts.size >= MAX_SLOTS) {
      peer.close(CloseCode.RoomBusy, 'room busy');
      return;
    }

    // Mesma pessoa, mesmo papel: a conexão nova vence (aba recarregada, Discord reaberto).
    for (const old of room.peers.filter((p) => p.user.id === peer.user.id && p.role === peer.role)) {
      this.detach(room, old);
      old.close(CloseCode.Replaced, 'replaced');
    }
    room.peers.push(peer);
    this.roomOfPeer.set(peer, roomId);

    if (peer.role === 'broadcaster') {
      if (existing) this.resumeBroadcast(room, existing, peer);
      else {
        let slot = 0;
        while (room.broadcasts.has(slot)) slot++;
        room.broadcasts.set(slot, this.newBroadcast(peer, slot));
      }
    }
    this.broadcastSnapshot(room);
  }

  leave(peer: Peer): void {
    const roomId = this.roomOfPeer.get(peer);
    const room = roomId === undefined ? undefined : this.rooms.get(roomId);
    if (!room || roomId === undefined) return;
    this.detach(room, peer);

    const broadcast = [...room.broadcasts.values()].find((b) => b.peer === peer);
    if (broadcast) {
      // Queda do transmissor: segura a transmissão por um tempo para ele reconectar.
      broadcast.peer = null;
      broadcast.graceTimer = setTimeout(() => this.endBroadcast(roomId, broadcast.slot, 'disconnected'), BROADCASTER_RECONNECT_GRACE_MS);
    } else {
      this.broadcastSnapshot(room);
    }
    this.deleteIfEmpty(roomId);
  }

  onControl(peer: Peer, msg: ClientMessage): void {
    const roomId = this.roomOfPeer.get(peer);
    const room = roomId === undefined ? undefined : this.rooms.get(roomId);
    if (!room || roomId === undefined) return;
    const own = [...room.broadcasts.values()].find((b) => b.peer === peer);
    const watches = room.watchers.get(peer);
    const slot = 'slot' in msg && msg.slot !== undefined ? msg.slot
      : msg.t === 'stats' && watches?.size === 1 ? watches.keys().next().value : undefined;
    const watch = slot === undefined ? undefined : watches?.get(slot);
    const broadcast = watch ? room.broadcasts.get(watch.slot) : undefined;

    switch (msg.t) {
      case 'config':
      case 'stop': {
        if (!own) {
          peer.close(CloseCode.ProtocolError, 'not broadcaster');
          return;
        }
        if (msg.t === 'stop') {
          this.endBroadcast(roomId, own.slot, 'stopped');
          this.detach(room, peer);
          peer.close(1000, 'stopped');
          this.deleteIfEmpty(roomId);
          return;
        }
        own.config = { epoch: msg.epoch, video: msg.video, ...(msg.audio ? { audio: msg.audio } : {}) };
        // Pacotes do epoch novo só decodificam a partir do keyframe que o encoder manda após reconfigurar.
        for (const [, watch] of this.watchersFor(room, own.slot)) watch.mode = 'waitKey';
        const configMsg: ServerMessage = { t: 'config', slot: own.slot, ...own.config };
        for (const p of room.peers) if (p !== peer) p.send(configMsg);
        return;
      }
      case 'watch': {
        const target = room.broadcasts.get(msg.slot);
        if (!target || peer.role !== 'viewer' || target.user.id === peer.user.id) return;
        // Clientes anteriores continuam trocando uma fonte; a grade usa inscrição adicional.
        const selected = msg.additive ? watches ?? new Map<number, Watch>() : new Map<number, Watch>();
        selected.set(msg.slot, { slot: msg.slot, mode: 'waitKey', pendingKeyRequest: false });
        room.watchers.set(peer, selected);
        if (target.config) peer.send({ t: 'config', slot: target.slot, ...target.config });
        this.requestKey(target);
        return;
      }
      case 'unwatch':
        watches?.delete(msg.slot);
        if (watches?.size === 0) room.watchers.delete(peer);
        return;
      case 'video-fallback':
        if (peer.role !== 'viewer' || watch?.slot !== msg.slot || !broadcast?.config
          || msg.epoch !== broadcast.config.epoch || broadcast.config.video.codec === 'vp8' || broadcast.fallbackRequested) return;
        broadcast.fallbackRequested = true;
        broadcast.peer?.send(msg);
        return;
      case 'need-key': {
        if (!watch || watch.slot !== msg.slot || !broadcast) return;
        watch.mode = 'waitKey';
        this.requestKey(broadcast);
        return;
      }
      case 'stats':
        broadcast?.peer?.send({ t: 'stats', from: peer.user.id, fps: msg.fps, latencyMs: msg.latencyMs, dropped: msg.dropped });
        return;
    }
  }

  onMedia(peer: Peer, packet: Uint8Array): void {
    const roomId = this.roomOfPeer.get(peer);
    const room = roomId === undefined ? undefined : this.rooms.get(roomId);
    const broadcast = room && [...room.broadcasts.values()].find((b) => b.peer === peer);
    if (!room || !broadcast || broadcast.peer !== peer) {
      peer.close(CloseCode.ProtocolError, 'not broadcaster');
      return;
    }
    let header;
    try {
      header = decodeHeader(packet);
    } catch (e) {
      if (e instanceof ProtocolError) return; // pacote malformado: descarta sem derrubar o transmissor
      throw e;
    }
    setSlot(packet, broadcast.slot);
    if (header.kind === Kind.Audio && (!broadcast.config?.audio || header.epoch !== broadcast.config.epoch)) return;

    for (const [viewer, watch] of this.watchersFor(room, broadcast.slot)) {
      const congested = viewer.bufferedAmount > VIEWER_HIGH_WATER;
      if (header.kind === Kind.Audio) {
        if (watch.mode === 'live' && !congested) viewer.sendBinary(packet);
        continue;
      }
      if (watch.mode === 'live') {
        if (!congested) {
          viewer.sendBinary(packet);
          continue;
        }
        // Depois de um descarte o próximo delta não decodifica: volta a esperar keyframe.
        watch.mode = 'waitKey';
        watch.pendingKeyRequest = true;
        viewer.send({ t: 'slow', slot: broadcast.slot });
        continue;
      }
      // waitKey
      if (congested) {
        if (header.key) watch.pendingKeyRequest = true;
        continue;
      }
      if (header.key) {
        watch.mode = 'live';
        watch.pendingKeyRequest = false;
        viewer.sendBinary(packet);
      } else if (watch.pendingKeyRequest) {
        watch.pendingKeyRequest = false;
        this.requestKey(broadcast);
      }
    }
  }

  snapshot(roomId: string): { broadcasters: BroadcasterInfo[]; viewers: PublicUser[] } | null {
    const room = this.rooms.get(roomId);
    return room ? this.snapshotOf(room) : null;
  }

  /** Transmissões com o transmissor conectado agora (para a conferência de canal de voz). */
  activeBroadcasts(): Array<{ roomId: string; userId: string }> {
    const out: Array<{ roomId: string; userId: string }> = [];
    for (const [roomId, room] of this.rooms) {
      for (const b of room.broadcasts.values()) if (b.peer) out.push({ roomId, userId: b.user.id });
    }
    return out;
  }

  /**
   * Encerra a transmissão de `userId` nesta sala, explicando o motivo ao transmissor (código 4003).
   * Não faz nada se, nesse meio-tempo, outra pessoa passou a transmitir.
   */
  kickBroadcaster(roomId: string, userId: string, reason: EndReason, message: string): void {
    const room = this.rooms.get(roomId);
    const broadcast = room && [...room.broadcasts.values()].find((b) => b.user.id === userId);
    if (!room || !broadcast) return;
    const peer = broadcast.peer;
    this.endBroadcast(roomId, broadcast.slot, reason);
    if (peer) {
      peer.send({ t: 'error', code: reason, message });
      this.detach(room, peer);
      peer.close(CloseCode.Forbidden, reason);
    }
    this.deleteIfEmpty(roomId);
  }

  // ── internos ──────────────────────────────────────────────────────────────

  private newBroadcast(peer: Peer, slot: number): Broadcast {
    return {
      slot,
      user: peer.user,
      peer,
      since: Date.now(),
      config: null,
      lastKeyRequestAt: -Infinity,
      fallbackRequested: false,
      keyTimer: null,
      graceTimer: null,
    };
  }

  /** O mesmo transmissor voltou: quem assistia precisa de um keyframe da conexão nova. */
  private resumeBroadcast(room: Room, broadcast: Broadcast, peer: Peer): void {
    if (broadcast.graceTimer) clearTimeout(broadcast.graceTimer);
    broadcast.graceTimer = null;
    broadcast.peer = peer;
    broadcast.since = Math.max(Date.now(), broadcast.since + 1);
    broadcast.config = null;
    broadcast.fallbackRequested = false;
    const watchers = [...this.watchersFor(room, broadcast.slot)];
    for (const [, watch] of watchers) watch.mode = 'waitKey';
    if (watchers.length) this.requestKey(broadcast);
  }

  /** No máximo um pedido por KEY_MIN_INTERVAL_MS; pedidos no meio do intervalo viram um só, no fim dele. */
  private requestKey(broadcast: Broadcast): void {
    if (broadcast.keyTimer) return;
    const send = () => {
      broadcast.keyTimer = null;
      broadcast.lastKeyRequestAt = Date.now();
      broadcast.peer?.send({ t: 'key-request' });
    };
    const wait = broadcast.lastKeyRequestAt + KEY_MIN_INTERVAL_MS - Date.now();
    if (wait <= 0) send();
    else broadcast.keyTimer = setTimeout(send, wait);
  }

  private endBroadcast(roomId: string, slot: number, reason: EndReason): void {
    const room = this.rooms.get(roomId);
    const broadcast = room?.broadcasts.get(slot);
    if (!room || !broadcast) return;
    if (broadcast.keyTimer) clearTimeout(broadcast.keyTimer);
    if (broadcast.graceTimer) clearTimeout(broadcast.graceTimer);
    room.broadcasts.delete(slot);
    for (const [viewer, watches] of room.watchers) {
      watches.delete(slot);
      if (watches.size === 0) room.watchers.delete(viewer);
    }
    for (const p of room.peers) if (p !== broadcast.peer) p.send({ t: 'ended', slot, reason });
    this.broadcastSnapshot(room);
    this.deleteIfEmpty(roomId);
  }

  private *watchersFor(room: Room, slot: number): Iterable<[Peer, Watch]> {
    for (const [viewer, watches] of room.watchers) {
      const watch = watches.get(slot);
      if (watch) yield [viewer, watch];
    }
  }

  private detach(room: Room, peer: Peer): void {
    this.roomOfPeer.delete(peer);
    room.peers = room.peers.filter((p) => p !== peer);
    room.watchers.delete(peer);
  }

  private deleteIfEmpty(roomId: string): void {
    const room = this.rooms.get(roomId);
    if (room && room.peers.length === 0 && room.broadcasts.size === 0) this.rooms.delete(roomId);
  }

  private snapshotOf(room: Room): { broadcasters: BroadcasterInfo[]; viewers: PublicUser[] } {
    return {
      broadcasters: [...room.broadcasts.values()].sort((a, b) => a.slot - b.slot)
        .map((b) => ({ slot: b.slot, user: b.user, config: b.config, since: b.since })),
      viewers: room.peers.filter((p) => p.role === 'viewer').map((p) => p.user),
    };
  }

  private broadcastSnapshot(room: Room): void {
    const msg: ServerMessage = { t: 'room', ...this.snapshotOf(room) };
    for (const p of room.peers) p.send(msg);
  }
}
