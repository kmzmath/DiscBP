// Sobe um Cloudflare Quick Tunnel, descobre a URL pública e inicia o servidor com PUBLIC_URL.
// O túnel fica de pé enquanto o servidor reinicia (queda ou "r" + Enter): a URL só muda se ESTE script reiniciar.
// Uso: npm start  (faz o build antes)  ou  node scripts/tunnel.mjs
import { spawn, spawnSync } from 'node:child_process';
import { existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('..', import.meta.url));
if (existsSync(`${root}.env`)) process.loadEnvFile(`${root}.env`);

const PORT = Number(process.env.PORT || 8787);
const METRICS = `127.0.0.1:${process.env.TUNNEL_METRICS_PORT || 20241}`;
const HOSTNAME_RE = /https:\/\/([a-z0-9-]+\.trycloudflare\.com)/;

function fail(message) {
  console.error(`\n✗ ${message}\n`);
  process.exit(1);
}

if (spawnSync('cloudflared', ['--version'], { stdio: 'ignore', shell: false }).error) {
  fail(
    'cloudflared não encontrado no PATH.\n  Instale com:  winget install --id Cloudflare.cloudflared\n  Depois feche e abra o terminal de novo.',
  );
}

const children = [];
let shuttingDown = false;
function shutdown(code = 0) {
  shuttingDown = true;
  for (const child of children) if (child.exitCode === null) child.kill();
  process.exit(code);
}
process.on('SIGINT', () => shutdown(0));
process.on('SIGTERM', () => shutdown(0));

const tunnel = spawn(
  'cloudflared',
  ['tunnel', '--no-autoupdate', '--metrics', METRICS, '--url', `http://localhost:${PORT}`],
  { stdio: ['ignore', 'pipe', 'pipe'] },
);
children.push(tunnel);
tunnel.on('exit', (code) => {
  console.error(`\n✗ cloudflared saiu (código ${code}). Encerrando.`);
  shutdown(1);
});

/** Descobre o hostname pelo endpoint de métricas; a saída do cloudflared é o plano B. */
const hostname = await new Promise((resolve, reject) => {
  const onOutput = (chunk) => {
    const match = HOSTNAME_RE.exec(chunk.toString());
    if (match) resolve(match[1]);
  };
  tunnel.stdout.on('data', onOutput);
  tunnel.stderr.on('data', onOutput);

  const deadline = Date.now() + 60_000;
  const poll = async () => {
    try {
      const res = await fetch(`http://${METRICS}/quicktunnel`);
      const { hostname } = await res.json();
      if (hostname) return resolve(hostname);
    } catch {
      /* métricas ainda não subiram */
    }
    if (Date.now() > deadline) reject(new Error('túnel não ficou pronto em 60 s'));
    else setTimeout(poll, 500);
  };
  poll();
}).catch((e) => fail(e.message));

const publicUrl = `https://${hostname}`;
spawnSync('clip', { input: hostname, shell: true });

console.log(`
┌──────────────────────────────────────────────────────────────────────┐
  Túnel pronto: ${publicUrl}

  Developer Portal → Activities → URL Mappings → PREFIX "/" → TARGET:
      ${hostname}
  (já copiado para a área de transferência)

  A URL muda toda vez que este script reinicia.
  Atualizar o código SEM trocar a URL: digite  r  e Enter.   Sair: Ctrl+C.
└──────────────────────────────────────────────────────────────────────┘
`);

let server = null;
let restarting = false;
let crashes = [];

function startServer() {
  // stdin fica com este script (para ler o "r"); a saída do servidor aparece aqui mesmo.
  server = spawn(process.execPath, ['--import', 'tsx', 'apps/server/src/main.ts'], {
    cwd: root,
    stdio: ['ignore', 'inherit', 'inherit'],
    env: { ...process.env, PUBLIC_URL: publicUrl, PORT: String(PORT) },
  });
  children.push(server);
  server.on('exit', (code, signal) => {
    children.splice(children.indexOf(server), 1);
    if (shuttingDown) return;
    if (restarting) {
      restarting = false;
      startServer();
      return;
    }
    if (code === 0) return shutdown(0); // encerrado de propósito (Ctrl+C)
    // Caiu sozinho: volta com a mesma URL; os clientes reconectam sozinhos.
    const now = Date.now();
    crashes = [...crashes.filter((t) => now - t < 60_000), now];
    if (crashes.length > 5) {
      console.error('\n✗ O servidor caiu mais de 5 vezes em 1 minuto. Encerrando.');
      return shutdown(1);
    }
    console.error(`\n⚠ O servidor parou (${code ?? signal}). Reiniciando em 1 s, com a mesma URL…`);
    setTimeout(startServer, 1000);
  });
}

/** Build do web + reinício do servidor, mantendo o túnel (e a URL). */
function restartWithBuild() {
  if (restarting || !server) return;
  console.log('\n↻ Build do web e reinício do servidor (a URL continua a mesma)…');
  const build = spawnSync('npm', ['run', 'build'], { cwd: root, stdio: 'inherit', shell: true });
  if (build.status !== 0) {
    console.error('✗ O build falhou; o servidor atual continua rodando.');
    return;
  }
  restarting = true;
  server.kill();
}

process.stdin.setEncoding('utf8');
process.stdin.on('data', (input) => {
  const cmd = input.trim().toLowerCase();
  if (cmd === 'r') restartWithBuild();
});

startServer();
