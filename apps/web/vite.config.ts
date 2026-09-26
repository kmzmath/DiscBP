import { fileURLToPath } from 'node:url';
import { defineConfig } from 'vite';

const page = (file: string) => fileURLToPath(new URL(file, import.meta.url));

export default defineConfig({
  root: fileURLToPath(new URL('.', import.meta.url)),
  // VITE_DISCORD_CLIENT_ID vem do .env da raiz; só variáveis VITE_* chegam ao navegador.
  envDir: fileURLToPath(new URL('../../', import.meta.url)),
  build: {
    target: 'es2022',
    outDir: 'dist',
    emptyOutDir: true,
    rolldownOptions: {
      input: {
        // index.html precisa ser a Activity: o URL mapping "/" do Discord carrega a raiz.
        index: page('index.html'),
        share: page('share.html'),
        lab: page('lab.html'),
      },
    },
  },
});
