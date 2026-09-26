// Chamadas REST ao Discord.
// OAuth do usuário (T7): troca de code e /users/@me.
// Token do bot (T8): quem está na instância da Activity e em que canal de voz está cada pessoa.
import type { PublicUser } from '@telao/protocol';

const API = 'https://discord.com/api/v10';
/** 429 pedindo mais que isso: não vale segurar a requisição do usuário esperando. */
const MAX_RETRY_AFTER_MS = 5_000;
const INSTANCE_CACHE_MS = 10_000;
const VOICE_CACHE_MS = 30_000;

/** `rejected`: o Discord recusou (code/token inválido). `unavailable`: fora do ar, limite, rede ou resposta estranha. */
export class DiscordError extends Error {
  constructor(
    readonly kind: 'rejected' | 'unavailable',
    message: string,
  ) {
    super(message);
  }
}

interface RequestOptions {
  fetch: typeof globalThis.fetch;
  /** Quantas vezes repetir depois de um 429 (0 = nenhuma). */
  retries: number;
  sleep: (ms: number) => Promise<void>;
}

/** Resposta de erro que significa "não existe" (ex.: fora de call), identificada por status + código de erro do Discord. */
type NotFound = { status: number; code: number };

/** Faz a chamada e devolve o JSON, ou null quando o erro está em `nullOn`. */
function createRequester(opts: RequestOptions) {
  return async function request(path: string, init: RequestInit, nullOn: NotFound[] = []): Promise<any> {
    for (let attempt = 0; ; attempt++) {
      let res: Response;
      try {
        res = await opts.fetch(`${API}${path}`, init);
      } catch (e) {
        throw new DiscordError('unavailable', `falha de rede em ${path}: ${e}`);
      }
      if (res.status === 429) {
        const body: any = await res.json().catch(() => ({}));
        const waitMs = Math.ceil(Number(body?.retry_after ?? res.headers.get('retry-after') ?? Infinity) * 1000);
        if (attempt < opts.retries && waitMs <= MAX_RETRY_AFTER_MS) {
          await opts.sleep(waitMs);
          continue;
        }
        throw new DiscordError('unavailable', `${path}: limite de requisições (retry_after ${waitMs} ms)`);
      }
      if (res.status >= 500) throw new DiscordError('unavailable', `${path} respondeu ${res.status}`);
      if (!res.ok) {
        const error: any = await res.json().catch(() => ({}));
        if (nullOn.some((n) => n.status === res.status && n.code === error?.code)) return null;
        // Ex.: 404 "Unknown Guild" (10004) = o bot não está no servidor; 401 = token do bot inválido.
        throw new DiscordError('rejected', `${path} respondeu ${res.status}: ${error?.message ?? '?'} (${error?.code ?? '?'})`);
      }
      try {
        return await res.json();
      } catch {
        throw new DiscordError('unavailable', `${path} devolveu algo que não é JSON`);
      }
    }
  };
}

const realSleep = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));

// ── OAuth do usuário ─────────────────────────────────────────────────────────

export interface DiscordApi {
  exchangeCode(code: string): Promise<string>;
  getCurrentUser(accessToken: string): Promise<PublicUser>;
}

export interface DiscordApiOptions {
  clientId: string;
  clientSecret: string;
  fetch?: typeof globalThis.fetch;
}

export function createDiscordApi(opts: DiscordApiOptions): DiscordApi {
  // Sem retry: o code do OAuth é de uso único e o usuário está esperando o login.
  const request = createRequester({ fetch: opts.fetch ?? globalThis.fetch, retries: 0, sleep: realSleep });

  return {
    async exchangeCode(code) {
      const body = await request('/oauth2/token', {
        method: 'POST',
        headers: { 'content-type': 'application/x-www-form-urlencoded' },
        body: new URLSearchParams({
          client_id: opts.clientId,
          client_secret: opts.clientSecret,
          grant_type: 'authorization_code',
          code,
        }).toString(),
      });
      if (typeof body?.access_token !== 'string') {
        throw new DiscordError('unavailable', 'resposta do /oauth2/token sem access_token');
      }
      return body.access_token;
    },

    async getCurrentUser(accessToken) {
      const user = await request('/users/@me', { headers: { authorization: `Bearer ${accessToken}` } });
      if (typeof user?.id !== 'string' || typeof user.username !== 'string') {
        throw new DiscordError('unavailable', 'resposta do /users/@me sem id ou username');
      }
      return { id: user.id, name: user.global_name || user.username, avatar: user.avatar ?? null };
    },
  };
}

// ── Token do bot ─────────────────────────────────────────────────────────────

export interface ActivityInstance {
  instanceId: string;
  guildId: string | null;
  channelId: string | null;
  userIds: string[];
}

export interface DiscordBot {
  /** null se a instância não existe ou já terminou. */
  getActivityInstance(instanceId: string): Promise<ActivityInstance | null>;
  /** Canal de voz em que o usuário está, ou null se não está em nenhum. */
  getVoiceChannel(guildId: string, userId: string): Promise<string | null>;
}

export interface DiscordBotOptions {
  applicationId: string;
  botToken: string;
  fetch?: typeof globalThis.fetch;
  now?: () => number;
  sleep?: (ms: number) => Promise<void>;
}

export function createDiscordBot(opts: DiscordBotOptions): DiscordBot {
  const request = createRequester({ fetch: opts.fetch ?? globalThis.fetch, retries: 1, sleep: opts.sleep ?? realSleep });
  const now = opts.now ?? Date.now;
  const headers = { authorization: `Bot ${opts.botToken}` };

  // Só respostas positivas entram no cache: um "não está" pode virar "está" segundos depois.
  const cache = new Map<string, { value: unknown; exp: number }>();
  async function cached<T>(key: string, ttlMs: number, load: () => Promise<T | null>): Promise<T | null> {
    const hit = cache.get(key);
    if (hit && now() < hit.exp) return hit.value as T;
    cache.delete(key);
    const value = await load();
    if (value !== null) cache.set(key, { value, exp: now() + ttlMs });
    return value;
  }

  return {
    getActivityInstance(instanceId) {
      return cached(`instance:${instanceId}`, INSTANCE_CACHE_MS, async () => {
        const path = `/applications/${encodeURIComponent(opts.applicationId)}/activity-instances/${encodeURIComponent(instanceId)}`;
        // 404 code 0: instância encerrada. 400 code 50220: ID em formato inválido (vem do cliente).
        const body = await request(path, { headers }, [
          { status: 404, code: 0 },
          { status: 400, code: 50220 },
        ]);
        if (body === null) return null;
        if (!Array.isArray(body.users)) throw new DiscordError('unavailable', 'activity-instance sem lista de users');
        return {
          instanceId: body.instance_id,
          guildId: body.location?.guild_id ?? null,
          channelId: body.location?.channel_id ?? null,
          userIds: body.users.map(String),
        };
      });
    },

    getVoiceChannel(guildId, userId) {
      return cached(`voice:${guildId}:${userId}`, VOICE_CACHE_MS, async () => {
        const path = `/guilds/${encodeURIComponent(guildId)}/voice-states/${encodeURIComponent(userId)}`;
        // 10065 Unknown Voice State: a pessoa não está em nenhuma call. Já 10004 Unknown Guild é bot fora do servidor → erro.
        const body = await request(path, { headers }, [{ status: 404, code: 10065 }]);
        return body?.channel_id ?? null;
      });
    },
  };
}
