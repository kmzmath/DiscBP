// Rotas de login. Plano, seção 5 (passos 3–4) e "Modo dev sem Discord".
import type { FastifyInstance, FastifyRequest } from 'fastify';
import type { PublicUser } from '@telao/protocol';
import { type DiscordApi, DiscordError } from './discord.ts';
import type { Tokens } from './tokens.ts';

const LOCAL_HOSTS = new Set(['localhost', '127.0.0.1', '[::1]']);
const PROXY_HEADERS = ['cf-connecting-ip', 'cf-ray', 'x-forwarded-for', 'forwarded'];

/** Requisição feita no próprio PC, sem passar pelo túnel nem pelo proxy do Discord. */
export function isLocalRequest(req: FastifyRequest): boolean {
  const hostname = (req.headers.host ?? '').replace(/:\d+$/, '');
  return LOCAL_HOSTS.has(hostname) && PROXY_HEADERS.every((h) => req.headers[h] === undefined);
}

function devUser(name: string): PublicUser {
  const slug = name
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '');
  return { id: `dev-${slug}`, name, avatar: null };
}

export interface AuthDeps {
  tokens: Tokens;
  /** null quando o Client Secret não está configurado. */
  discord: DiscordApi | null;
  devAuth: boolean;
}

export function registerAuthRoutes(app: FastifyInstance, deps: AuthDeps): void {
  app.post<{ Body: { code: string } }>(
    '/api/auth/activity',
    {
      schema: {
        body: {
          type: 'object',
          required: ['code'],
          properties: { code: { type: 'string', minLength: 1, maxLength: 512 } },
        },
      },
    },
    async (req, reply) => {
      if (!deps.discord) return reply.code(503).send({ error: 'oauth_not_configured' });
      try {
        const accessToken = await deps.discord.exchangeCode(req.body.code);
        const user = await deps.discord.getCurrentUser(accessToken);
        return { access_token: accessToken, session: deps.tokens.issueSession(user), user };
      } catch (e) {
        if (!(e instanceof DiscordError)) throw e;
        req.log.warn({ kind: e.kind, err: e.message }, 'login pela Activity falhou');
        return e.kind === 'rejected'
          ? reply.code(401).send({ error: 'discord_rejected' })
          : reply.code(502).send({ error: 'discord_unavailable' });
      }
    },
  );

  if (!deps.devAuth) return;
  app.log.warn('DEV_AUTH=1: POST /api/auth/dev habilitado (só aceita requisições locais)');

  app.post<{ Body: { name: string } }>(
    '/api/auth/dev',
    {
      schema: {
        body: {
          type: 'object',
          required: ['name'],
          properties: { name: { type: 'string', minLength: 1, maxLength: 32 } },
        },
      },
    },
    async (req, reply) => {
      // Fora do PC, a rota finge não existir.
      if (!isLocalRequest(req)) return reply.code(404).send({ error: 'not_found' });
      const user = devUser(req.body.name.trim() || req.body.name);
      return { session: deps.tokens.issueSession(user), user };
    },
  );
}
