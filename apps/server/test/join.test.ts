import type { FastifyInstance } from 'fastify';
import { afterEach, describe, expect, it } from 'vitest';
import { buildApp } from '../src/app.ts';
import { type Config, loadConfig } from '../src/config.ts';
import { type ActivityInstance, type DiscordBot, DiscordError } from '../src/discord.ts';
import { createTokens } from '../src/tokens.ts';

const SECRET = 'segredo-de-teste-com-pelo-menos-32-bytes!!';
const GUILD = '1151943113036812308';
const CHANNEL = '1151943117004611637';
const INSTANCE_ID = `i-1552170485289324594-gc-${GUILD}-${CHANNEL}`;
const ANA = { id: '1086787922646270032', name: 'Ana', avatar: null };
const tokens = createTokens(SECRET);

/** Bot falso: devolve a instância configurada e grava os IDs consultados. */
function fakeBot(result: ActivityInstance | null | DiscordError) {
  const asked: string[] = [];
  const bot: DiscordBot = {
    async getActivityInstance(instanceId) {
      asked.push(instanceId);
      if (result instanceof DiscordError) throw result;
      return result;
    },
    async getVoiceChannel() {
      throw new Error('não usado no join');
    },
  };
  return { bot, asked };
}

const instance = (over: Partial<ActivityInstance> = {}): ActivityInstance => ({
  instanceId: INSTANCE_ID,
  guildId: GUILD,
  channelId: CHANNEL,
  userIds: [ANA.id, '222'],
  ...over,
});

function config(over: Partial<Config> = {}): Config {
  return { ...loadConfig({}), sessionSecret: SECRET, allowedGuildIds: [GUILD], ...over };
}

let app: FastifyInstance | null = null;
afterEach(async () => {
  await app?.close();
  app = null;
});

const join = (body: unknown, headers: Record<string, string> = {}) =>
  app!.inject({ method: 'POST', url: '/api/rooms/join', payload: body as object, headers });
const bearer = (token: string) => ({ authorization: `Bearer ${token}` });

describe('POST /api/rooms/join', () => {
  it('com a pessoa na instância de um servidor permitido, devolve a sala e um passe de espectador', async () => {
    const { bot, asked } = fakeBot(instance());
    app = await buildApp(config(), { bot });
    const res = await join({ instanceId: INSTANCE_ID }, bearer(tokens.issueSession(ANA)));

    expect(res.statusCode).toBe(200);
    const body = res.json();
    expect(body.roomId).toBe(`${GUILD}:${CHANNEL}`);
    expect(tokens.verifyPass(body.pass)).toMatchObject({ uid: ANA.id, name: 'Ana', roomId: `${GUILD}:${CHANNEL}`, role: 'viewer' });
    expect(asked).toEqual([INSTANCE_ID]);
  });

  it.each([
    ['sem Authorization', {}],
    ['sessão inválida', bearer('lixo.lixo')],
    ['passe no lugar da sessão', bearer(tokens.issuePass(ANA, 'x:y', 'viewer'))],
  ])('%s → 401', async (_name, headers) => {
    app = await buildApp(config(), { bot: fakeBot(instance()).bot });
    const res = await join({ instanceId: INSTANCE_ID }, headers);
    expect(res.statusCode).toBe(401);
    expect(res.json()).toEqual({ error: 'unauthorized' });
  });

  it.each([
    ['instância que não existe', null, 'not_in_instance'],
    ['pessoa fora da instância', instance({ userIds: ['222'] }), 'not_in_instance'],
    ['servidor fora da lista', instance({ guildId: '999' }), 'guild_not_allowed'],
    ['Activity aberta em DM (sem servidor)', instance({ guildId: null }), 'guild_not_allowed'],
  ])('%s → 403 %s', async (_name, result, error) => {
    app = await buildApp(config(), { bot: fakeBot(result).bot });
    const res = await join({ instanceId: INSTANCE_ID }, bearer(tokens.issueSession(ANA)));
    expect(res.statusCode).toBe(403);
    expect(res.json()).toEqual({ error });
  });

  it.each([
    ['Discord fora do ar', new DiscordError('unavailable', 'x'), 502, 'discord_unavailable'],
    ['bot mal configurado', new DiscordError('rejected', '404 Unknown Guild'), 500, 'bot_misconfigured'],
  ])('%s → %i', async (_name, error, status, code) => {
    app = await buildApp(config(), { bot: fakeBot(error).bot });
    const res = await join({ instanceId: INSTANCE_ID }, bearer(tokens.issueSession(ANA)));
    expect(res.statusCode).toBe(status);
    expect(res.json()).toEqual({ error: code });
  });

  it('sem token do bot configurado → 503', async () => {
    app = await buildApp(config({ discordBotToken: null }));
    const res = await join({ instanceId: INSTANCE_ID }, bearer(tokens.issueSession(ANA)));
    expect(res.statusCode).toBe(503);
    expect(res.json()).toEqual({ error: 'bot_not_configured' });
  });

  it.each([[{}], [{ instanceId: '' }], [{ instanceId: 7 }]])('corpo inválido %j → 400', async (body) => {
    app = await buildApp(config(), { bot: fakeBot(instance()).bot });
    expect((await join(body, bearer(tokens.issueSession(ANA)))).statusCode).toBe(400);
  });
});

describe('POST /api/rooms/join em modo dev', () => {
  const DEV = { id: 'dev-ana', name: 'Ana', avatar: null };

  it('sessão dev em requisição local entra na sala dev:local sem consultar o Discord', async () => {
    const { bot, asked } = fakeBot(null);
    app = await buildApp(config({ devAuth: true }), { bot });
    const res = await join({ instanceId: 'dev' }, { ...bearer(tokens.issueSession(DEV)), host: 'localhost:8787' });
    expect(res.statusCode).toBe(200);
    expect(res.json().roomId).toBe('dev:local');
    expect(asked).toEqual([]);
  });

  it('sessão dev vinda do túnel → 403', async () => {
    app = await buildApp(config({ devAuth: true }), { bot: fakeBot(null).bot });
    const res = await join(
      { instanceId: 'dev' },
      { ...bearer(tokens.issueSession(DEV)), host: 'x.trycloudflare.com', 'cf-connecting-ip': '203.0.113.7' },
    );
    expect(res.statusCode).toBe(403);
  });

  it('com DEV_AUTH desligado, sessão dev segue o caminho normal (e não está na instância)', async () => {
    app = await buildApp(config({ devAuth: false }), { bot: fakeBot(null).bot });
    const res = await join({ instanceId: 'dev' }, { ...bearer(tokens.issueSession(DEV)), host: 'localhost:8787' });
    expect(res.statusCode).toBe(403);
    expect(res.json()).toEqual({ error: 'not_in_instance' });
  });
});
