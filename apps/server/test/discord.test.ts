import { describe, expect, it } from 'vitest';
import { createDiscordApi, DiscordError } from '../src/discord.ts';

type Call = { url: string; method: string; headers: Headers; body: string | null };

/** fetch falso que grava as chamadas e responde com o que o teste mandar. */
function fakeFetch(respond: (call: Call) => Response | Promise<Response>) {
  const calls: Call[] = [];
  const fetch = async (input: string | URL | Request, init?: RequestInit) => {
    const call: Call = {
      url: String(input),
      method: init?.method ?? 'GET',
      headers: new Headers(init?.headers),
      body: init?.body == null ? null : String(init.body),
    };
    calls.push(call);
    return respond(call);
  };
  return { fetch: fetch as typeof globalThis.fetch, calls };
}

const json = (status: number, body: unknown) =>
  new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });

// Formato real de GET /users/@me (campos documentados).
const DISCORD_USER = {
  id: '123456789012345678',
  username: 'matheus',
  discriminator: '0',
  global_name: 'Matheus',
  avatar: 'a1b2c3',
  public_flags: 0,
  flags: 0,
  banner: null,
  accent_color: null,
  avatar_decoration_data: null,
  locale: 'pt-BR',
  mfa_enabled: false,
};

async function kindOf(p: Promise<unknown>): Promise<string> {
  try {
    await p;
  } catch (e) {
    if (e instanceof DiscordError) return e.kind;
    throw e;
  }
  return 'resolveu';
}

describe('exchangeCode', () => {
  it('troca o code pelo access_token com um POST de formulário', async () => {
    const { fetch, calls } = fakeFetch(() =>
      json(200, { access_token: 'tok-123', token_type: 'Bearer', expires_in: 604800, refresh_token: 'r', scope: 'identify' }),
    );
    const api = createDiscordApi({ clientId: 'cid', clientSecret: 'csecret', fetch });

    expect(await api.exchangeCode('codigo-xyz')).toBe('tok-123');
    expect(calls).toHaveLength(1);
    expect(calls[0]!.url).toBe('https://discord.com/api/v10/oauth2/token');
    expect(calls[0]!.method).toBe('POST');
    expect(calls[0]!.headers.get('content-type')).toBe('application/x-www-form-urlencoded');
    expect(Object.fromEntries(new URLSearchParams(calls[0]!.body!))).toEqual({
      client_id: 'cid',
      client_secret: 'csecret',
      grant_type: 'authorization_code',
      code: 'codigo-xyz',
    });
  });

  it.each([
    ['code inválido (400)', () => json(400, { error: 'invalid_grant' }), 'rejected'],
    ['credencial do app errada (401)', () => json(401, { error: 'invalid_client' }), 'rejected'],
    ['Discord fora do ar (503)', () => new Response('x', { status: 503 }), 'unavailable'],
    ['limite de requisições (429)', () => json(429, { retry_after: 1.5 }), 'unavailable'],
    ['200 sem access_token', () => json(200, { token_type: 'Bearer' }), 'unavailable'],
    ['falha de rede', () => Promise.reject(new TypeError('fetch failed')), 'unavailable'],
  ])('%s → %s', async (_name, respond, kind) => {
    const api = createDiscordApi({ clientId: 'cid', clientSecret: 's', fetch: fakeFetch(respond).fetch });
    expect(await kindOf(api.exchangeCode('c'))).toBe(kind);
  });
});

describe('getCurrentUser', () => {
  it('busca /users/@me com o token do usuário e usa o nome de exibição', async () => {
    const { fetch, calls } = fakeFetch(() => json(200, DISCORD_USER));
    const api = createDiscordApi({ clientId: 'cid', clientSecret: 's', fetch });

    expect(await api.getCurrentUser('tok-123')).toEqual({ id: '123456789012345678', name: 'Matheus', avatar: 'a1b2c3' });
    expect(calls[0]!.url).toBe('https://discord.com/api/v10/users/@me');
    expect(calls[0]!.method).toBe('GET');
    expect(calls[0]!.headers.get('authorization')).toBe('Bearer tok-123');
  });

  it('sem nome de exibição, usa o username', async () => {
    const { fetch } = fakeFetch(() => json(200, { ...DISCORD_USER, global_name: null, avatar: null }));
    const api = createDiscordApi({ clientId: 'cid', clientSecret: 's', fetch });
    expect(await api.getCurrentUser('t')).toEqual({ id: DISCORD_USER.id, name: 'matheus', avatar: null });
  });

  it('token recusado (401) → rejected', async () => {
    const api = createDiscordApi({ clientId: 'cid', clientSecret: 's', fetch: fakeFetch(() => json(401, {})).fetch });
    expect(await kindOf(api.getCurrentUser('t'))).toBe('rejected');
  });
});
