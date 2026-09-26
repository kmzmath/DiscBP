// Cliente WebSocket de teste: filas separadas para JSON e binário, e promessa do fechamento.
import type { AddressInfo } from 'node:net';
import { decodeHeader, type PublicUser, type Role } from '@telao/protocol';
import type { FastifyInstance } from 'fastify';
import WebSocket from 'ws';
import { buildApp, type BuildOptions } from '../../src/app.ts';
import { type Config, loadConfig } from '../../src/config.ts';
import { createTokens } from '../../src/tokens.ts';

export const SECRET = 'segredo-de-teste-com-pelo-menos-32-bytes!!';
export const tokens = createTokens(SECRET);

export async function startServer(over: Partial<Config> = {}, opts: BuildOptions = {}): Promise<{ app: FastifyInstance; url: string }> {
  const app = await buildApp({ ...loadConfig({}), sessionSecret: SECRET, ...over }, opts);
  await app.listen({ port: 0, host: '127.0.0.1' });
  return { app, url: `ws://127.0.0.1:${(app.server.address() as AddressInfo).port}/ws` };
}

export type TestClient = Awaited<ReturnType<typeof connectClient>>;

export async function connectClient(url: string, user: PublicUser, roomId: string, role: Role = 'viewer') {
  const ws = new WebSocket(url);
  const json: any[] = [];
  const binary: Buffer[] = [];
  const waiters: Array<() => void> = [];
  const wake = () => waiters.splice(0).forEach((w) => w());
  ws.on('message', (data: Buffer, isBinary) => {
    if (isBinary) binary.push(data);
    else json.push(JSON.parse(data.toString()));
    wake();
  });
  const closed = new Promise<{ code: number; reason: string }>((resolve) =>
    ws.once('close', (code, reason) => {
      resolve({ code, reason: reason.toString() });
      wake();
    }),
  );
  await new Promise<void>((resolve, reject) => {
    ws.once('open', () => resolve());
    ws.once('error', reject);
  });
  ws.send(JSON.stringify({ t: 'hello', v: 1, pass: tokens.issuePass(user, roomId, role) }));

  /** Espera até `cond` ser verdade (reavaliada a cada mensagem), com prazo. */
  async function until(cond: () => boolean, timeoutMs = 3000): Promise<void> {
    const deadline = Date.now() + timeoutMs;
    while (!cond()) {
      const left = deadline - Date.now();
      if (left <= 0) throw new Error('condição não aconteceu a tempo');
      await new Promise<void>((resolve) => {
        waiters.push(resolve);
        setTimeout(resolve, Math.min(left, 50));
      });
    }
  }

  const client = {
    ws,
    json,
    binary,
    closed,
    until,
    send: (msg: unknown) => ws.send(JSON.stringify(msg)),
    of: (t: string) => json.filter((m) => m.t === t),
    headers: () => binary.map((b) => decodeHeader(b)),
  };
  await until(() => client.of('welcome').length === 1);
  return client;
}
