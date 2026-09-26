import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { type DiscordBot, DiscordError } from '../src/discord.ts';
import { Rooms } from '../src/rooms.ts';
import { startVoiceWatch } from '../src/voice-watch.ts';
import { fakePeer } from './helpers/peers.ts';

const GUILD = '1151943113036812308';
const CHANNEL = '1151943117004611637';
const ROOM = `${GUILD}:${CHANNEL}`;
const TX_ID = '1086787922646270032';

/** Bot falso cuja resposta de voice state o teste troca a qualquer momento. */
function fakeBot() {
  let answer: string | null | DiscordError = CHANNEL;
  const asked: Array<[string, string]> = [];
  const bot: DiscordBot = {
    async getActivityInstance() {
      throw new Error('não usado');
    },
    async getVoiceChannel(guildId, userId) {
      asked.push([guildId, userId]);
      if (answer instanceof DiscordError) throw answer;
      return answer;
    },
  };
  return { bot, asked, answer: (a: string | null | DiscordError) => (answer = a) };
}

function scene(roomId = ROOM) {
  const rooms = new Rooms();
  const viewer = fakePeer('v', 'Ana');
  const tx = fakePeer(TX_ID, 'Tx', 'broadcaster');
  rooms.join(roomId, viewer);
  rooms.join(roomId, tx);
  const fake = fakeBot();
  const stop = startVoiceWatch({ rooms, bot: fake.bot, intervalMs: 60_000, log: { warn: () => {}, error: () => {} } });
  return { rooms, viewer, tx, ...fake, stop };
}

/** Avança o relógio e deixa as promessas do bot resolverem. */
async function advance(ms: number) {
  await vi.advanceTimersByTimeAsync(ms);
}

beforeEach(() => vi.useFakeTimers());
afterEach(() => vi.useRealTimers());

describe('voice watch (transmissor precisa continuar na call)', () => {
  it('confere a cada 60 s, e só o transmissor', async () => {
    const s = scene();
    await advance(59_999);
    expect(s.asked).toEqual([]);
    await advance(1);
    expect(s.asked).toEqual([[GUILD, TX_ID]]);
    await advance(60_000);
    expect(s.asked).toHaveLength(2);
    s.stop();
  });

  it('continuando na call, nada acontece', async () => {
    const s = scene();
    await advance(60_000);
    expect(s.viewer.of('ended')).toEqual([]);
    expect(s.tx.closed).toEqual([]);
    s.stop();
  });

  it.each([
    ['saiu da call', null],
    ['foi para outro canal de voz', '999999999999999999'],
  ])('%s → encerra com "left-voice" e explica ao transmissor', async (_name, channel) => {
    const s = scene();
    s.answer(channel);
    await advance(60_000);
    expect(s.viewer.of('ended')).toEqual([{ t: 'ended', slot: 0, reason: 'left-voice' }]);
    expect(s.viewer.lastRoom()?.broadcasters).toEqual([]);
    expect(s.tx.of('error')).toEqual([
      { t: 'error', code: 'left-voice', message: 'Você saiu do canal de voz da call: a transmissão foi encerrada.' },
    ]);
    expect(s.tx.closed).toEqual([{ code: 4003, reason: 'left-voice' }]);
    s.stop();
  });

  it.each([
    ['Discord fora do ar', new DiscordError('unavailable', 'x')],
    ['bot recusado (configuração)', new DiscordError('rejected', 'Unknown Guild')],
  ])('%s → não derruba ninguém', async (_name, error) => {
    const s = scene();
    s.answer(error);
    await advance(60_000);
    expect(s.tx.closed).toEqual([]);
    expect(s.viewer.of('ended')).toEqual([]);
    s.stop();
  });

  it('sala de dev (sem Discord) não é conferida', async () => {
    const s = scene('dev:local');
    await advance(120_000);
    expect(s.asked).toEqual([]);
    s.stop();
  });

  it('stop() para as conferências', async () => {
    const s = scene();
    s.stop();
    await advance(180_000);
    expect(s.asked).toEqual([]);
  });
});
