import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { ApiError } from '../src/net/api.ts';
import { FatalError } from '../src/net/room-socket.ts';
import { loginWithDiscord } from '../src/activity/login.ts';
const mocks = vi.hoisted(() => ({ ready: vi.fn(), post: vi.fn() }));
vi.mock('../src/net/api.ts', async (original) => ({ ...await original<object>(), postJson: mocks.post }));
vi.mock('@discord/embedded-app-sdk', () => ({ DiscordSDK: class {
  instanceId = 'instance'; ready = mocks.ready;
  commands = { authorize: async () => ({ code: 'code' }), authenticate: async () => ({}) };
} }));
beforeEach(() => {
  vi.useFakeTimers(); vi.stubEnv('VITE_DISCORD_CLIENT_ID', 'public-id');
  mocks.ready.mockReset().mockResolvedValue(undefined);
  mocks.post.mockReset().mockResolvedValue({ user: { id: 'v', name: 'Ana', avatar: null }, session: 'session', access_token: 'token' });
});
afterEach(() => { vi.useRealTimers(); vi.unstubAllEnvs(); });
it('SDK que nunca fica pronto retorna erro utilizável em 15 s', async () => {
  mocks.ready.mockImplementation(() => new Promise(() => {}));
  const login = loginWithDiscord(() => {});
  const check = expect(login).rejects.toThrow('não concluiu a conexão');
  await vi.advanceTimersByTimeAsync(15_000); await check;
});
it('entrada ainda ausente da lista do Discord é transitória por até 30 s, sem conceder passe', async () => {
  const login = await loginWithDiscord(() => {});
  mocks.post.mockRejectedValue(new ApiError(403, 'not_in_instance'));
  await expect(login.getPass()).rejects.not.toBeInstanceOf(FatalError);
  await vi.advanceTimersByTimeAsync(30_000);
  await expect(login.getPass()).rejects.toBeInstanceOf(FatalError);
});
it('servidor fora da allowlist continua sendo recusa definitiva desde a primeira tentativa', async () => {
  const login = await loginWithDiscord(() => {});
  mocks.post.mockRejectedValue(new ApiError(403, 'guild_not_allowed'));
  await expect(login.getPass()).rejects.toBeInstanceOf(FatalError);
});
