import { startSuiteServer } from './server.js';

const HOST = process.env.HOST || '0.0.0.0';
const PORT = Number(process.env.PORT || 3000);

async function bootstrap() {
  const handle = await startSuiteServer({ host: HOST, port: PORT });
  console.log(
    `[Brogaard Suite] Server kører på http://${HOST}:${handle.port} (arch: ${process.arch}, env: ${process.env.NODE_ENV || 'development'})`
  );

  const shutdown = async (signal: string) => {
    console.log(`[Brogaard Suite] Modtog ${signal} — lukker server...`);
    try {
      await handle.close();
    } catch (err) {
      console.error('[Brogaard Suite] Fejl ved nedlukning:', err);
    }
    process.exit(0);
  };

  process.on('SIGINT', () => {
    void shutdown('SIGINT');
  });
  process.on('SIGTERM', () => {
    void shutdown('SIGTERM');
  });
}

bootstrap().catch((err) => {
  console.error('[Brogaard Suite] Kunne ikke starte server:', err);
  process.exit(1);
});
