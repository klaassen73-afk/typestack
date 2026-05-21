// Sentry initialization. Imported first in index.ts so auto-instrumentation
// (OpenTelemetry-based in @sentry/node v8+) can hook into other modules before
// they're loaded. No-op when SENTRY_DSN is unset, so dev + tests don't ship data.
import 'dotenv/config';
import * as Sentry from '@sentry/node';

const dsn = process.env.SENTRY_DSN;

if (dsn) {
  Sentry.init({
    dsn,
    environment: process.env.SENTRY_ENVIRONMENT ?? process.env.NODE_ENV ?? 'development',
    tracesSampleRate: Number(process.env.SENTRY_TRACES_SAMPLE_RATE ?? 0),
    release: process.env.SENTRY_RELEASE,
  });
}

export const sentryEnabled = Boolean(dsn);
