// Login e entrada na sala. Plano, seção 5 (passos 1–8).
import type { DiscordSDK } from '@discord/embedded-app-sdk';
import type { PublicUser } from '@telao/protocol';
import { ApiError, postJson } from '../net/api.ts';
import { FatalError } from '../net/room-socket.ts';
import { withTimeout } from '../net/timeout.ts';

export interface Login {
  user: PublicUser;
  /** Sessão para as chamadas HTTP autenticadas (compartilhar tela). */
  session: string;
  /** Pede um passe novo para o WebSocket (chamado a cada reconexão). */
  getPass(): Promise<string>;
  /** Presente só dentro do Discord (openExternalLink etc.). */
  sdk: DiscordSDK | null;
}

interface AuthResponse {
  session: string;
  user: PublicUser;
}

function joiner(session: string, instanceId: string) {
  const beganAt = Date.now();
  return async () => {
    try {
      const { pass } = await postJson<{ roomId: string; pass: string }>('/api/rooms/join', { instanceId }, session);
      return pass;
    } catch (e) {
      // A lista da instância tem cache de 10 s e pode ainda não conter quem acabou de entrar.
      // Repetir continua exigindo validação no servidor; não concede acesso por conta própria.
      if (e instanceof ApiError && e.code === 'not_in_instance' && Date.now() - beganAt < 30_000) {
        throw new Error('Aguardando o Discord confirmar sua entrada na atividade…');
      }
      // Sem permissão, sessão vencida ou servidor mal configurado: repetir não resolve.
      if (e instanceof ApiError && e.fatal) throw new FatalError(e.message);
      throw e;
    }
  };
}

export async function loginWithDiscord(progress: (text: string) => void): Promise<Login> {
  const clientId = import.meta.env.VITE_DISCORD_CLIENT_ID as string | undefined;
  if (!clientId) throw new Error('VITE_DISCORD_CLIENT_ID vazio no .env: preencha e rode o build de novo.');
  const { DiscordSDK } = await withTimeout(import('@discord/embedded-app-sdk'), 15_000, 'Não foi possível carregar a integração com o Discord. Tente novamente.');
  const sdk = new DiscordSDK(clientId);

  progress('Conectando ao Discord…');
  await withTimeout(sdk.ready(), 15_000, 'O Discord não concluiu a conexão com a Activity. Clique em Tentar de novo.');

  progress('Pedindo autorização…');
  const { code } = await withTimeout(sdk.commands.authorize({
    client_id: clientId,
    response_type: 'code',
    state: '',
    prompt: 'none',
    scope: ['identify'],
  }), 60_000, 'A autorização do Discord demorou demais. Clique em Tentar de novo.');

  progress('Entrando…');
  const auth = await postJson<AuthResponse & { access_token: string }>('/api/auth/activity', { code });
  await withTimeout(sdk.commands.authenticate({ access_token: auth.access_token }), 15_000, 'O Discord não concluiu a autenticação. Clique em Tentar de novo.');

  return { user: auth.user, session: auth.session, getPass: joiner(auth.session, sdk.instanceId), sdk };
}

/** Só funciona com DEV_AUTH=1 e abrindo pelo próprio PC (http://localhost:8787). */
export async function loginDev(name: string): Promise<Login> {
  const auth = await postJson<AuthResponse>('/api/auth/dev', { name });
  return { user: auth.user, session: auth.session, getPass: joiner(auth.session, 'dev'), sdk: null };
}
