// Da Activity para a aba de transmissão. Plano, seção 5 (passos 10–13).
import type { FastifyInstance, FastifyReply, FastifyRequest } from 'fastify';
import { type PublicUser, SHARE_TICKET_TTL_MS, MAX_SLOTS } from '@telao/protocol';
import { isLocalRequest } from './auth.ts';
import { type DiscordBot, DiscordError } from './discord.ts';
import { DEV_ROOM, sessionOf } from './room-routes.ts';
import type { Rooms } from './rooms.ts';
import type { TicketStore, Tokens } from './tokens.ts';

const ROOM_ID = /^(\d{5,25}):(\d{5,25})$/;

export interface ShareTicketData {
  user: PublicUser;
  roomId: string;
}

export interface ShareRouteDeps {
  tokens: Tokens;
  tickets: TicketStore<ShareTicketData>;
  bot: DiscordBot | null;
  rooms: Rooms;
  allowedGuildIds: string[];
  requireVoice: boolean;
  devAuth: boolean;
  publicUrl: string | null;
}

type Denial = { status: number; error: string };

/** Pode transmitir nesta sala? (call certa, servidor liberado, slot disponível). */
async function checkBroadcaster(req: FastifyRequest, deps: ShareRouteDeps, user: PublicUser, roomId: string): Promise<Denial | null> {
  if (deps.devAuth && user.id.startsWith('dev-')) {
    if (!isLocalRequest(req) || roomId !== DEV_ROOM) return { status: 403, error: 'forbidden' };
    return capacityDenial(deps.rooms, roomId, user.id);
  }
  const match = ROOM_ID.exec(roomId);
  if (!match) return { status: 400, error: 'invalid_room' };
  const [, guildId, channelId] = match as unknown as [string, string, string];
  if (!deps.allowedGuildIds.includes(guildId)) return { status: 403, error: 'guild_not_allowed' };

  if (deps.requireVoice) {
    if (!deps.bot) return { status: 503, error: 'bot_not_configured' };
    try {
      const voiceChannel = await deps.bot.getVoiceChannel(guildId, user.id);
      if (voiceChannel !== channelId) return { status: 403, error: 'not_in_voice' };
    } catch (e) {
      if (!(e instanceof DiscordError)) throw e;
      if (e.kind === 'unavailable') return { status: 502, error: 'discord_unavailable' };
      req.log.error({ err: e.message }, 'bot recusado pelo Discord: token inválido ou bot fora do servidor?');
      return { status: 500, error: 'bot_misconfigured' };
    }
  }

  return capacityDenial(deps.rooms, roomId, user.id);
}

function capacityDenial(rooms: Rooms, roomId: string, userId: string): Denial | null {
  const current = rooms.snapshot(roomId)?.broadcasters ?? [];
  return current.length >= MAX_SLOTS && !current.some((b) => b.user.id === userId)
    ? { status: 409, error: 'room_busy' } : null;
}

function deny(reply: FastifyReply, denial: Denial) {
  return reply.code(denial.status).send({ error: denial.error });
}

export function registerShareRoutes(app: FastifyInstance, deps: ShareRouteDeps): void {
  app.post<{ Params: { roomId: string } }>('/api/rooms/:roomId/share-ticket', async (req, reply) => {
    const session = sessionOf(req, deps.tokens);
    if (!session) return reply.code(401).send({ error: 'unauthorized' });
    const user = { id: session.uid, name: session.name, avatar: session.avatar };
    const denial = await checkBroadcaster(req, deps, user, req.params.roomId);
    if (denial) return deny(reply, denial);

    // No PC, o link aponta para o próprio PC (modo dev); de fora, para a URL do túnel.
    const base = isLocalRequest(req) ? `http://${req.headers.host}` : deps.publicUrl;
    if (!base) return reply.code(503).send({ error: 'public_url_not_configured' });
    const ticket = deps.tickets.issue({ user, roomId: req.params.roomId });
    // O ticket vai no fragmento (#): não aparece em logs de servidor nem no Referer.
    return { url: `${base}/share.html#t=${ticket}`, expiresInMs: SHARE_TICKET_TTL_MS };
  });

  app.post<{ Body: { ticket: string } }>(
    '/api/share/redeem',
    {
      schema: {
        body: {
          type: 'object',
          required: ['ticket'],
          properties: { ticket: { type: 'string', minLength: 1, maxLength: 128 } },
        },
      },
    },
    async (req, reply) => {
      const data = deps.tickets.redeem(req.body.ticket);
      if (!data) return reply.code(401).send({ error: 'ticket_invalid' });
      return {
        session: deps.tokens.issueSession(data.user),
        pass: deps.tokens.issuePass(data.user, data.roomId, 'broadcaster'),
        roomId: data.roomId,
        user: data.user,
      };
    },
  );

  app.post<{ Params: { roomId: string }; Body: { role: 'broadcaster' } }>(
    '/api/rooms/:roomId/pass',
    {
      schema: {
        body: { type: 'object', required: ['role'], properties: { role: { const: 'broadcaster' } } },
      },
    },
    async (req, reply) => {
      const session = sessionOf(req, deps.tokens);
      if (!session) return reply.code(401).send({ error: 'unauthorized' });
      const user = { id: session.uid, name: session.name, avatar: session.avatar };
      const denial = await checkBroadcaster(req, deps, user, req.params.roomId);
      if (denial) return deny(reply, denial);
      return { pass: deps.tokens.issuePass(user, req.params.roomId, 'broadcaster') };
    },
  );
}
