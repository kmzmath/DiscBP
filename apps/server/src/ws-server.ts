// Endpoint /ws: autenticação por `hello`, ping/pong, derrubada de conexões mortas e ponte para Rooms
// (mensagens de controle e relay dos pacotes binários de mídia).
import { randomUUID } from 'node:crypto';
import type { IncomingMessage } from 'node:http';
import type { FastifyBaseLogger } from 'fastify';
import {
  CloseCode,
  DEAD_AFTER_MS,
  MAX_PACKET_BYTES,
  parseClientMessage,
  type ServerMessage,
} from '@telao/protocol';
import { WebSocket, WebSocketServer } from 'ws';
import type { UpgradeHandler } from './app.ts';
import type { Peer, Rooms } from './rooms.ts';
import type { Tokens } from './tokens.ts';

const HELLO_TIMEOUT_MS = 5_000;
const LOCALHOST_ORIGIN = /^http:\/\/(localhost|127\.0\.0\.1|\[::1\])(:\d+)?$/;

export interface WsTiming {
  helloTimeoutMs?: number;
  deadAfterMs?: number;
}

export interface WsDeps {
  tokens: Tokens;
  rooms: Rooms;
  log: FastifyBaseLogger;
  /** Origens de navegador aceitas além do localhost (Activity e página de transmissão). */
  allowedOrigins: string[];
  timing?: WsTiming;
}

/**
 * O passe no `hello` é o que autentica; a origem é defesa extra contra outro site abrir o WS no navegador de alguém.
 * Clientes sem Origin (scripts, testes) passam, e mesmo assim precisam do passe.
 */
function originAllowed(origin: string | undefined, allowed: string[]): boolean {
  return origin === undefined || allowed.includes(origin) || LOCALHOST_ORIGIN.test(origin);
}

export function createWsServer(deps: WsDeps): { handleUpgrade: UpgradeHandler; close(): void } {
  const helloTimeoutMs = deps.timing?.helloTimeoutMs ?? HELLO_TIMEOUT_MS;
  const deadAfterMs = deps.timing?.deadAfterMs ?? DEAD_AFTER_MS;
  const wss = new WebSocketServer({ noServer: true, perMessageDeflate: false, maxPayload: MAX_PACKET_BYTES });

  function onConnection(ws: WebSocket): void {
    let peer: Peer | null = null;
    const helloTimer = setTimeout(() => ws.close(CloseCode.AuthFailed, 'hello timeout'), helloTimeoutMs);
    // Qualquer mensagem (inclusive o ping de 15 s do cliente) mantém a conexão viva.
    const deadTimer = setTimeout(() => ws.close(CloseCode.Timeout, 'timeout'), deadAfterMs);

    ws.on('message', (data, isBinary) => {
      deadTimer.refresh();
      if (isBinary) {
        if (!peer) ws.close(CloseCode.AuthFailed, 'hello expected');
        // Sem binaryType definido, o ws entrega um Buffer (um Uint8Array); o relay reenvia o mesmo Buffer a todos.
        else deps.rooms.onMedia(peer, data as Buffer);
        return;
      }

      let msg;
      try {
        msg = parseClientMessage(data.toString());
      } catch {
        ws.close(CloseCode.ProtocolError, 'protocol');
        return;
      }

      if (!peer) {
        const claims = msg.t === 'hello' ? deps.tokens.verifyPass(msg.pass) : null;
        if (!claims) {
          ws.close(CloseCode.AuthFailed, 'auth');
          return;
        }
        clearTimeout(helloTimer);
        const send = (m: ServerMessage) => {
          if (ws.readyState === WebSocket.OPEN) ws.send(JSON.stringify(m));
        };
        peer = {
          connId: randomUUID(),
          user: { id: claims.uid, name: claims.name, avatar: claims.avatar },
          role: claims.role,
          send,
          sendBinary: (bytes) => {
            if (ws.readyState === WebSocket.OPEN) ws.send(bytes, { binary: true });
          },
          get bufferedAmount() {
            return ws.bufferedAmount;
          },
          close: (code, reason) => ws.close(code, reason),
        };
        send({ t: 'welcome', role: claims.role, roomId: claims.roomId, you: peer.user, serverMs: Date.now() });
        deps.rooms.join(claims.roomId, peer);
        return;
      }

      if (msg.t === 'ping') peer.send({ t: 'pong', c: msg.c, s: Date.now() });
      else if (msg.t !== 'hello') deps.rooms.onControl(peer, msg);
    });

    ws.on('close', () => {
      clearTimeout(helloTimer);
      clearTimeout(deadTimer);
      if (peer) deps.rooms.leave(peer);
    });
    ws.on('error', (err) => deps.log.warn({ err: err.message }, 'erro no WebSocket'));
  }

  return {
    handleUpgrade(req: IncomingMessage, socket, head) {
      if (!originAllowed(req.headers.origin, deps.allowedOrigins)) {
        deps.log.warn({ origin: req.headers.origin }, 'WS recusado: origem desconhecida');
        socket.end('HTTP/1.1 403 Forbidden\r\nConnection: close\r\n\r\n');
        return;
      }
      wss.handleUpgrade(req, socket, head, onConnection);
    },
    close() {
      for (const client of wss.clients) client.terminate();
      wss.close();
    },
  };
}
