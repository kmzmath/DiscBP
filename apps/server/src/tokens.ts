// Tokens assinados (sessão e passe) e tickets de uso único. Plano, seção 5.
import { createHmac, randomBytes, timingSafeEqual } from 'node:crypto';
import { PASS_TTL_MS, type PublicUser, type Role, SESSION_TTL_MS } from '@telao/protocol';

export interface SessionClaims {
  k: 'session';
  uid: string;
  name: string;
  avatar: string | null;
  exp: number;
}

export interface PassClaims {
  k: 'pass';
  uid: string;
  name: string;
  avatar: string | null;
  roomId: string;
  role: Role;
  exp: number;
}

type Claims = SessionClaims | PassClaims;
export type Tokens = ReturnType<typeof createTokens>;

/** Formato: base64url(JSON das claims) + "." + base64url(HMAC-SHA256). */
export function createTokens(secret: string, now: () => number = Date.now) {
  const mac = (body: string) => createHmac('sha256', secret).update(body).digest('base64url');

  function sign(claims: Claims): string {
    const body = Buffer.from(JSON.stringify(claims)).toString('base64url');
    return `${body}.${mac(body)}`;
  }

  function verify<K extends Claims['k']>(token: string, kind: K): Extract<Claims, { k: K }> | null {
    const [body, signature, ...rest] = token.split('.');
    if (!body || !signature || rest.length > 0) return null;
    // Compara o texto, não os bytes decodificados: base64url tem bits de preenchimento que decodificam igual.
    const expected = Buffer.from(mac(body));
    const given = Buffer.from(signature);
    if (given.length !== expected.length || !timingSafeEqual(given, expected)) return null;
    let claims: Claims;
    try {
      claims = JSON.parse(Buffer.from(body, 'base64url').toString('utf8'));
    } catch {
      return null;
    }
    if (claims?.k !== kind || typeof claims.exp !== 'number' || now() >= claims.exp) return null;
    return claims as Extract<Claims, { k: K }>;
  }

  return {
    issueSession(user: PublicUser): string {
      return sign({ k: 'session', uid: user.id, name: user.name, avatar: user.avatar, exp: now() + SESSION_TTL_MS });
    },
    verifySession: (token: string) => verify(token, 'session'),
    /** O passe carrega nome e avatar para o WebSocket montar a lista da sala sem consultar o Discord. */
    issuePass(user: PublicUser, roomId: string, role: Role): string {
      return sign({ k: 'pass', uid: user.id, name: user.name, avatar: user.avatar, roomId, role, exp: now() + PASS_TTL_MS });
    },
    verifyPass: (token: string) => verify(token, 'pass'),
  };
}

/** Tickets aleatórios de uso único, só em memória (levam a identidade da Activity até a aba externa). */
export class TicketStore<T> {
  private readonly entries = new Map<string, { data: T; exp: number }>();

  constructor(
    private readonly ttlMs: number,
    private readonly now: () => number = Date.now,
  ) {}

  issue(data: T): string {
    this.sweep();
    const ticket = randomBytes(32).toString('base64url');
    this.entries.set(ticket, { data, exp: this.now() + this.ttlMs });
    return ticket;
  }

  redeem(ticket: string): T | null {
    const entry = this.entries.get(ticket);
    if (!entry) return null;
    this.entries.delete(ticket);
    return this.now() < entry.exp ? entry.data : null;
  }

  private sweep(): void {
    const t = this.now();
    for (const [ticket, entry] of this.entries) if (t >= entry.exp) this.entries.delete(ticket);
  }
}
