import { describe, expect, it } from 'vitest';
import { createDiscordBot, DiscordError } from '../src/discord.ts';

type Call = { url: string; method: string; headers: Headers };

function fakeFetch(respond: (call: Call, n: number) => Response | Promise<Response>) {
  const calls: Call[] = [];
  const fetch = async (input: string | URL | Request, init?: RequestInit) => {
    const call = { url: String(input), method: init?.method ?? 'GET', headers: new Headers(init?.headers) };
    calls.push(call);
    return respond(call, calls.length);
  };
  return { fetch: fetch as typeof globalThis.fetch, calls };
}

const json = (status: number, body: unknown) =>
  new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });

function clock(start = 1_790_000_000_000) {
  let t = start;
  return { now: () => t, advance: (ms: number) => (t += ms) };
}

// Formatos reais das respostas (docs: Multiplayer Experience e Voice Resource).
const INSTANCE = {
  application_id: '1552149581297488023',
  instance_id: 'i-1552154018795491338-gc-1001314686576373842-1001314686576373846',
  launch_id: '1552154018795491338',
  location: { id: 'gc-1001314686576373842-1001314686576373846', kind: 'gc', channel_id: '1001314686576373846', guild_id: '1001314686576373842' },
  users: ['111', '222'],
};
const INSTANCE_NOT_FOUND = { message: '404: Not Found', code: 0 };
const VOICE_STATE = {
  guild_id: '1001314686576373842',
  channel_id: '1001314686576373846',
  user_id: '111',
  session_id: 'abc',
  deaf: false,
  mute: false,
  self_deaf: false,
  self_mute: true,
  self_video: false,
  suppress: false,
  request_to_speak_timestamp: null,
};

function bot(respond: Parameters<typeof fakeFetch>[0], c = clock()) {
  const { fetch, calls } = fakeFetch(respond);
  const sleeps: number[] = [];
  const api = createDiscordBot({
    applicationId: '1552149581297488023',
    botToken: 'bot-token',
    fetch,
    now: c.now,
    sleep: async (ms) => {
      sleeps.push(ms);
    },
  });
  return { api, calls, sleeps, clock: c };
}

async function kindOf(p: Promise<unknown>): Promise<string> {
  try {
    await p;
  } catch (e) {
    if (e instanceof DiscordError) return e.kind;
    throw e;
  }
  return 'resolveu';
}

describe('getActivityInstance', () => {
  it('consulta a instância com o token do bot e devolve local e participantes', async () => {
    const { api, calls } = bot(() => json(200, INSTANCE));
    expect(await api.getActivityInstance(INSTANCE.instance_id)).toEqual({
      instanceId: INSTANCE.instance_id,
      guildId: '1001314686576373842',
      channelId: '1001314686576373846',
      userIds: ['111', '222'],
    });
    expect(calls[0]!.url).toBe(
      `https://discord.com/api/v10/applications/1552149581297488023/activity-instances/${INSTANCE.instance_id}`,
    );
    expect(calls[0]!.headers.get('authorization')).toBe('Bot bot-token');
  });

  // Corpos de erro reais, capturados da API em 2026-09-23.
  it('instância encerrada (404, code 0) → null', async () => {
    const { api } = bot(() => json(404, INSTANCE_NOT_FOUND));
    expect(await api.getActivityInstance('i-velha')).toBeNull();
  });

  it('instanceId em formato inválido (400, code 50220) → null, não erro', async () => {
    const { api } = bot(() => json(400, { message: 'Activity location is invalid', code: 50220 }));
    expect(await api.getActivityInstance('lixo-vindo-do-cliente')).toBeNull();
  });

  it('outro 400 continua sendo erro', async () => {
    const { api } = bot(() => json(400, { message: 'Invalid Form Body', code: 50035 }));
    expect(await kindOf(api.getActivityInstance('i'))).toBe('rejected');
  });

  it('escapa o instanceId no caminho', async () => {
    const { api, calls } = bot(() => json(404, INSTANCE_NOT_FOUND));
    await api.getActivityInstance('a/../../users/@me');
    expect(calls[0]!.url).toBe(
      'https://discord.com/api/v10/applications/1552149581297488023/activity-instances/a%2F..%2F..%2Fusers%2F%40me',
    );
  });

  it('reaproveita a resposta por 10 s e consulta de novo depois', async () => {
    const { api, calls, clock: c } = bot(() => json(200, INSTANCE));
    await api.getActivityInstance(INSTANCE.instance_id);
    c.advance(9_999);
    await api.getActivityInstance(INSTANCE.instance_id);
    expect(calls).toHaveLength(1);
    c.advance(1);
    await api.getActivityInstance(INSTANCE.instance_id);
    expect(calls).toHaveLength(2);
  });

  it('não guarda o 404: quem acabou de abrir a Activity não fica barrado', async () => {
    const { api, calls } = bot((_c, n) => (n === 1 ? json(404, INSTANCE_NOT_FOUND) : json(200, INSTANCE)));
    expect(await api.getActivityInstance(INSTANCE.instance_id)).toBeNull();
    expect(await api.getActivityInstance(INSTANCE.instance_id)).not.toBeNull();
    expect(calls).toHaveLength(2);
  });
});

describe('getVoiceChannel', () => {
  it('devolve o canal de voz em que o usuário está', async () => {
    const { api, calls } = bot(() => json(200, VOICE_STATE));
    expect(await api.getVoiceChannel('1001314686576373842', '111')).toBe('1001314686576373846');
    expect(calls[0]!.url).toBe('https://discord.com/api/v10/guilds/1001314686576373842/voice-states/111');
    expect(calls[0]!.headers.get('authorization')).toBe('Bot bot-token');
  });

  it('fora de call (404 Unknown Voice State) → null, sem guardar em cache', async () => {
    const { api, calls } = bot((_c, n) => (n === 1 ? json(404, { message: 'Unknown Voice State', code: 10065 }) : json(200, VOICE_STATE)));
    expect(await api.getVoiceChannel('1001314686576373842', '111')).toBeNull();
    expect(await api.getVoiceChannel('1001314686576373842', '111')).toBe('1001314686576373846');
    expect(calls).toHaveLength(2);
  });

  it('bot fora do servidor (404 Unknown Guild) é erro de configuração, não "fora de call"', async () => {
    const { api } = bot(() => json(404, { message: 'Unknown Guild', code: 10004 }));
    const error = await api.getVoiceChannel('1001314686576373842', '111').catch((e) => e);
    expect(error).toBeInstanceOf(DiscordError);
    expect(error.kind).toBe('rejected');
    expect(error.message).toContain('Unknown Guild');
  });

  it('reaproveita a resposta positiva por 30 s', async () => {
    const { api, calls, clock: c } = bot(() => json(200, VOICE_STATE));
    await api.getVoiceChannel('1001314686576373842', '111');
    c.advance(29_999);
    await api.getVoiceChannel('1001314686576373842', '111');
    expect(calls).toHaveLength(1);
    c.advance(1);
    await api.getVoiceChannel('1001314686576373842', '111');
    expect(calls).toHaveLength(2);
  });
});

describe('limite de requisições (429)', () => {
  it('espera o retry_after pedido e tenta de novo uma vez', async () => {
    const { api, calls, sleeps } = bot((_c, n) => (n === 1 ? json(429, { retry_after: 0.5, global: false }) : json(200, INSTANCE)));
    expect(await api.getActivityInstance(INSTANCE.instance_id)).not.toBeNull();
    expect(sleeps).toEqual([500]);
    expect(calls).toHaveLength(2);
  });

  it('desiste sem esperar se o retry_after passar de 5 s', async () => {
    const { api, calls, sleeps } = bot(() => json(429, { retry_after: 30, global: true }));
    expect(await kindOf(api.getActivityInstance('i'))).toBe('unavailable');
    expect(sleeps).toEqual([]);
    expect(calls).toHaveLength(1);
  });

  it('dois 429 seguidos → unavailable', async () => {
    const { api, calls } = bot(() => json(429, { retry_after: 0.2 }));
    expect(await kindOf(api.getActivityInstance('i'))).toBe('unavailable');
    expect(calls).toHaveLength(2);
  });
});

it('token do bot inválido (401) → rejected', async () => {
  const { api } = bot(() => json(401, { message: '401: Unauthorized', code: 0 }));
  expect(await kindOf(api.getVoiceChannel('g', 'u'))).toBe('rejected');
});
