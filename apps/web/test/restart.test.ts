// T16: reiniciar o servidor no meio da transmissão; transmissor e espectador precisam voltar sozinhos.
// Os dois lados usam o RoomSocket real e imitam o que o Worker e a Activity fazem nas mensagens.
import type { AddressInfo } from 'node:net';
import { decodeHeader, encodePacket, Kind, type MediaHeader, type VideoConfig } from '@telao/protocol';
import type { FastifyInstance } from 'fastify';
import { afterEach, expect, it } from 'vitest';
import { buildApp } from '../../server/src/app.ts';
import { loadConfig } from '../../server/src/config.ts';
import { createTokens } from '../../server/src/tokens.ts';
import { RoomSocket } from '../src/net/room-socket.ts';

const SECRET = 'segredo-de-teste-com-pelo-menos-32-bytes!!';
const tokens = createTokens(SECRET);
const ROOM = 'g:c';
const TX = { id: 'tx', name: 'Tx', avatar: null };
const VIEWER = { id: 'v', name: 'Ana', avatar: null };
const VIDEO: VideoConfig = { codec: 'avc1.4d0028', width: 1920, height: 1080, fps: 30, bitrate: 4_500_000 };

let app: FastifyInstance | null = null;
const cleanups: Array<() => void> = [];
afterEach(async () => {
  cleanups.splice(0).forEach((c) => c());
  await app?.close();
  app = null;
});

async function startServer(port = 0): Promise<number> {
  app = await buildApp({ ...loadConfig({}), sessionSecret: SECRET });
  await app.listen({ port, host: '127.0.0.1' });
  return (app.server.address() as AddressInfo).port;
}

async function until(cond: () => boolean, timeoutMs = 5000): Promise<number> {
  const t0 = Date.now();
  while (!cond()) {
    if (Date.now() - t0 > timeoutMs) throw new Error('condição não aconteceu a tempo');
    await new Promise((r) => setTimeout(r, 10));
  }
  return Date.now() - t0;
}

it('reiniciar o servidor no meio da transmissão: os dois lados voltam sozinhos, começando por um keyframe', async () => {
  const port = await startServer();
  const url = `ws://127.0.0.1:${port}/ws`;

  // Transmissor, como o Worker: a cada welcome reenvia a config e manda keyframe; atende key-request.
  let keyPending = true;
  let seq = 0;
  const tx = new RoomSocket({
    url,
    getPass: async () => tokens.issuePass(TX, ROOM, 'broadcaster'),
    backoffMs: () => 100,
    onMessage: (m) => {
      if (m.t === 'welcome') {
        tx.send({ t: 'config', epoch: 1, video: VIDEO });
        keyPending = true;
      } else if (m.t === 'key-request') keyPending = true;
    },
  });
  const sender = setInterval(() => {
    const key = keyPending;
    keyPending = false;
    tx.sendBinary(
      encodePacket({ kind: Kind.Video, key, slot: 0, epoch: 1, seq: seq++, ptsUs: seq * 33_333, captureMs: 0 }, new Uint8Array(500)) as Uint8Array<ArrayBuffer>,
    );
  }, 20);

  // Espectador, como a Activity: pede para assistir ao ver um transmissor; conexão nova zera o "assistindo".
  let watching = false;
  const received: MediaHeader[] = [];
  const viewer = new RoomSocket({
    url,
    getPass: async () => tokens.issuePass(VIEWER, ROOM, 'viewer'),
    backoffMs: () => 100,
    onMessage: (m) => {
      if (m.t === 'welcome') watching = false;
      if (m.t === 'room' && m.broadcasters.length && !watching) {
        watching = true;
        viewer.send({ t: 'watch', slot: 0 });
      }
    },
    onBinary: (data) => received.push(decodeHeader(new Uint8Array(data))),
  });
  cleanups.push(() => clearInterval(sender), () => tx.stop(), () => viewer.stop());
  tx.start();
  viewer.start();

  await until(() => received.length >= 10);
  expect(received[0]!.key).toBe(true);

  // Reinício: o estado em memória some; os clientes precisam reconectar e remontar tudo.
  await app!.close();
  app = null;
  const before = received.length;
  await new Promise((r) => setTimeout(r, 200));
  await startServer(port);

  const recoveryMs = await until(() => received.length >= before + 10);
  expect(recoveryMs).toBeLessThan(5_000);
  expect(received[before]!.key).toBe(true);
}, 15_000);
