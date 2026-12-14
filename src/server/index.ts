import { loadConfig } from './config';
import { openDb } from './db';
import { Hub } from './hub';
import { Runtime } from './runtime';
import { buildApp } from './server';

async function main(): Promise<void> {
  // Load .env when running outside Docker. Compose injects environment variables itself.
  try {
    process.loadEnvFile();
  } catch {
    // No .env file; rely on the process environment.
  }
  const config = loadConfig();
  const db = openDb(config.dataDir);
  const hub = new Hub();
  const runtime = new Runtime(config, db, hub);
  const app = await buildApp(runtime);

  const shutdown = async (signal: string) => {
    console.log(`[poppop] ${signal} received, closing`);
    runtime.stop();
    hub.closeAll();
    try {
      await app.close();
    } finally {
      db.close();
      process.exit(0);
    }
  };
  process.on('SIGINT', () => void shutdown('SIGINT'));
  process.on('SIGTERM', () => void shutdown('SIGTERM'));

  await app.listen({ host: config.host, port: config.port });
  runtime.start();
  console.log(
    `[poppop] "${config.siteName}" is listening on http://${config.host}:${config.port} — brain: ${runtime.brain.mode} (${runtime.brain.model}), tz: ${config.worldTz}`,
  );
}

main().catch((error) => {
  console.error('[poppop] fatal startup error:', error);
  process.exit(1);
});
