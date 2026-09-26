import { existsSync } from 'node:fs';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

export const repoRoot = fileURLToPath(new URL('../../../', import.meta.url));

export interface Config {
  port: number;
  host: string;
  /** Origem pública (ex.: https://xxxx.trycloudflare.com). Definida pelo scripts/tunnel.mjs. */
  publicUrl: string | null;
  discordClientId: string | null;
  discordClientSecret: string | null;
  /** Token do bot: consulta instâncias da Activity e voice states (REST, sem gateway). */
  discordBotToken: string | null;
  /** Servidores onde a Activity pode ser usada. */
  allowedGuildIds: string[];
  /** Para transmitir, a pessoa precisa estar no canal de voz da sala (confirmado pelo bot). */
  requireVoice: boolean;
  /** Assina sessões e passes. Sem ele, o servidor gera um aleatório a cada início (as sessões não sobrevivem a reinícios). */
  sessionSecret: string | null;
  /** Habilita POST /api/auth/dev (login falso, só em requisição local). */
  devAuth: boolean;
  /** Habilita /lab/* — só durante os spikes T4/T5. */
  lab: boolean;
  webDist: string;
  labResultsDir: string;
}

/** Carrega o .env da raiz sem sobrescrever variáveis já definidas no ambiente. */
export function loadEnvFile(): void {
  const path = resolve(repoRoot, '.env');
  if (existsSync(path)) process.loadEnvFile(path);
}

export function loadConfig(env: NodeJS.ProcessEnv = process.env): Config {
  const port = Number(env.PORT || 8787);
  if (!Number.isInteger(port) || port < 0 || port > 65535) {
    throw new Error(`PORT inválida: ${env.PORT}`);
  }
  return {
    port,
    host: env.HOST || 'localhost',
    publicUrl: env.PUBLIC_URL?.trim().replace(/\/+$/, '') || null,
    discordClientId: env.DISCORD_CLIENT_ID?.trim() || null,
    discordClientSecret: env.DISCORD_CLIENT_SECRET?.trim() || null,
    discordBotToken: env.DISCORD_BOT_TOKEN?.trim() || null,
    allowedGuildIds: (env.ALLOWED_GUILD_IDS ?? '')
      .split(',')
      .map((id) => id.trim())
      .filter(Boolean),
    requireVoice: env.REQUIRE_VOICE !== '0',
    sessionSecret: env.SESSION_SECRET?.trim() || null,
    devAuth: env.DEV_AUTH === '1',
    lab: env.LAB === '1',
    webDist: resolve(repoRoot, 'apps/web/dist'),
    labResultsDir: resolve(repoRoot, 'lab-results'),
  };
}
