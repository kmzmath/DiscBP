// Espectador de diagnóstico: entra numa sala, pede para assistir e mostra o que chega por segundo.
// Só roda no PC do servidor (assina o passe com o SESSION_SECRET do .env).
// Uso: node --import tsx scripts/probe-viewer.ts [--url ws://localhost:8787/ws] [--room dev:local] [--seconds 15]
import { existsSync } from 'node:fs';
import { decodeHeader, elapsedMs, Kind, type ServerMessage } from '@telao/protocol';
import WebSocket from 'ws';
import { createTokens } from '../apps/server/src/tokens.ts';

const root = new URL('..', import.meta.url);
if (existsSync(new URL('.env', root))) process.loadEnvFile(new URL('.env', root));
const arg = (name: string, fallback: string) => {
  const i = process.argv.indexOf(`--${name}`);
  return i > 0 ? process.argv[i + 1]! : fallback;
};
const url = arg('url', `ws://localhost:${process.env.PORT || 8787}/ws`);
const roomId = arg('room', 'dev:local');
const seconds = Number(arg('seconds', '15'));
const secret = process.env.SESSION_SECRET;
if (!secret) throw new Error('SESSION_SECRET vazio no .env');

const pass = createTokens(secret).issuePass({ id: 'probe', name: 'probe', avatar: null }, roomId, 'viewer');
const ws = new WebSocket(url);
let second = { packets: 0, bytes: 0, keys: 0, latency: [] as number[] };
let totals = { packets: 0, keys: 0, firstWasKey: null as boolean | null, gaps: 0 };
let lastSeq: number | null = null;

ws.on('open', () => ws.send(JSON.stringify({ t: 'hello', v: 1, pass })));
ws.on('message', (data: Buffer, isBinary) => {
  if (!isBinary) {
    const msg = JSON.parse(data.toString()) as ServerMessage;
    if (msg.t === 'room') {
      const b = msg.broadcasters[0];
      console.log(`sala: ${msg.viewers.length} espectador(es); transmissor: ${b ? `${b.user.name} ${b.config ? JSON.stringify(b.config) : '(sem config)'}` : 'ninguém'}`);
      if (b) ws.send(JSON.stringify({ t: 'watch', slot: 0 }));
    } else if (msg.t === 'config') console.log('config:', JSON.stringify(msg));
    else if (msg.t !== 'welcome' && msg.t !== 'pong') console.log('mensagem:', JSON.stringify(msg));
    return;
  }
  const h = decodeHeader(data);
  if (h.kind !== Kind.Video) return;
  totals.firstWasKey ??= h.key;
  if (lastSeq !== null && h.seq !== ((lastSeq + 1) >>> 0)) totals.gaps++;
  lastSeq = h.seq;
  second.packets++;
  second.bytes += data.length;
  if (h.key) second.keys++;
  second.latency.push(elapsedMs(h.captureMs, Date.now()));
});
ws.on('close', (code) => console.log(`conexão fechada (${code})`));

const tick = setInterval(() => {
  const lat = second.latency.sort((a, b) => a - b);
  const med = lat.length ? lat[Math.floor(lat.length / 2)] : null;
  console.log(
    `${second.packets} quadros/s · ${((second.bytes * 8) / 1e6).toFixed(2)} Mbps · keyframes ${second.keys}` +
      (med !== null ? ` · atraso captura→aqui (mediana) ${med} ms` : ''),
  );
  totals.packets += second.packets;
  totals.keys += second.keys;
  second = { packets: 0, bytes: 0, keys: 0, latency: [] };
  ws.send(JSON.stringify({ t: 'ping', c: Date.now() }));
}, 1000);

setTimeout(() => {
  clearInterval(tick);
  console.log(`total: ${totals.packets} quadros, ${totals.keys} keyframes, primeiro era keyframe: ${totals.firstWasKey}, buracos de seq: ${totals.gaps}`);
  ws.close();
}, seconds * 1000);
