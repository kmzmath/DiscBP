// Integração: o cliente do navegador (RoomSocket, com o WebSocket global do Node 24) contra o servidor real.
import type { AddressInfo } from 'node:net';
import type { ServerMessage } from '@telao/protocol';
import type { FastifyInstance } from 'fastify';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { buildApp } from '../../server/src/app.ts';
import { loadConfig } from '../../server/src/config.ts';
import { Rooms } from '../../server/src/rooms.ts';
import { createTokens } from '../../server/src/tokens.ts';
import { FatalError, RoomSocket, type SocketStatus } from '../src/net/room-socket.ts';

const SECRET = 'segredo-de-teste-com-pelo-menos-32-bytes!!';
const tokens = createTokens(SECRET);
const ANA = { id: '111', name: 'Ana', avatar: null };
const ROOM = 'g:c';

let app: FastifyInstance | null = null;
const sockets: RoomSocket[] = [];
afterEach(async () => {
  for (const s of sockets.splice(0)) s.stop();
  vi.restoreAllMocks();
  await app?.close();
  app = null;
});

async function start(deadAfterMs = 5_000): Promise<string> {
  app = await buildApp({ ...loadConfig({}), sessionSecret: SECRET }, { ws: { deadAfterMs } });
  await app.listen({ port: 0, host: '127.0.0.1' });
  return `ws://127.0.0.1:${(app.server.address() as AddressInfo).port}/ws`;
}

function roomSocket(url: string, opts: { pingIntervalMs?: number; getPass?: () => Promise<string> } = {}) {
  const messages: ServerMessage[] = [];
  const statuses: SocketStatus[] = [];
  let passes = 0;
  const socket = new RoomSocket({
    url,
    getPass:
      opts.getPass ??
      (async () => {
        passes++;
        return tokens.issuePass(ANA, ROOM, 'viewer');
      }),
    onMessage: (m) => messages.push(m),
    onStatus: (s) => statuses.push(s),
    pingIntervalMs: opts.pingIntervalMs ?? 60_000,
    backoffMs: () => 20,
  });
  sockets.push(socket);
  return { socket, messages, statuses, passes: () => passes };
}

async function until(cond: () => boolean, timeoutMs = 3000): Promise<void> {
  const t0 = Date.now();
  while (!cond()) {
    if (Date.now() - t0 > timeoutMs) throw new Error('condição não aconteceu a tempo');
    await new Promise((r) => setTimeout(r, 10));
  }
}

const count = (messages: ServerMessage[], t: ServerMessage['t']) => messages.filter((m) => m.t === t).length;

describe('RoomSocket', () => {
  it('conecta, faz hello com o passe e entrega welcome e o retrato da sala', async () => {
    const r = roomSocket(await start());
    r.socket.start();
    await until(() => count(r.messages, 'room') === 1);
    expect(r.messages[0]).toMatchObject({ t: 'welcome', roomId: ROOM, you: ANA });
    expect(r.messages[1]).toEqual({ t: 'room', broadcasters: [], viewers: [ANA] });
    expect(r.statuses).toEqual(['connecting', 'open']);
  });

  it('erro da interface ao tratar um aviso não impede a conexão', async () => {
    const url = await start();
    const errors = vi.spyOn(console, 'error').mockImplementation(() => {});
    const messages: ServerMessage[] = [];
    const socket = new RoomSocket({
      url,
      getPass: async () => tokens.issuePass(ANA, ROOM, 'viewer'),
      onMessage: (m) => messages.push(m),
      onStatus: () => {
        throw new Error('falha na interface');
      },
      pingIntervalMs: 60_000,
      backoffMs: () => 20,
    });
    sockets.push(socket);
    socket.start();
    await until(() => count(messages, 'room') === 1);
    expect(messages[0]).toMatchObject({ t: 'welcome', roomId: ROOM, you: ANA });
    expect(errors).toHaveBeenCalledTimes(2); // 'connecting' e 'open'
  });

  it('com ping periódico, mede RTT e estima o relógio do servidor', async () => {
    const r = roomSocket(await start(), { pingIntervalMs: 30 });
    r.socket.start();
    await until(() => count(r.messages, 'pong') >= 3);
    expect(r.socket.rttMs).not.toBeNull();
    expect(r.socket.rttMs!).toBeGreaterThanOrEqual(0);
    // Mesma máquina: o relógio do servidor é o mesmo, então a estimativa tem que bater de perto.
    expect(Math.abs(r.socket.serverNow() - Date.now())).toBeLessThan(50);
  });

  it('derrubado por inatividade (4008), reconecta pedindo um passe novo', async () => {
    const r = roomSocket(await start(150));
    r.socket.start();
    await until(() => count(r.messages, 'welcome') === 2);
    expect(r.passes()).toBe(2);
    expect(r.statuses.slice(0, 4)).toEqual(['connecting', 'open', 'reconnecting', 'open']);
  });

  it('substituído por outra conexão da mesma pessoa (4010), para e não reconecta', async () => {
    const url = await start();
    const first = roomSocket(url);
    first.socket.start();
    await until(() => count(first.messages, 'welcome') === 1);
    const second = roomSocket(url);
    second.socket.start();
    await until(() => first.statuses.includes('stopped'));
    await new Promise((r) => setTimeout(r, 100));
    expect(first.passes()).toBe(1);
    expect(count(first.messages, 'welcome')).toBe(1);
  });

  it('transmissor derrubado por sair da call: para com a explicação, sem reconectar', async () => {
    const rooms = new Rooms();
    app = await buildApp({ ...loadConfig({}), sessionSecret: SECRET }, { rooms });
    await app.listen({ port: 0, host: '127.0.0.1' });
    const url = `ws://127.0.0.1:${(app.server.address() as AddressInfo).port}/ws`;

    let passes = 0;
    const stops: Array<string | undefined> = [];
    const socket = new RoomSocket({
      url,
      getPass: async () => {
        passes++;
        return tokens.issuePass(ANA, ROOM, 'broadcaster');
      },
      onMessage: () => {},
      onStatus: (s, detail) => {
        if (s === 'stopped') stops.push(detail);
      },
      backoffMs: () => 10,
    });
    sockets.push(socket);
    socket.start();
    await until(() => rooms.activeBroadcasts().length === 1);

    rooms.kickBroadcaster(ROOM, ANA.id, 'left-voice', 'x');
    await until(() => stops.length === 1);
    await new Promise((r) => setTimeout(r, 80));
    expect(stops).toEqual(['Você saiu do canal de voz da call: a transmissão foi encerrada.']);
    expect(passes).toBe(1);
  });

  it('stop() fecha e não reconecta', async () => {
    const r = roomSocket(await start());
    r.socket.start();
    await until(() => count(r.messages, 'welcome') === 1);
    r.socket.stop();
    await new Promise((res) => setTimeout(res, 100));
    expect(r.statuses.at(-1)).toBe('stopped');
    expect(r.passes()).toBe(1);
  });

  it('se o passe for recusado de vez (FatalError), para com o motivo e não tenta de novo', async () => {
    const url = await start();
    let calls = 0;
    const details: Array<string | undefined> = [];
    const socket = new RoomSocket({
      url,
      getPass: async () => {
        calls++;
        throw new FatalError('Este servidor do Discord não está liberado no Telão.');
      },
      onMessage: () => {},
      onStatus: (s, detail) => {
        if (s === 'stopped') details.push(detail);
      },
      backoffMs: () => 10,
    });
    sockets.push(socket);
    socket.start();
    await until(() => details.length === 1);
    await new Promise((r) => setTimeout(r, 60));
    expect(calls).toBe(1);
    expect(details).toEqual(['Este servidor do Discord não está liberado no Telão.']);
  });

  it('se pedir o passe falhar, tenta de novo até conseguir', async () => {
    const url = await start();
    let calls = 0;
    const r = roomSocket(url, {
      getPass: async () => {
        calls++;
        if (calls < 3) throw new Error('rede caiu');
        return tokens.issuePass(ANA, ROOM, 'viewer');
      },
    });
    r.socket.start();
    await until(() => count(r.messages, 'welcome') === 1);
    expect(calls).toBe(3);
  });
});

it('sala cheia encerra a tentativa do quinto transmissor sem repetir conexões',async()=>{
 const url=await start();
 for(let i=0;i<4;i++){
  const tx=roomSocket(url,{getPass:async()=>tokens.issuePass({id:'tx'+i,name:'Tx',avatar:null},ROOM,'broadcaster')});
  tx.socket.start();await until(()=>count(tx.messages,'room')>0);
 }
 let passes=0;
 const fifth=roomSocket(url,{getPass:async()=>{passes++;return tokens.issuePass(ANA,ROOM,'broadcaster');}});
 fifth.socket.start();await until(()=>fifth.statuses.includes('stopped'),500);
 expect(fifth.statuses).not.toContain('reconnecting');expect(passes).toBe(1);
});
