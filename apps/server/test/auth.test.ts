import type { FastifyInstance } from 'fastify';
import { afterEach, describe, expect, it } from 'vitest';
import { buildApp } from '../src/app.ts';
import { type Config, loadConfig } from '../src/config.ts';
import { type DiscordApi, DiscordError } from '../src/discord.ts';
import { createTokens } from '../src/tokens.ts';

const SECRET = 'segredo-de-teste-com-pelo-menos-32-bytes!!';
const USER = { id: '123456789012345678', name: 'Matheus', avatar: 'a1b2c3' };

/** Discord falso: 'good' funciona, 'down' simula Discord fora do ar, qualquer outro code é recusado. */
const discord: DiscordApi = {
  async exchangeCode(code) {
    if (code === 'good') return 'tok-good';
    if (code === 'down') throw new DiscordError('unavailable', 'fora do ar');
    throw new DiscordError('rejected', 'invalid_grant');
  },
  async getCurrentUser(token) {
    if (token === 'tok-good') return USER;
    throw new DiscordError('rejected', 'token inválido');
  },
};

function config(over: Partial<Config> = {}): Config {
  return { ...loadConfig({}), sessionSecret: SECRET, ...over };
}

let app: FastifyInstance | null = null;
afterEach(async () => {
  await app?.close();
  app = null;
});

const post = (url: string, payload: unknown, headers: Record<string, string> = {}) =>
  app!.inject({ method: 'POST', url, payload: payload as object, headers });

describe('POST /api/auth/activity', () => {
  it('troca o code, devolve o access_token para o SDK e uma sessão do usuário', async () => {
    app = await buildApp(config(), { discord });
    const res = await post('/api/auth/activity', { code: 'good' });
    expect(res.statusCode).toBe(200);
    const body = res.json();
    expect(body.access_token).toBe('tok-good');
    expect(body.user).toEqual(USER);
    expect(createTokens(SECRET).verifySession(body.session)).toMatchObject({ uid: USER.id, name: 'Matheus' });
  });

  it('code recusado pelo Discord → 401', async () => {
    app = await buildApp(config(), { discord });
    const res = await post('/api/auth/activity', { code: 'bad' });
    expect(res.statusCode).toBe(401);
    expect(res.json()).toEqual({ error: 'discord_rejected' });
  });

  it('Discord fora do ar → 502', async () => {
    app = await buildApp(config(), { discord });
    const res = await post('/api/auth/activity', { code: 'down' });
    expect(res.statusCode).toBe(502);
    expect(res.json()).toEqual({ error: 'discord_unavailable' });
  });

  it.each([[{}], [{ code: '' }], [{ code: 42 }], [{ code: 'x'.repeat(513) }]])('corpo inválido %j → 400', async (payload) => {
    app = await buildApp(config(), { discord });
    expect((await post('/api/auth/activity', payload)).statusCode).toBe(400);
  });

  it('sem Client Secret configurado → 503 com erro claro', async () => {
    app = await buildApp(config({ discordClientId: 'cid', discordClientSecret: null }));
    const res = await post('/api/auth/activity', { code: 'good' });
    expect(res.statusCode).toBe(503);
    expect(res.json()).toEqual({ error: 'oauth_not_configured' });
  });
});

describe('POST /api/auth/dev', () => {
  it('não existe com DEV_AUTH desligado', async () => {
    app = await buildApp(config({ devAuth: false }), { discord });
    expect((await post('/api/auth/dev', { name: 'Ana' })).statusCode).toBe(404);
  });

  it('com DEV_AUTH, em requisição local, cria sessão de um usuário falso', async () => {
    app = await buildApp(config({ devAuth: true }), { discord });
    const res = await post('/api/auth/dev', { name: 'João Pedro' }, { host: 'localhost:8787' });
    expect(res.statusCode).toBe(200);
    const body = res.json();
    expect(body.user).toEqual({ id: 'dev-joao-pedro', name: 'João Pedro', avatar: null });
    expect(createTokens(SECRET).verifySession(body.session)?.uid).toBe('dev-joao-pedro');
  });

  it.each([
    ['vinda do túnel (host público)', { host: 'put-paintings-hazardous-formerly.trycloudflare.com' }],
    ['com cabeçalho da Cloudflare', { host: 'localhost:8787', 'cf-connecting-ip': '203.0.113.7' }],
    ['com x-forwarded-for', { host: 'localhost:8787', 'x-forwarded-for': '203.0.113.7' }],
  ])('recusa requisição %s mesmo com DEV_AUTH', async (_name, headers) => {
    app = await buildApp(config({ devAuth: true }), { discord });
    expect((await post('/api/auth/dev', { name: 'Ana' }, headers)).statusCode).toBe(404);
  });

  it.each([[{}], [{ name: '' }], [{ name: 'x'.repeat(33) }]])('nome inválido %j → 400', async (payload) => {
    app = await buildApp(config({ devAuth: true }), { discord });
    expect((await post('/api/auth/dev', payload, { host: 'localhost:8787' })).statusCode).toBe(400);
  });
});
