import fs from 'node:fs';
import path from 'node:path';
import express from 'express';
import cors from 'cors';
import morgan from 'morgan';
import helmet from 'helmet';
import { openDatabase, closeDatabase } from './db/index.js';
import { notFound, errorHandler } from './middlewares/index.js';
import profileRouter, { withProfile } from './routes/profile/index.js';
import gameRouter from './routes/games/index.js';
import savedGameRouter from './routes/savedGames/index.js';
import statsRouter from './routes/stats/index.js';

const CARDS_API_ORIGIN = 'https://deckofcardsapi.com';

/**
 * Builds the Express app.
 *
 * @param {object} options
 * @param {string}   options.dbPath          SQLite file (or ':memory:').
 * @param {string}   [options.staticDir]     Built client to serve from the same origin (Electron / production).
 * @param {string[]} [options.allowedOrigins] Cross-origin callers allowed to use the API (standalone dev only).
 * @param {boolean}  [options.exposeErrors]  Include error messages/stacks in 500 responses.
 * @param {boolean}  [options.logRequests]
 */
export function createApp(options) {
   openDatabase(options.dbPath);

   // Single-player desktop app: there is no login. Every request acts as the one local profile,
   // so the API must only ever listen on the loopback interface.
   const config = { exposeErrors: Boolean(options.exposeErrors) };

   const app = express();
   app.locals.config = config;
   app.disable('x-powered-by');

   if (options.allowedOrigins?.length) {
      app.use(cors({ origin: options.allowedOrigins }));
   }
   if (options.logRequests) app.use(morgan('dev'));

   app.use(
      helmet({
         contentSecurityPolicy: {
            directives: {
               defaultSrc: ["'self'"],
               scriptSrc: ["'self'"],
               // Vue binds inline style attributes for card positions.
               styleSrc: ["'self'", "'unsafe-inline'"],
               imgSrc: ["'self'", 'data:', CARDS_API_ORIGIN],
               connectSrc: ["'self'", CARDS_API_ORIGIN],
               upgradeInsecureRequests: null
            }
         },
         // The app is served over plain http on 127.0.0.1 inside Electron.
         strictTransportSecurity: false,
         crossOriginEmbedderPolicy: false
      })
   );
   app.use(express.json({ limit: '1mb' }));

   const api = express.Router();
   api.get('/', (req, res) => res.json({ message: 'Card Game API 🃏' }));
   api.use(withProfile);
   api.use('/profile', profileRouter);
   api.use('/games', gameRouter);
   api.use('/saved', savedGameRouter);
   api.use('/stats', statsRouter);
   api.use(notFound);
   app.use('/api/v1', api);

   if (options.staticDir && fs.existsSync(path.join(options.staticDir, 'index.html'))) {
      const indexHtml = path.join(options.staticDir, 'index.html');
      app.use(express.static(options.staticDir, { index: false }));
      // History-mode routing: any other GET returns the SPA shell.
      app.get('/{*splat}', (req, res) => res.sendFile(indexHtml));
   } else {
      app.get('/', (req, res) => res.json({ message: 'Card Game API 🃏', api: '/api/v1' }));
   }

   app.use(notFound);
   app.use(errorHandler);

   return app;
}

/**
 * Creates the app and starts listening. Resolves once the port is bound.
 * Pass port 0 to let the OS pick a free port.
 */
const LOOPBACK_HOSTS = new Set(['127.0.0.1', '::1', 'localhost']);

export function startServer({ port = 5000, host = '127.0.0.1', ...options }) {
   if (!LOOPBACK_HOSTS.has(host)) {
      throw new Error(`Refusing to listen on ${host}: the API has no login, so it only listens on this computer.`);
   }
   const app = createApp(options);

   return new Promise((resolve, reject) => {
      const server = app.listen(port, host);
      server.once('error', reject);
      server.once('listening', () => {
         const address = server.address();
         resolve({
            app,
            server,
            url: `http://${host}:${address.port}`,
            close: () =>
               new Promise(done => {
                  server.closeAllConnections?.();
                  server.close(() => {
                     closeDatabase();
                     done();
                  });
               })
         });
      });
   });
}
