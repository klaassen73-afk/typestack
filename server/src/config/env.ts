import { z } from 'zod';

// Validated environment access. Loaded once at startup; everything else imports
// `env` and `corsOrigins` rather than touching `process.env` directly.
const envSchema = z.object({
  NODE_ENV: z.enum(['development', 'production', 'test']).default('development'),
  SERVER_PORT: z.coerce.number().int().positive().default(3001),
  CORS_ORIGINS: z.string().default('http://localhost:5173'),

  DATABASE_URL: z.string().url(),
  DATABASE_URL_TEST: z.string().url().optional(),

  REDIS_URL: z.string().url(),

  JWT_SECRET: z.string().min(16, 'JWT_SECRET must be at least 16 characters'),
  // Reserved — refresh tokens are currently opaque (random + SHA-256 in DB),
  // not signed JWTs. Kept in the schema so .env.example stays accurate.
  JWT_REFRESH_SECRET: z.string().min(16).optional(),
  JWT_EXPIRES_IN: z.string().default('15m'),
  JWT_REFRESH_EXPIRES_IN: z.string().default('7d'),

  BCRYPT_ROUNDS: z.coerce.number().int().min(4).max(20).default(12),

  STORAGE_PATH: z.string().default('/fonts'),
  MAX_UPLOAD_SIZE_MB: z.coerce.number().int().positive().default(500),

  S3_BUCKET: z.string().optional().or(z.literal('').transform(() => undefined)),
  S3_REGION: z.string().optional().or(z.literal('').transform(() => undefined)),
  S3_KEY: z.string().optional().or(z.literal('').transform(() => undefined)),
  S3_SECRET: z.string().optional().or(z.literal('').transform(() => undefined)),

  GOOGLE_FONTS_API_KEY: z.string().optional(),

  FONT_PREVIEW_CACHE_TTL: z.coerce.number().int().positive().default(86400),
});

export type Env = z.infer<typeof envSchema>;

function loadEnv(): Env {
  const parsed = envSchema.safeParse(process.env);
  if (!parsed.success) {
    // eslint-disable-next-line no-console
    console.error('[env] invalid environment configuration:');
    for (const issue of parsed.error.issues) {
      // eslint-disable-next-line no-console
      console.error(`  ${issue.path.join('.')}: ${issue.message}`);
    }
    process.exit(1);
  }
  return parsed.data;
}

export const env: Env = loadEnv();

export const corsOrigins: string[] = env.CORS_ORIGINS.split(',')
  .map((s) => s.trim())
  .filter(Boolean);
