import { randomBytes } from 'node:crypto';
import { existsSync } from 'node:fs';
import type { IncomingMessage } from 'node:http';
import type { Duplex } from 'node:stream';
import fastifyStatic from '@fastify/static';
import Fastify, { type FastifyInstance, LogController } from 'fastify';
import { registerAuthRoutes } from './auth.ts';
import type { Config } from './config.ts';
import { createDiscordApi, createDiscordBot, type DiscordApi, type DiscordBot } from './discord.ts';
import { registerLab } from './lab.ts';
import { SHARE_TICKET_TTL_MS, VOICE_RECHECK_MS } from '@telao/protocol';
import { startVoiceWatch } from './voice-watch.ts';
import { registerRoomRoutes } from './room-routes.ts';
import { Rooms } from './rooms.ts';
import { registerShareRoutes, type ShareTicketData } from './share-routes.ts';
import { createTokens, TicketStore } from './tokens.ts';
import { createWsServer, type WsTiming } from './ws-server.ts';

export type UpgradeHandler = (req: IncomingMessage, socket: Duplex, head: Buffer) => void;

export interface BuildOptions {
  logger?: boolean;
  /** Substitui o cliente REST do Discord (testes). */
  discord?: DiscordApi;
  bot?: DiscordBot;
  now?: () => number;
  /** Prazos do WebSocket (testes usam valores curtos). */
  ws?: WsTiming;
  /** Estado das salas (testes montam cenários direto nele). */
  rooms?: Rooms;
}

export async function buildApp(config: Config, opts: BuildOptions = {}): Promise<FastifyInstance> {
  const app = Fastify({
    // Via process.stdout (e não o fd direto do pino): no console do Windows isso preserva os acentos.
    logger: opts.logger ? { stream: process.stdout } : false,
    logController: new LogController({ disableRequestLogging: true }),
    trustProxy: true,
    // O padrão do Fastify converte tipos ({code: 42} viraria "42"); numa API JSON, tipo errado é 400.
    ajv: { customOptions: { coerceTypes: false } },
  });

  app.get('/healthz', async () => 'ok');

  let sessionSecret = config.sessionSecret;
  if (!sessionSecret) {
    sessionSecret = randomBytes(32).toString('base64url');
    app.log.warn('SESSION_SECRET vazio: usando um aleatório; as sessões não vão sobreviver a um reinício');
  }
  const tokens = createTokens(sessionSecret, opts.now);
  const discord =
    opts.discord ??
    (config.discordClientId && config.discordClientSecret
      ? createDiscordApi({ clientId: config.discordClientId, clientSecret: config.discordClientSecret })
      : null);
  if (!discord) app.log.warn('DISCORD_CLIENT_SECRET vazio: o login pela Activity vai responder 503');
  registerAuthRoutes(app, { tokens, discord, devAuth: config.devAuth });

  const bot =
    opts.bot ??
    (config.discordClientId && config.discordBotToken
      ? createDiscordBot({ applicationId: config.discordClientId, botToken: config.discordBotToken })
      : null);
  if (!bot) app.log.warn('DISCORD_BOT_TOKEN vazio: a entrada na sala vai responder 503');
  registerRoomRoutes(app, { tokens, bot, allowedGuildIds: config.allowedGuildIds, devAuth: config.devAuth });

  const rooms = opts.rooms ?? new Rooms();
  registerShareRoutes(app, {
    tokens,
    tickets: new TicketStore<ShareTicketData>(SHARE_TICKET_TTL_MS, opts.now),
    bot,
    rooms,
    allowedGuildIds: config.allowedGuildIds,
    requireVoice: config.requireVoice,
    devAuth: config.devAuth,
    publicUrl: config.publicUrl,
  });

  // Quem transmite precisa continuar na call: conferido pelo bot a cada VOICE_RECHECK_MS.
  if (config.requireVoice && bot) {
    const stopVoiceWatch = startVoiceWatch({ rooms, bot, intervalMs: VOICE_RECHECK_MS, log: app.log });
    app.addHook('preClose', async () => stopVoiceWatch());
  }

  // Todas as rotas WebSocket passam por aqui; caminho desconhecido derruba o socket.
  const upgradeHandlers = new Map<string, UpgradeHandler>();
  app.server.on('upgrade', (req: IncomingMessage, socket: Duplex, head: Buffer) => {
    const path = new URL(req.url ?? '/', 'http://localhost').pathname;
    const handler = upgradeHandlers.get(path);
    if (handler) handler(req, socket, head);
    else socket.destroy();
  });

  const allowedOrigins = [
    ...(config.discordClientId ? [`https://${config.discordClientId}.discordsays.com`] : []),
    ...(config.publicUrl ? [new URL(config.publicUrl).origin] : []),
  ];
  const wsServer = createWsServer({ tokens, rooms, log: app.log, allowedOrigins, timing: opts.ws });
  upgradeHandlers.set('/ws', wsServer.handleUpgrade);
  // preClose, não onClose: o Fastify só roda o onClose depois que o servidor HTTP fecha, e ele não fecha
  // enquanto houver WebSocket aberto (Ctrl+C travaria com gente na sala).
  app.addHook('preClose', async () => wsServer.close());

  if (config.lab) registerLab(app, config, upgradeHandlers);

  if (existsSync(config.webDist)) {
    await app.register(fastifyStatic, { root: config.webDist });
  } else {
    app.get('/', async (_req, reply) =>
      reply.type('text/plain; charset=utf-8').send('Build do web não encontrado. Rode: npm run build'),
    );
  }

  return app;
}
