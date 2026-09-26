import type { FastifyInstance } from 'fastify';
import { afterEach, describe, expect, it } from 'vitest';
import { buildApp } from '../src/app.ts';
import { type Config, loadConfig } from '../src/config.ts';
import { type DiscordBot, DiscordError } from '../src/discord.ts';
import { Rooms } from '../src/rooms.ts';
import { createTokens } from '../src/tokens.ts';
import { fakePeer } from './helpers/peers.ts';

const SECRET = 'segredo-de-teste-com-pelo-menos-32-bytes!!';
const GUILD = '1151943113036812308';
const CHANNEL = '1151943117004611637';
const ROOM = `${GUILD}:${CHANNEL}`;
const PUBLIC = 'https://msgid-invitations-peninsula-decided.trycloudflare.com';
const ANA = { id: '1086787922646270032', name: 'Ana', avatar: null };

function clock(start = 1_790_000_000_000) {
  let t = start;
  return { now: () => t, advance: (ms: number) => (t += ms) };
}

/** Bot falso: responde o canal de voz configurado para qualquer usuário, e grava as consultas. */
function voiceBot(channel: string | null | DiscordError) {
  const asked: Array<[string, string]> = [];
  const bot: DiscordBot = {
    async getActivityInstance() {
      throw new Error('não usado aqui');
    },
    async getVoiceChannel(guildId, userId) {
      asked.push([guildId, userId]);
      if (channel instanceof DiscordError) throw channel;
      return channel;
    },
  };
  return { bot, asked };
}

let app: FastifyInstance | null = null;
afterEach(async () => {
  await app?.close();
  app = null;
});

async function start(opts: { channel?: string | null | DiscordError; config?: Partial<Config>; rooms?: Rooms; now?: () => number } = {}) {
  const { bot, asked } = voiceBot(opts.channel === undefined ? CHANNEL : opts.channel);
  const config: Config = { ...loadConfig({}), sessionSecret: SECRET, allowedGuildIds: [GUILD], publicUrl: PUBLIC, requireVoice: true, ...opts.config };
  app = await buildApp(config, { bot, rooms: opts.rooms, now: opts.now });
  return { asked, tokens: createTokens(SECRET, opts.now) };
}

const post = (url: string, body: unknown, headers: Record<string, string> = {}) =>
  app!.inject({ method: 'POST', url, payload: body as object, headers });
const bearer = (token: string) => ({ authorization: `Bearer ${token}` });
const ticketUrl = (room = ROOM) => `/api/rooms/${encodeURIComponent(room)}/share-ticket`;
const ticketOf = (url: string) => new URL(url).hash.replace(/^#t=/, '');

describe('POST /api/rooms/:roomId/share-ticket', () => {
  it('na call certa, devolve o link da página de transmissão com o ticket no fragmento', async () => {
    const { tokens, asked } = await start();
    // Como chega de verdade: pelo proxy do Discord e pelo túnel.
    const viaTunnel = { host: new URL(PUBLIC).host, 'cf-ray': 'a3f6b910ac098300-GRU' };
    const res = await post(ticketUrl(), {}, { ...bearer(tokens.issueSession(ANA)), ...viaTunnel });
    expect(res.statusCode).toBe(200);
    const body = res.json();
    expect(body.url).toMatch(new RegExp(`^${PUBLIC}/share\\.html#t=[A-Za-z0-9_-]{43}$`));
    expect(body.expiresInMs).toBe(60_000);
    expect(asked).toEqual([[GUILD, ANA.id]]);
  });

  it.each([
    ['fora de qualquer call', null, 'not_in_voice'],
    ['em outro canal de voz', '999999999999999999', 'not_in_voice'],
  ])('%s → 403 %s', async (_name, channel, error) => {
    const { tokens } = await start({ channel });
    const res = await post(ticketUrl(), {}, bearer(tokens.issueSession(ANA)));
    expect(res.statusCode).toBe(403);
    expect(res.json()).toEqual({ error });
  });

  it('com REQUIRE_VOICE desligado, não consulta o voice state', async () => {
    const { tokens, asked } = await start({ channel: null, config: { requireVoice: false } });
    expect((await post(ticketUrl(), {}, bearer(tokens.issueSession(ANA)))).statusCode).toBe(200);
    expect(asked).toEqual([]);
  });

  it('servidor fora da lista → 403 guild_not_allowed (sem consultar o Discord)', async () => {
    const { tokens, asked } = await start();
    const res = await post(ticketUrl(`999999999999999999:${CHANNEL}`), {}, bearer(tokens.issueSession(ANA)));
    expect(res.json()).toEqual({ error: 'guild_not_allowed' });
    expect(asked).toEqual([]);
  });

  it('sala em formato inválido → 400', async () => {
    const { tokens } = await start();
    expect((await post(ticketUrl('../../etc'), {}, bearer(tokens.issueSession(ANA)))).statusCode).toBe(400);
  });

  it('sem sessão → 401', async () => {
    await start();
    expect((await post(ticketUrl(), {})).statusCode).toBe(401);
  });

  it('quatro pessoas transmitindo na sala → 409 room_busy', async () => {
    const rooms = new Rooms();
    for (let i=0;i<4;i++) rooms.join(ROOM, fakePeer('outra'+i, 'Outra', 'broadcaster'));
    const { tokens } = await start({ rooms });
    const res = await post(ticketUrl(), {}, bearer(tokens.issueSession(ANA)));
    expect(res.statusCode).toBe(409);
    expect(res.json()).toEqual({ error: 'room_busy' });
  });

  it('a própria pessoa já transmitindo (reabrindo a página) pode pedir outro link', async () => {
    const rooms = new Rooms();
    rooms.join(ROOM, fakePeer(ANA.id, 'Ana', 'broadcaster'));
    for (let i=0;i<3;i++) rooms.join(ROOM, fakePeer('other'+i, 'Outra', 'broadcaster'));

    const { tokens } = await start({ rooms });
    expect((await post(ticketUrl(), {}, bearer(tokens.issueSession(ANA)))).statusCode).toBe(200);
  });

  it.each([
    ['Discord fora do ar', new DiscordError('unavailable', 'x'), 502, 'discord_unavailable'],
    ['bot fora do servidor', new DiscordError('rejected', 'Unknown Guild'), 500, 'bot_misconfigured'],
  ])('%s → %i', async (_name, error, status, code) => {
    const { tokens } = await start({ channel: error });
    const res = await post(ticketUrl(), {}, bearer(tokens.issueSession(ANA)));
    expect(res.statusCode).toBe(status);
    expect(res.json()).toEqual({ error: code });
  });

  it('sem PUBLIC_URL e fora do PC → 503', async () => {
    const { tokens } = await start({ config: { publicUrl: null } });
    const res = await post(ticketUrl(), {}, { ...bearer(tokens.issueSession(ANA)), host: 'x.trycloudflare.com', 'cf-ray': 'abc' });
    expect(res.statusCode).toBe(503);
    expect(res.json()).toEqual({ error: 'public_url_not_configured' });
  });
});

describe('POST /api/share/redeem', () => {
  async function issueTicket(now?: () => number) {
    const { tokens } = await start({ now });
    const res = await post(ticketUrl(), {}, bearer(tokens.issueSession(ANA)));
    return { tokens, ticket: ticketOf(res.json().url) };
  }

  it('troca o ticket por sessão, passe de transmissor, sala e usuário', async () => {
    const { tokens, ticket } = await issueTicket();
    const res = await post('/api/share/redeem', { ticket });
    expect(res.statusCode).toBe(200);
    const body = res.json();
    expect(body.roomId).toBe(ROOM);
    expect(body.user).toEqual(ANA);
    expect(tokens.verifySession(body.session)?.uid).toBe(ANA.id);
    expect(tokens.verifyPass(body.pass)).toMatchObject({ uid: ANA.id, roomId: ROOM, role: 'broadcaster' });
  });

  it('o mesmo ticket não vale duas vezes', async () => {
    const { ticket } = await issueTicket();
    expect((await post('/api/share/redeem', { ticket })).statusCode).toBe(200);
    const again = await post('/api/share/redeem', { ticket });
    expect(again.statusCode).toBe(401);
    expect(again.json()).toEqual({ error: 'ticket_invalid' });
  });

  it('o ticket vence em 60 s', async () => {
    const c = clock();
    const { ticket } = await issueTicket(c.now);
    c.advance(60_000);
    expect((await post('/api/share/redeem', { ticket })).json()).toEqual({ error: 'ticket_invalid' });
  });

  it.each([[{}], [{ ticket: '' }], [{ ticket: 5 }]])('corpo inválido %j → 400', async (body) => {
    await start();
    expect((await post('/api/share/redeem', body)).statusCode).toBe(400);
  });
});

describe('POST /api/rooms/:roomId/pass (reconexão da página de transmissão)', () => {
  const passUrl = (room = ROOM) => `/api/rooms/${encodeURIComponent(room)}/pass`;

  it('na call certa, devolve um passe novo de transmissor', async () => {
    const { tokens } = await start();
    const res = await post(passUrl(), { role: 'broadcaster' }, bearer(tokens.issueSession(ANA)));
    expect(res.statusCode).toBe(200);
    expect(tokens.verifyPass(res.json().pass)).toMatchObject({ uid: ANA.id, roomId: ROOM, role: 'broadcaster' });
  });

  it('se saiu da call, não reconecta como transmissor', async () => {
    const { tokens } = await start({ channel: null });
    const res = await post(passUrl(), { role: 'broadcaster' }, bearer(tokens.issueSession(ANA)));
    expect(res.json()).toEqual({ error: 'not_in_voice' });
  });

  it('papel diferente de broadcaster → 400', async () => {
    const { tokens } = await start();
    expect((await post(passUrl(), { role: 'viewer' }, bearer(tokens.issueSession(ANA)))).statusCode).toBe(400);
  });
});

describe('modo dev (sem Discord)', () => {
  const DEV = { id: 'dev-ana', name: 'Ana', avatar: null };
  const local = { host: 'localhost:8787' };

  it('sessão dev no PC gera link local para a sala dev:local, sem consultar o Discord', async () => {
    const { tokens, asked } = await start({ config: { devAuth: true } });
    const res = await post(ticketUrl('dev:local'), {}, { ...bearer(tokens.issueSession(DEV)), ...local });
    expect(res.statusCode).toBe(200);
    expect(res.json().url).toMatch(/^http:\/\/localhost:8787\/share\.html#t=/);
    expect(asked).toEqual([]);
  });

  it('sessão dev pelo túnel → 403', async () => {
    const { tokens } = await start({ config: { devAuth: true } });
    const res = await post(ticketUrl('dev:local'), {}, { ...bearer(tokens.issueSession(DEV)), host: 'x.trycloudflare.com', 'cf-ray': 'a' });
    expect(res.statusCode).toBe(403);
  });
});

it('libera o segundo transmissor e recusa novos passes quando os quatro slots estão ocupados',async()=>{
 const rooms=new Rooms(); rooms.join(ROOM,fakePeer('outro','Outro','broadcaster'));
 const {tokens}=await start({rooms}); const headers=bearer(tokens.issueSession(ANA));
 expect((await post(ticketUrl(),{},headers)).statusCode).toBe(200);
 for(let i=1;i<4;i++)rooms.join(ROOM,fakePeer('outro'+i,'Outro','broadcaster'));
 expect((await post('/api/rooms/'+encodeURIComponent(ROOM)+'/pass',{role:'broadcaster'},headers)).statusCode).toBe(409);
});
