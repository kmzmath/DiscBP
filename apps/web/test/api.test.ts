import { describe, expect, it } from 'vitest';
import { ApiError } from '../src/net/api.ts';

describe('ApiError.fatal', () => {
  it.each([
    [403, 'guild_not_allowed', true],
    [403, 'not_in_instance', true],
    [401, 'unauthorized', true],
    [500, 'bot_misconfigured', true],
    [503, 'bot_not_configured', true],
    [404, 'http_404', true],
    // Tentar de novo resolve:
    [502, 'discord_unavailable', false],
    [530, 'http_530', false], // túnel sem o servidor (PC desligado, npm start parado)
    [502, 'http_502', false],
    [500, 'http_500', false], // 500 sem código nosso: veio de um proxy no caminho
  ])('%i %s → fatal=%s', (status, code, fatal) => {
    expect(new ApiError(status, code).fatal).toBe(fatal);
  });

  it('mensagem em português para códigos conhecidos', () => {
    expect(new ApiError(403, 'guild_not_allowed').message).toBe('Este servidor do Discord não está liberado no Telão.');
  });
});
