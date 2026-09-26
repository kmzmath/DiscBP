import { describe, expect, it } from 'vitest';
import { createTokens, TicketStore } from '../src/tokens.ts';

const SECRET = 'segredo-de-teste-com-pelo-menos-32-bytes!!';
const USER = { id: '123456789012345678', name: 'Matheus', avatar: 'abc123' };
const HOUR = 60 * 60_000;

function clock(start = 1_790_000_000_000) {
  let t = start;
  return { now: () => t, advance: (ms: number) => (t += ms) };
}

const B64URL = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_';

describe('sessão', () => {
  it('volta com o usuário e expira em 12 h', () => {
    const c = clock();
    const tokens = createTokens(SECRET, c.now);
    const claims = tokens.verifySession(tokens.issueSession(USER));
    expect(claims).toEqual({ k: 'session', uid: USER.id, name: 'Matheus', avatar: 'abc123', exp: c.now() + 12 * HOUR });
  });

  it('vale até 1 ms antes de expirar e não vale no instante da expiração', () => {
    const c = clock();
    const tokens = createTokens(SECRET, c.now);
    const token = tokens.issueSession(USER);
    c.advance(12 * HOUR - 1);
    expect(tokens.verifySession(token)).not.toBeNull();
    c.advance(1);
    expect(tokens.verifySession(token)).toBeNull();
  });

  it('é recusada se o payload for adulterado', () => {
    const tokens = createTokens(SECRET);
    const [body, mac] = tokens.issueSession(USER).split('.');
    const forged = Buffer.from(JSON.stringify({ k: 'session', uid: '999', name: 'x', avatar: null, exp: 9e15 })).toString('base64url');
    expect(tokens.verifySession(`${forged}.${mac}`)).toBeNull();
    expect(tokens.verifySession(`${body!.slice(0, -1)}${body!.endsWith('A') ? 'B' : 'A'}.${mac}`)).toBeNull();
  });

  it('é recusada se só os bits de preenchimento do último caractere da assinatura mudarem', () => {
    const tokens = createTokens(SECRET);
    const [body, mac] = tokens.issueSession(USER).split('.');
    // O último caractere de 32 bytes em base64url carrega 2 bits sobrando: trocar o bit mais baixo
    // não muda os bytes decodificados, então só uma comparação do texto pega a adulteração.
    const last = mac!.at(-1)!;
    const twin = B64URL[B64URL.indexOf(last) ^ 1]!;
    expect(Buffer.from(mac!.slice(0, -1) + twin, 'base64url')).toEqual(Buffer.from(mac!, 'base64url'));
    expect(tokens.verifySession(`${body}.${mac!.slice(0, -1)}${twin}`)).toBeNull();
  });

  it('assinada com outro segredo é recusada', () => {
    const other = createTokens('outro-segredo-tambem-com-32-bytes-ou-mais');
    expect(createTokens(SECRET).verifySession(other.issueSession(USER))).toBeNull();
  });

  it.each([[''], ['abc'], ['a.b.c'], ['%%%.%%%'], ['.']])('lixo %j vira null sem lançar', (token) => {
    expect(createTokens(SECRET).verifySession(token)).toBeNull();
  });
});

describe('passe', () => {
  it('volta com usuário (id, nome, avatar), sala e papel e expira em 5 min', () => {
    const c = clock();
    const tokens = createTokens(SECRET, c.now);
    const pass = tokens.issuePass(USER, '1001:2002', 'broadcaster');
    expect(tokens.verifyPass(pass)).toEqual({
      k: 'pass',
      uid: USER.id,
      name: 'Matheus',
      avatar: 'abc123',
      roomId: '1001:2002',
      role: 'broadcaster',
      exp: c.now() + 5 * 60_000,
    });
    c.advance(5 * 60_000);
    expect(tokens.verifyPass(pass)).toBeNull();
  });

  it('não pode ser usado como sessão, nem a sessão como passe', () => {
    const tokens = createTokens(SECRET);
    expect(tokens.verifySession(tokens.issuePass(USER, 'sala', 'viewer'))).toBeNull();
    expect(tokens.verifyPass(tokens.issueSession(USER))).toBeNull();
  });
});

describe('TicketStore', () => {
  it('entrega os dados uma vez só', () => {
    const store = new TicketStore<{ uid: string }>(60_000);
    const ticket = store.issue({ uid: 'a' });
    expect(store.redeem(ticket)).toEqual({ uid: 'a' });
    expect(store.redeem(ticket)).toBeNull();
  });

  it('ticket desconhecido é null', () => {
    expect(new TicketStore(60_000).redeem('nao-existe')).toBeNull();
  });

  it('expira no TTL', () => {
    const c = clock();
    const store = new TicketStore<string>(60_000, c.now);
    const early = store.issue('x');
    const late = store.issue('y');
    c.advance(59_999);
    expect(store.redeem(early)).toBe('x');
    c.advance(1);
    expect(store.redeem(late)).toBeNull();
  });

  it('gera tickets distintos com 256 bits aleatórios', () => {
    const store = new TicketStore<number>(60_000);
    const a = store.issue(1);
    const b = store.issue(2);
    expect(a).not.toBe(b);
    expect(Buffer.from(a, 'base64url')).toHaveLength(32);
  });
});
