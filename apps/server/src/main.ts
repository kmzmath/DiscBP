import { buildApp } from './app.ts';
import { loadConfig, loadEnvFile } from './config.ts';

loadEnvFile();
const config = loadConfig();
const app = await buildApp(config, { logger: true });

await app.listen({ port: config.port, host: config.host });
app.log.info(
  { publicUrl: config.publicUrl, lab: config.lab },
  config.publicUrl ? `Público em ${config.publicUrl}` : 'Sem PUBLIC_URL (só local)',
);

for (const signal of ['SIGINT', 'SIGTERM'] as const) {
  process.once(signal, () => {
    app.close().finally(() => process.exit(0));
  });
}
