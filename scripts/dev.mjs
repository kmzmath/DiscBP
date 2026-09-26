// Desenvolvimento: rebuild do web a cada mudança + servidor reiniciando sozinho.
// Não sobe túnel; para testar dentro do Discord, use `npm start` em outro terminal ou rode o túnel à parte.
import { spawn } from 'node:child_process';
import { createRequire } from 'node:module';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('..', import.meta.url));
const require = createRequire(import.meta.url);
// O bin do vite não está em "exports"; resolve pelo package.json.
const viteBin = join(dirname(require.resolve('vite/package.json')), require('vite/package.json').bin.vite);
const tsxCli = require.resolve('tsx/cli');

const procs = [
  spawn(process.execPath, [viteBin, 'build', '--watch'], { cwd: `${root}apps/web`, stdio: 'inherit' }),
  spawn(process.execPath, [tsxCli, 'watch', 'apps/server/src/main.ts'], { cwd: root, stdio: 'inherit' }),
];

const stop = () => {
  for (const p of procs) if (p.exitCode === null) p.kill();
  process.exit(0);
};
process.on('SIGINT', stop);
process.on('SIGTERM', stop);
for (const p of procs) p.on('exit', stop);
