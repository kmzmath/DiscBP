import type { AddressInfo } from 'node:net';
import type { FastifyInstance } from 'fastify';
import { afterEach, describe, expect, it } from 'vitest';
import WebSocket from 'ws';
import { buildApp } from '../src/app.ts';
import { type Config, loadConfig } from '../src/config.ts';

function testConfig(over: Partial<Config> = {}): Config {
  return { ...loadConfig({}), port: 0, host: '127.0.0.1', ...over };
}

let app: FastifyInstance | null = null;
afterEach(async () => {
  await app?.close();
  app = null;
});

async function listen(config: Config): Promise<string> {
  app = await buildApp(config);
  await app.listen({ port: 0, host: '127.0.0.1' });
  const { port } = app.server.address() as AddressInfo;
  return `ws://127.0.0.1:${port}`;
}

/** Abre o socket e devolve um leitor sequencial de mensagens. */
async function connect(url: string) {
  const ws = new WebSocket(url);
  ws.binaryType = 'nodebuffer';
  const queue: Array<{ data: Buffer; isBinary: boolean }> = [];
  const waiters: Array<(m: { data: Buffer; isBinary: boolean }) => void> = [];
  ws.on('message', (data: Buffer, isBinary) => {
    const waiter = waiters.shift();
    if (waiter) waiter({ data, isBinary });
    else queue.push({ data, isBinary });
  });
  await new Promise<void>((resolve, reject) => {
    ws.once('open', () => resolve());
    ws.once('error', reject);
  });
  const next = () =>
    new Promise<{ data: Buffer; isBinary: boolean }>((resolve) => {
      const queued = queue.shift();
      if (queued) resolve(queued);
      else waiters.push(resolve);
    });
  const nextJson = async () => JSON.parse((await next()).data.toString());
  return { ws, next, nextJson };
}

describe('servidor', () => {
  it('GET /healthz responde ok', async () => {
    app = await buildApp(testConfig());
    const res = await app.inject('/healthz');
    expect(res.statusCode).toBe(200);
    expect(res.body).toBe('ok');
  });

  it('com LAB desligado, /lab/* não existe e o upgrade é recusado', async () => {
    const base = await listen(testConfig({ lab: false }));
    expect((await app!.inject('/lab/headers')).statusCode).toBe(404);
    await expect(connect(`${base}/lab/ws`)).rejects.toThrow();
  });

  it('caminho de WS desconhecido é recusado', async () => {
    const base = await listen(testConfig({ lab: true }));
    await expect(connect(`${base}/nada`)).rejects.toThrow();
  });
});

describe('lab (spike)', () => {
  it('ping → pong com horário do servidor', async () => {
    const base = await listen(testConfig({ lab: true }));
    const { ws, nextJson } = await connect(`${base}/lab/ws`);
    ws.send(JSON.stringify({ op: 'ping', t: 123 }));
    const pong = await nextJson();
    expect(pong).toMatchObject({ op: 'pong', t: 123 });
    expect(typeof pong.s).toBe('number');
    ws.close();
  });

  it('confirma o tamanho de um upload binário de 1 MiB', async () => {
    const base = await listen(testConfig({ lab: true }));
    const { ws, nextJson } = await connect(`${base}/lab/ws`);
    ws.send(Buffer.alloc(1024 * 1024));
    expect(await nextJson()).toEqual({ op: 'got', size: 1024 * 1024 });
    ws.close();
  });

  it('entrega um download do tamanho pedido', async () => {
    const base = await listen(testConfig({ lab: true }));
    const { ws, next } = await connect(`${base}/lab/ws`);
    ws.send(JSON.stringify({ op: 'down', size: 2 * 1024 * 1024 }));
    const msg = await next();
    expect(msg.isBinary).toBe(true);
    expect(msg.data.length).toBe(2 * 1024 * 1024);
    ws.close();
  });

  it('stream entrega exatamente fps × segundos pacotes numerados, apesar da resolução do timer', async () => {
    const base = await listen(testConfig({ lab: true }));
    const { ws, next } = await connect(`${base}/lab/ws`);
    const t0 = Date.now();
    ws.send(JSON.stringify({ op: 'stream', mbps: 1, fps: 30, seconds: 1 }));
    const seqs: number[] = [];
    for (;;) {
      const msg = await next();
      if (!msg.isBinary) {
        const done = JSON.parse(msg.data.toString());
        expect(done).toMatchObject({ op: 'stream-done', sent: 30, skipped: 0 });
        break;
      }
      seqs.push(msg.data.readUInt32BE(0));
    }
    expect(seqs).toEqual(Array.from({ length: 30 }, (_, i) => i));
    // 30 pacotes a 30 fps: termina perto de 1 s, nem muito antes nem ~1,4 s (o bug do setInterval).
    expect(Date.now() - t0).toBeGreaterThan(900);
    expect(Date.now() - t0).toBeLessThan(1250);
    ws.close();
  });

  it('/lab/headers devolve nomes e esconde cabeçalhos sensíveis', async () => {
    app = await buildApp(testConfig({ lab: true }));
    const res = await app.inject({
      url: '/lab/headers',
      headers: { origin: 'https://123.discordsays.com', cookie: 'segredo=1', 'x-discord-teste': 'a' },
    });
    const body = res.json();
    expect(body.names).toContain('cookie');
    expect(body.values.cookie).toBeUndefined();
    expect(body.values.origin).toBe('https://123.discordsays.com');
    expect(body.values['x-discord-teste']).toBe('a');
  });
});
