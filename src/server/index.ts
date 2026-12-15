import { ClearingManager } from './clearing-manager';
import { loadConfig } from './config';
import { buildApp } from './server';

async function main(): Promise<void> {
  // Load .env when running outside Docker. Compose injects environment variables itself.
  try {
    process.loadEnvFile();
  } catch {
    // No .env file; rely on the process environment.
  }
  const config = loadConfig();
  const manager = new ClearingManager(config);
  const app = await buildApp(manager);

  const shutdown = async (signal: string) => {
    console.log(`[poppop] ${signal} received, closing`);
    manager.stop();
    try {
      await app.close();
    } finally {
      process.exit(0);
    }
  };
  process.on('SIGINT', () => void shutdown('SIGINT'));
  process.on('SIGTERM', () => void shutdown('SIGTERM'));

  await app.listen({ host: config.host, port: config.port });
  manager.start();
  const flagship = manager.getFlagshipOrNull()?.runtime ?? null;
  if (flagship) {
    console.log(
      `[poppop] "${config.siteName}" (${config.deploymentMode} mode) listening on http://${config.host}:${config.port} — flagship brain: ${flagship.brain.mode} (${flagship.brain.model}), tz: ${config.worldTz}`,
    );
  } else {
    console.log(
      `[poppop] "${config.siteName}" (${config.deploymentMode} mode) listening on http://${config.host}:${config.port} — waiting for first caretaker onboarding at /`,
    );
  }
}

main().catch((error) => {
  console.error('[poppop] fatal startup error:', error);
  process.exit(1);
});
