// Conexão falsa para testar Rooms sem rede: grava o que recebeu e deixa simular fila de saída cheia.
import { decodeHeader, type Role, type ServerMessage } from '@telao/protocol';
import type { Peer } from '../../src/rooms.ts';

export type FakePeer = Peer & {
  received: ServerMessage[];
  binary: Uint8Array[];
  closed: Array<{ code: number; reason: string }>;
  setBuffered(bytes: number): void;
  /** Mensagens de controle de um tipo. */
  of<T extends ServerMessage['t']>(t: T): Array<Extract<ServerMessage, { t: T }>>;
  /** Último retrato da sala recebido. */
  lastRoom(): Extract<ServerMessage, { t: 'room' }> | undefined;
  /** `seq` dos pacotes de mídia recebidos, em ordem. */
  seqs(): number[];
};

let counter = 0;

export function fakePeer(id: string, name: string, role: Role = 'viewer'): FakePeer {
  let buffered = 0;
  const received: ServerMessage[] = [];
  const binary: Uint8Array[] = [];
  const closed: Array<{ code: number; reason: string }> = [];
  return {
    connId: `${id}#${++counter}`,
    user: { id, name, avatar: null },
    role,
    send: (msg) => received.push(msg),
    sendBinary: (data) => binary.push(data),
    close: (code, reason) => closed.push({ code, reason }),
    get bufferedAmount() {
      return buffered;
    },
    received,
    binary,
    closed,
    setBuffered: (bytes) => {
      buffered = bytes;
    },
    of: (t) => received.filter((m) => m.t === t) as never,
    lastRoom: () => [...received].reverse().find((m) => m.t === 'room') as never,
    seqs: () => binary.map((b) => decodeHeader(b).seq),
  };
}
