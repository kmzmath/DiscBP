import { afterEach, expect, it, vi } from 'vitest';
import { withTimeout } from '../src/net/timeout.ts';
import { TransientNotice } from '../src/activity/notice.ts';
afterEach(() => vi.useRealTimers());
it('operação que nunca responde termina com erro e não deixa timer', async () => {
  vi.useFakeTimers();
  const promise = withTimeout(new Promise(() => {}), 100, 'Discord não respondeu');
  const check = expect(promise).rejects.toThrow('Discord não respondeu');
  await vi.advanceTimersByTimeAsync(100); await check;
  expect(vi.getTimerCount()).toBe(0);
});
it('operação concluída remove timer e preserva resposta', async () => {
  vi.useFakeTimers();
  await expect(withTimeout(Promise.resolve(42), 100, 'demorou')).resolves.toBe(42);
  expect(vi.getTimerCount()).toBe(0);
});
it('aviso some sozinho; timer antigo não apaga mensagem nova', () => {
  vi.useFakeTimers();
  const show = vi.fn(); const notice = new TransientNotice(show);
  notice.show('primeiro', 100); vi.advanceTimersByTime(50); notice.show('segundo', 100);
  vi.advanceTimersByTime(50); expect(show).toHaveBeenLastCalledWith('segundo');
  vi.advanceTimersByTime(50); expect(show).toHaveBeenLastCalledWith(null);
  notice.show('terceiro'); notice.clear(); expect(vi.getTimerCount()).toBe(0);
});
