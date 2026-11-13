import express from 'express';
import { createRequire } from 'node:module';
import type { NextServer, NextServerOptions } from 'next/dist/server/next.js';
import { fileURLToPath } from 'node:url';
import { database } from './db.js';
import { createApp } from './app.js';

const port = Number(process.env.PORT || 4555);
const origin = process.env.WEB_ORIGIN || `http://localhost:${port}`;
const next = createRequire(import.meta.url)('next') as (options: NextServerOptions) => Pick<NextServer, 'prepare' | 'getRequestHandler' | 'close'>;
const web = next({dev: process.env.NODE_ENV !== 'production',
  dir: fileURLToPath(new URL('../../web', import.meta.url)), hostname: '0.0.0.0', port});
await web.prepare();
const db = database();
const api = createApp(db, {storage: fileURLToPath(new URL('../storage', import.meta.url)),
  origin, production: new URL(origin).protocol === 'https:',
  allowedOrigins: (process.env.MOBILE_WEB_ORIGINS || '').split(',').filter(Boolean)});
const app = express();
app.disable('x-powered-by');
app.use((req, res, nextMiddleware) => {
  if (req.path === '/api' || req.path.startsWith('/api/')) { api(req, res, nextMiddleware); return; }
  nextMiddleware();
});
const handler = web.getRequestHandler();
app.use((req, res) => { void handler(req, res); });
const server = app.listen(port, '0.0.0.0', () => console.log(`Fish2Dish admin + API ready on ${port}`));
for (const signal of ['SIGINT', 'SIGTERM']) process.on(signal, () => {
  server.close(() => { void Promise.all([db.end(), web.close()]).then(() => process.exit(0)); });
});
