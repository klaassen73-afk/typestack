import 'dotenv/config';
import { runMigrations } from './db/migrate';
import { pool } from './db/pool';
import { closeRedis } from './redis/client';
import { env } from './config/env';
import { hashPassword } from './services/auth';
import { getUserByEmail, insertUser } from './models/user';
import { syncSelectedFamilies } from './services/googleFonts';
import type { PublicUser, UserRole } from '@shared/types';

interface SeedUser {
  email: string;
  name: string;
  role: UserRole;
  password: string;
}

const SEED_USERS: SeedUser[] = [
  { email: 'admin@typestack.local',  name: 'Default Admin',  role: 'admin', password: 'admin-changeme-1' },
  { email: 'admin2@typestack.local', name: 'Backup Admin',   role: 'admin', password: 'admin-changeme-2' },
  { email: 'alice@typestack.local',  name: 'Alice Designer', role: 'user',  password: 'user-changeme-1' },
  { email: 'bob@typestack.local',    name: 'Bob Editor',     role: 'user',  password: 'user-changeme-2' },
  { email: 'carol@typestack.local',  name: 'Carol Producer', role: 'user',  password: 'user-changeme-3' },
];

// Starter set of Google Fonts to seed the catalog with — gives the master
// library a useful baseline so the font browser isn't empty after a fresh
// install. Collections are NOT auto-created; users build their own.
const STARTER_FAMILIES = [
  // Sans
  'Inter', 'Roboto', 'Open Sans', 'Lato', 'Nunito',
  'Montserrat', 'Poppins', 'Source Sans 3', 'Work Sans', 'DM Sans',
  'Manrope', 'Mulish', 'Karla', 'Public Sans', 'Plus Jakarta Sans',
  'IBM Plex Sans', 'Outfit', 'Figtree', 'Hanken Grotesk', 'Rubik',
  // Serif
  'Playfair Display', 'Merriweather', 'Lora', 'EB Garamond', 'Cormorant Garamond',
  'Crimson Text', 'PT Serif', 'Source Serif 4', 'Libre Baskerville', 'Bitter',
  'Cardo', 'Spectral', 'Vollkorn', 'Old Standard TT', 'Alegreya',
  'Cinzel', 'Cinzel Decorative', 'Cormorant', 'Libre Caslon Text', 'Frank Ruhl Libre',
  // Display
  'Anton', 'Oswald', 'Bebas Neue', 'Archivo Black', 'Russo One',
  'Bowlby One', 'Black Ops One', 'Bungee', 'Staatliches', 'Squada One',
  'Yanone Kaffeesatz', 'Passion One', 'Carter One', 'Audiowide', 'Permanent Marker',
  'Saira Condensed', 'Saira Stencil One', 'Six Caps', 'Faster One',
];

async function ensureUser(input: SeedUser): Promise<PublicUser> {
  const existing = await getUserByEmail(input.email);
  if (existing) {
    console.log(`  · ${input.email} already exists`);
    return existing;
  }
  const passwordHash = await hashPassword(input.password);
  const user = await insertUser({
    email: input.email,
    name: input.name,
    role: input.role,
    passwordHash,
  });
  console.log(`  + ${input.role.padEnd(5)} ${input.email.padEnd(28)} password: ${input.password}`);
  return user;
}

async function main(): Promise<void> {
  console.log('=== TypeStack seed ===\n');

  console.log('Running migrations...');
  await runMigrations();

  console.log('\nUsers:');
  for (const u of SEED_USERS) {
    await ensureUser(u);
  }

  console.log('\nGoogle Fonts (starter set for the master library):');
  if (!env.GOOGLE_FONTS_API_KEY) {
    console.log('  GOOGLE_FONTS_API_KEY not set — skipping sync');
  } else {
    console.log(`  Syncing ${STARTER_FAMILIES.length} curated families...`);
    const result = await syncSelectedFamilies(STARTER_FAMILIES);
    console.log(`  Found ${result.found}, downloaded ${result.downloaded}, missing-from-catalog: ${result.missing.length}`);
    if (result.missing.length > 0) {
      console.log(`    ${result.missing.join(', ')}`);
    }
  }

  console.log('\nDone.');
}

let exitCode = 0;
main()
  .catch((err) => {
    console.error('\nseed failed:', err);
    exitCode = 1;
  })
  .finally(async () => {
    await pool.end().catch(() => undefined);
    await closeRedis().catch(() => undefined);
    process.exit(exitCode);
  });
