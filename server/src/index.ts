import { sentryEnabled } from './instrument';
import 'dotenv/config';
import * as Sentry from '@sentry/node';
import path from 'node:path';
import fs from 'node:fs';
import express, { Request, Response, NextFunction } from 'express';
import helmet from 'helmet';
import cors from 'cors';
import { env, corsOrigins } from './config/env';
import { pool } from './db/pool';
import { redis, closeRedis } from './redis/client';
import { runMigrations } from './db/migrate';
import { requestId } from './middleware/requestId';
import { errorHandler, notFoundHandler } from './middleware/errorHandler';
import { mountSwagger } from './lib/swagger';
import authRoutes from './routes/authRoutes';
import fontsRoutes from './routes/fontsRoutes';
import collectionsRoutes from './routes/collectionsRoutes';
import activationRoutes from './routes/activationRoutes';
import autoActivationRulesRoutes from './routes/autoActivationRulesRoutes';
import favoritesRoutes from './routes/favoritesRoutes';
import tagsRoutes from './routes/tagsRoutes';
import missingFontsRoutes from './routes/missingFontsRoutes';
import integrationsRoutes from './routes/integrationsRoutes';
import adminRoutes from './routes/adminRoutes';
import updatesRoutes from './routes/updatesRoutes';
import { startGoogleFontsCron, stopGoogleFontsCron } from './services/googleFonts';

const app = express();

if (env.NODE_ENV === 'production') {
  app.set('trust proxy', 1);
}

app.use(requestId);
app.use(helmet({ crossOriginResourcePolicy: { policy: "cross-origin" }, crossOriginOpenerPolicy: false }));
app.use(
  cors({
    origin: corsOrigins,
    credentials: true,
  }),
);
app.use(express.json({ limit: `${env.MAX_UPLOAD_SIZE_MB}mb` }));

app.get('/api/health', async (_req: Request, res: Response) => {
  const checks = await Promise.allSettled([pool.query('SELECT 1'), redis.ping()]);
  const database = checks[0].status === 'fulfilled' ? 'ok' : 'error';
  const cache = checks[1].status === 'fulfilled' ? 'ok' : 'error';
  const status = database === 'ok' && cache === 'ok' ? 'ok' : 'degraded';
  res.status(status === 'ok' ? 200 : 503).json({
    status,
    service: 'typestack-server',
    version: '0.1.0',
    uptime: process.uptime(),
    database,
    cache,
  });
});

app.get('/api', (_req: Request, res: Response) => {
  res.json({
    name: 'TypeStack API',
    version: '0.1.0',
    docs: '/api/docs',
  });
});

// Public-ish routes (auth + updates check don't require a valid session token).
app.use('/api/auth', authRoutes);
app.use('/api/updates', updatesRoutes);

// Authenticated routes.
app.use('/api/fonts', fontsRoutes);
app.use('/api/collections', collectionsRoutes);
app.use('/api/activation', activationRoutes);
app.use('/api/auto-activation-rules', autoActivationRulesRoutes);
app.use('/api/favorites', favoritesRoutes);
app.use('/api/tags', tagsRoutes);
app.use('/api/missing-fonts', missingFontsRoutes);
app.use('/api/integrations', integrationsRoutes);
app.use('/api/admin', adminRoutes);

mountSwagger(app);

// Serve the built web bundle at root when present. In dev compose this dir is
// empty and the static handler just passes through (404 → SPA fallback below
// also no-ops). In prod the compose mounts ./web/dist into /app/server/public.
const publicDir = path.resolve(__dirname, '..', 'public');
if (fs.existsSync(publicDir)) {
  app.use(express.static(publicDir, { index: false, maxAge: '1h' }));
  // SPA fallback — any GET that isn't /api/* serves index.html so React
  // Router can pick it up.
  app.use((req: Request, res: Response, next: NextFunction) => {
    if (req.method !== 'GET') return next();
    if (req.path.startsWith('/api') || req.path.startsWith('/downloads')) return next();
    const indexFile = path.join(publicDir, 'index.html');
    if (!fs.existsSync(indexFile)) return next();
    res.sendFile(indexFile);
  });
}

app.use(notFoundHandler);
if (sentryEnabled) {
  Sentry.setupExpressErrorHandler(app);
}
app.use(errorHandler);

async function start(): Promise<void> {
  await runMigrations();
  startGoogleFontsCron();
  app.listen(env.SERVER_PORT, () => {
    // eslint-disable-next-line no-console
    console.log(`[typestack-server] listening on :${env.SERVER_PORT} (${env.NODE_ENV})`);
    // eslint-disable-next-line no-console
    console.log(`[typestack-server] docs at http://localhost:${env.SERVER_PORT}/api/docs`);
  });
}

start().catch((err) => {
  // eslint-disable-next-line no-console
  console.error('[typestack-server] failed to start', err);
  process.exit(1);
});

async function shutdown(signal: string): Promise<void> {
  // eslint-disable-next-line no-console
  console.log(`[typestack-server] ${signal} — shutting down`);
  stopGoogleFontsCron();
  await Promise.allSettled([pool.end(), closeRedis()]);
  process.exit(0);
}

process.on('SIGTERM', () => void shutdown('SIGTERM'));
process.on('SIGINT', () => void shutdown('SIGINT'));
