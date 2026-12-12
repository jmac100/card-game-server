// Standalone entry point: runs the API (and optionally the built client) without Electron.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { startServer } from './app.js';

const here = path.dirname(fileURLToPath(import.meta.url));
const envFile = path.join(here, '.env');
if (fs.existsSync(envFile)) process.loadEnvFile(envFile);

const env = process.env;
const isProduction = env.NODE_ENV === 'production';

const { url, close } = await startServer({
   port: Number(env.PORT ?? 5000),
   host: env.HOST ?? '127.0.0.1',
   dbPath: path.resolve(here, env.DB_PATH ?? 'data/cardgames.db'),
   staticDir: env.STATIC_DIR ? path.resolve(here, env.STATIC_DIR) : undefined,
   allowedOrigins: env.ALLOWED_ORIGINS?.split(',').map(s => s.trim()).filter(Boolean),
   secret: env.SECRET,
   tokenName: env.TOKEN_NAME,
   apiKey: env.API_KEY,
   secureCookies: isProduction,
   exposeErrors: !isProduction,
   logRequests: true
});

console.info(`server listening on ${url}`);

const shutdown = async () => {
   await close();
   process.exit(0);
};
process.once('SIGINT', shutdown);
process.once('SIGTERM', shutdown);
