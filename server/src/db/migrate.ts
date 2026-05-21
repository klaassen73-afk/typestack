import path from 'node:path';
import runner from 'node-pg-migrate';

/**
 * Apply all pending migrations.
 *
 * Resolves the migrations directory relative to this file so it works
 * the same in dev (ts-node-dev, source) and prod (compiled, dist/).
 * In both cases the layout is `<root>/migrations/` next to `<root>/{src|dist}/db/`.
 */
export async function runMigrations(): Promise<void> {
  const databaseUrl = process.env.DATABASE_URL;
  if (!databaseUrl) {
    throw new Error('DATABASE_URL is required to run migrations');
  }

  const migrationsDir = path.resolve(__dirname, '..', '..', 'migrations');

  const applied = await runner({
    databaseUrl,
    dir: migrationsDir,
    migrationsTable: 'pgmigrations',
    direction: 'up',
    count: Infinity,
    verbose: process.env.NODE_ENV !== 'production',
    singleTransaction: true,
  });

  // eslint-disable-next-line no-console
  console.log(`[migrate] applied ${applied.length} migration(s)`);
}
