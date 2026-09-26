// Entrada na sala pela Activity. Plano, seção 5 (passos 6–8).
import type { FastifyInstance, FastifyRequest } from 'fastify';
import { isLocalRequest } from './auth.ts';
import { type DiscordBot, DiscordError } from './discord.ts';
import type { SessionClaims, Tokens } from './tokens.ts';

export const DEV_ROOM = 'dev:local';

export interface RoomRouteDeps {
  tokens: Tokens;
  /** null quando o token do bot não está configurado. */
  bot: DiscordBot | null;
  allowedGuildIds: string[];
  devAuth: boolean;
}

/** Sessão do cabeçalho `Authorization: Bearer …`, ou null. */
export function sessionOf(req: FastifyRequest, tokens: Tokens): SessionClaims | null {
  const match = /^Bearer (.+)$/.exec(req.headers.authorization ?? '');
  return match ? tokens.verifySession(match[1]!) : null;
}

export function registerRoomRoutes(app: FastifyInstance, deps: RoomRouteDeps): void {
  app.post<{ Body: { instanceId: string } }>(
    '/api/rooms/join',
    {
      schema: {
        body: {
          type: 'object',
          required: ['instanceId'],
          properties: { instanceId: { type: 'string', minLength: 1, maxLength: 200 } },
        },
      },
    },
    async (req, reply) => {
      const session = sessionOf(req, deps.tokens);
      if (!session) return reply.code(401).send({ error: 'unauthorized' });
      const user = { id: session.uid, name: session.name, avatar: session.avatar };

      // Modo dev: usuários falsos (id "dev-…") só entram na sala local, e só a partir do próprio PC.
      if (deps.devAuth && session.uid.startsWith('dev-')) {
        if (!isLocalRequest(req)) return reply.code(403).send({ error: 'forbidden' });
        return { roomId: DEV_ROOM, pass: deps.tokens.issuePass(user, DEV_ROOM, 'viewer') };
      }

      if (!deps.bot) return reply.code(503).send({ error: 'bot_not_configured' });
      try {
        const instance = await deps.bot.getActivityInstance(req.body.instanceId);
        if (!instance) return reply.code(403).send({ error: 'not_in_instance' });
        if (!instance.guildId || !instance.channelId || !deps.allowedGuildIds.includes(instance.guildId)) {
          return reply.code(403).send({ error: 'guild_not_allowed' });
        }
        if (!instance.userIds.includes(session.uid)) return reply.code(403).send({ error: 'not_in_instance' });

        const roomId = `${instance.guildId}:${instance.channelId}`;
        return { roomId, pass: deps.tokens.issuePass(user, roomId, 'viewer') };
      } catch (e) {
        if (!(e instanceof DiscordError)) throw e;
        if (e.kind === 'unavailable') return reply.code(502).send({ error: 'discord_unavailable' });
        req.log.error({ err: e.message }, 'bot recusado pelo Discord: token inválido ou bot fora do servidor?');
        return reply.code(500).send({ error: 'bot_misconfigured' });
      }
    },
  );
}
