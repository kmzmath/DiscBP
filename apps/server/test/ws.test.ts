import type { AddressInfo } from 'node:net';
import type { PublicUser } from '@telao/protocol';
import type { FastifyInstance } from 'fastify';
import { afterEach, describe, expect, it } from 'vitest';
import WebSocket from 'ws';
import { buildApp } from '../src/app.ts';
import { type Config, loadConfig } from '../src/config.ts';
import { createTokens } from '../src/tokens.ts';

const SECRET = 'segredo-de-teste-com-pelo-menos-32-bytes!!';
const tokens = createTokens(SECRET);
const ANA = { id: '111', name: 'Ana', avatar: null };
const BIA = { id: '222', name: 'Bia', avatar: 'hash' };
const ROOM = '1151943113036812308:1151943117004611637';

let app: FastifyInstance | null = null;
afterEach(async () => {
  await app?.close();
  app = null;
});

async function start(over: Partial<Config> = {}, timing = {}): Promise<string> {
  app = await buildApp(
    { ...loadConfig({}), sessionSecret: SECRET, discordClientId: '1552149581297488023', ...over },
    { ws: { helloTimeoutMs: 150, deadAfterMs: 400, ...timing } },
  );
  await app.listen({ port: 0, host: '127.0.0.1' });
  return `ws://127.0.0.1:${(app.server.address() as AddressInfo).port}/ws`;
}

/** Cliente de teste: fila de mensagens JSON + promessa do fechamento. */
function client(url: string, origin?: string) {
  const ws = new WebSocket(url, origin ? { origin } : {});
  const queue: any[] = [];
  const waiters: Array<(m: any) => void> = [];
  ws.on('message', (data, isBinary) => {
    if (isBinary) return;
    const msg = JSON.parse(data.toString());
    const w = waiters.shift();
    if (w) w(msg);
    else queue.push(msg);
  });
  const opened = new Promise<void>((resolve, reject) => {
    ws.once('open', () => resolve());
    ws.once('error', reject);
  });
  const closed = new Promise<{ code: number; reason: string }>((resolve) =>
    ws.once('close', (code, reason) => resolve({ code, reason: reason.toString() })),
  );
  const next = () => new Promise<any>((resolve) => (queue.length ? resolve(queue.shift()) : waiters.push(resolve)));
  /** Próxima mensagem do tipo pedido (descarta as outras). */
  const nextOf = async (t: string) => {
    for (;;) {
      const m = await next();
      if (m.t === t) return m;
    }
  };
  const send = (msg: unknown) => ws.send(typeof msg === 'string' ? msg : JSON.stringify(msg));
  return { ws, opened, closed, next, nextOf, send };
}

const hello = (user: PublicUser, roomId = ROOM) => ({ t: 'hello', v: 1, pass: tokens.issuePass(user, roomId, 'viewer') });

describe('WebSocket /ws: origem', () => {
  it('recusa origem desconhecida', async () => {
    const url = await start();
    await expect(client(url, 'https://site-malicioso.example').opened).rejects.toThrow(/403/);
  });

  it.each([
    ['a Activity (discordsays)', 'https://1552149581297488023.discordsays.com'],
    ['o próprio PC', 'http://localhost:8787'],
    ['cliente sem Origin (script)', undefined],
  ])('aceita %s', async (_name, origin) => {
    const url = await start();
    const c = client(url, origin);
    await c.opened;
    c.ws.close();
  });

  it('aceita a origem da PUBLIC_URL (página de transmissão)', async () => {
    const url = await start({ publicUrl: 'https://put-paintings-hazardous-formerly.trycloudflare.com' });
    const c = client(url, 'https://put-paintings-hazardous-formerly.trycloudflare.com');
    await c.opened;
    c.ws.close();
  });
});

describe('WebSocket /ws: hello', () => {
  it('com passe válido responde welcome e depois o retrato da sala', async () => {
    const url = await start();
    const ana = client(url);
    await ana.opened;
    const before = Date.now();
    ana.send(hello(ANA));
    const welcome = await ana.next();
    expect(welcome).toMatchObject({ t: 'welcome', role: 'viewer', roomId: ROOM, you: ANA });
    expect(welcome.serverMs).toBeGreaterThanOrEqual(before);
    expect(await ana.next()).toEqual({ t: 'room', broadcasters: [], viewers: [ANA] });
    ana.ws.close();
  });

  it.each([
    ['passe inválido', { t: 'hello', v: 1, pass: 'x.y' }],
    ['sessão no lugar do passe', { t: 'hello', v: 1, pass: tokens.issueSession(ANA) }],
    ['outra mensagem antes do hello', { t: 'ping', c: 1 }],
  ])('%s → fecha com 4001', async (_name, msg) => {
    const url = await start();
    const c = client(url);
    await c.opened;
    c.send(msg);
    expect((await c.closed).code).toBe(4001);
  });

  it('binário antes do hello → fecha com 4001', async () => {
    const url = await start();
    const c = client(url);
    await c.opened;
    c.ws.send(Buffer.alloc(30));
    expect((await c.closed).code).toBe(4001);
  });

  it('sem hello dentro do prazo → fecha com 4001', async () => {
    const url = await start();
    const c = client(url);
    await c.opened;
    expect((await c.closed).code).toBe(4001);
  });
});

describe('WebSocket /ws: sala', () => {
  it('duas pessoas na mesma sala se veem, e quem sai some da lista', async () => {
    const url = await start();
    const ana = client(url);
    const bia = client(url);
    await Promise.all([ana.opened, bia.opened]);
    ana.send(hello(ANA));
    await ana.nextOf('room');
    bia.send(hello(BIA));
    expect((await bia.nextOf('room')).viewers).toEqual([ANA, BIA]);
    expect((await ana.nextOf('room')).viewers).toEqual([ANA, BIA]);

    bia.ws.close();
    expect((await ana.nextOf('room')).viewers).toEqual([ANA]);
    ana.ws.close();
  });

  it('salas diferentes não se misturam', async () => {
    const url = await start();
    const ana = client(url);
    const bia = client(url);
    await Promise.all([ana.opened, bia.opened]);
    ana.send(hello(ANA, 'g:1'));
    bia.send(hello(BIA, 'g:2'));
    expect((await ana.nextOf('room')).viewers).toEqual([ANA]);
    expect((await bia.nextOf('room')).viewers).toEqual([BIA]);
    ana.ws.close();
    bia.ws.close();
  });

  it('ping → pong com o horário do cliente ecoado e o do servidor', async () => {
    const url = await start();
    const ana = client(url);
    await ana.opened;
    ana.send(hello(ANA));
    await ana.nextOf('room');
    ana.send({ t: 'ping', c: 12345.5 });
    const pong = await ana.nextOf('pong');
    expect(pong.c).toBe(12345.5);
    expect(Math.abs(pong.s - Date.now())).toBeLessThan(1000);
    ana.ws.close();
  });

  it('mensagem malformada depois do hello → fecha com 1008', async () => {
    const url = await start();
    const ana = client(url);
    await ana.opened;
    ana.send(hello(ANA));
    await ana.nextOf('room');
    ana.send('{isso não é json');
    expect((await ana.closed).code).toBe(1008);
  });

  it('quem fica calado além do limite é derrubado com 4008; quem manda ping continua', async () => {
    const url = await start({}, { deadAfterMs: 300 });
    const quiet = client(url);
    const chatty = client(url);
    await Promise.all([quiet.opened, chatty.opened]);
    quiet.send(hello(ANA));
    chatty.send(hello(BIA));
    const keepAlive = setInterval(() => chatty.send({ t: 'ping', c: 0 }), 100);
    expect((await quiet.closed).code).toBe(4008);
    expect(chatty.ws.readyState).toBe(WebSocket.OPEN);
    clearInterval(keepAlive);
    chatty.ws.close();
  });
});
