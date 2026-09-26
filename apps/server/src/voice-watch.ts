// Confere periodicamente, pelo bot, se quem transmite continua no canal de voz da sala (plano, seção 5, passo 14).
// Evita a aba esquecida transmitindo depois que a pessoa saiu da call.
import { DiscordError, type DiscordBot } from './discord.ts';
import type { Rooms } from './rooms.ts';

const ROOM_ID = /^(\d{5,25}):(\d{5,25})$/;
export const LEFT_VOICE_MESSAGE = 'Você saiu do canal de voz da call: a transmissão foi encerrada.';

export interface VoiceWatchDeps {
  rooms: Rooms;
  bot: DiscordBot;
  intervalMs: number;
  log: { warn(obj: object, msg: string): void; error(obj: object, msg: string): void };
}

/** Começa as conferências; devolve a função que para. */
export function startVoiceWatch(deps: VoiceWatchDeps): () => void {
  let running = false;

  async function check(): Promise<void> {
    if (running) return; // conferência anterior ainda esperando o Discord
    running = true;
    try {
      for (const { roomId, userId } of deps.rooms.activeBroadcasts()) {
        const match = ROOM_ID.exec(roomId);
        if (!match) continue; // sala de dev: não há canal de voz
        const [, guildId, channelId] = match as unknown as [string, string, string];
        let channel: string | null;
        try {
          channel = await deps.bot.getVoiceChannel(guildId, userId);
        } catch (e) {
          if (!(e instanceof DiscordError)) throw e;
          // Na dúvida, não derruba ninguém: tenta de novo na próxima rodada.
          if (e.kind === 'rejected') deps.log.error({ err: e.message }, 'voice watch: bot recusado pelo Discord');
          else deps.log.warn({ err: e.message }, 'voice watch: Discord não respondeu');
          continue;
        }
        if (channel !== channelId) {
          deps.log.warn({ roomId, userId }, 'transmissor saiu do canal de voz: encerrando');
          deps.rooms.kickBroadcaster(roomId, userId, 'left-voice', LEFT_VOICE_MESSAGE);
        }
      }
    } finally {
      running = false;
    }
  }

  const timer = setInterval(() => void check(), deps.intervalMs);
  return () => clearInterval(timer);
}
