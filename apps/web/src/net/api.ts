// Chamadas HTTP à API do Telão (/api/*), com os códigos de erro traduzidos para o usuário.

export class ApiError extends Error {
  constructor(
    readonly status: number,
    readonly code: string,
  ) {
    super(API_MESSAGES[code] ?? `Erro ${status} (${code}).`);
  }

  /**
   * Tentar de novo não adianta: recusas do nosso servidor (código conhecido) e qualquer 4xx.
   * 5xx sem código nosso veio do caminho (túnel fora, proxy) e pode se resolver sozinho.
   */
  get fatal(): boolean {
    if (this.code === 'discord_unavailable') return false;
    if (this.code in API_MESSAGES) return true;
    return this.status >= 400 && this.status < 500;
  }
}

const API_MESSAGES: Record<string, string> = {
  unauthorized: 'Sua sessão expirou. Feche e abra o Telão de novo.',
  not_in_instance: 'Não encontrei você nesta Activity. Feche e abra o Telão de novo.',
  guild_not_allowed: 'Este servidor do Discord não está liberado no Telão.',
  bot_not_configured: 'O servidor do Telão está sem o token do bot.',
  bot_misconfigured: 'O bot do Telão não conseguiu consultar o Discord. Ele foi convidado para este servidor?',
  oauth_not_configured: 'O servidor do Telão está sem o Client Secret.',
  discord_rejected: 'O Discord recusou o login. Feche e abra o Telão de novo.',
  discord_unavailable: 'O Discord não respondeu. Tentando de novo…',
  forbidden: 'Sem permissão.',
  not_in_voice: 'Para transmitir, entre no canal de voz desta call.',
  room_busy: 'Esta call já tem quatro transmissões. Aguarde alguém encerrar.',
  ticket_invalid: 'Este link de transmissão já foi usado ou venceu (vale 60 s). Clique em "Compartilhar tela" no Telão de novo.',
  invalid_room: 'Sala inválida.',
  public_url_not_configured: 'O servidor do Telão está sem PUBLIC_URL (rode com npm start).',
};

export async function postJson<T>(path: string, body: unknown, session?: string): Promise<T> {
  const res = await fetch(path, {
    method: 'POST',
    headers: { 'content-type': 'application/json', ...(session ? { authorization: `Bearer ${session}` } : {}) },
    body: JSON.stringify(body),
    signal: AbortSignal.timeout(15_000),
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new ApiError(res.status, typeof data.error === 'string' ? data.error : `http_${res.status}`);
  return data as T;
}
