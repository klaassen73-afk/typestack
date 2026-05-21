import path from 'node:path';
import fs from 'node:fs';
import fsp from 'node:fs/promises';
import { Readable } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import cron from 'node-cron';
import { env } from '../config/env';
import { redis } from '../redis/client';
import { query } from '../db/pool';
import { upsertFontBySource, countFontsBySource } from '../models/font';
import {
  appendJobError,
  createJob,
  makeJobId,
  updateJob,
} from '../lib/jobs';
import type { FontCategory, IntegrationStatus } from '@shared/types';

const API_URL = 'https://www.googleapis.com/webfonts/v1/webfonts';
const LAST_SYNC_KEY = 'integrations:google:last-sync';
const IN_PROGRESS_KEY = 'integrations:google:in-progress';
const CURRENT_JOB_KEY = 'integrations:google:current-job';
const STORAGE_DIR = path.join(env.STORAGE_PATH, 'google');

interface GoogleFontFamily {
  family: string;
  variants: string[];
  subsets: string[];
  version: string;
  lastModified: string;
  files: Record<string, string>;
  category: string;
}

interface GoogleFontsResponse {
  kind: string;
  items: GoogleFontFamily[];
}

function mapCategory(cat: string): FontCategory {
  if (cat === 'serif' || cat === 'sans-serif' || cat === 'monospace' || cat === 'display' || cat === 'handwriting') {
    return cat;
  }
  return 'sans-serif';
}

function humanizeVariant(variant: string): string {
  if (variant === 'regular') return 'Regular';
  if (variant === 'italic') return 'Italic';
  const m = variant.match(/^(\d+)(italic)?$/);
  if (!m) return variant;
  const weightMap: Record<string, string> = {
    '100': 'Thin',
    '200': 'ExtraLight',
    '300': 'Light',
    '400': 'Regular',
    '500': 'Medium',
    '600': 'SemiBold',
    '700': 'Bold',
    '800': 'ExtraBold',
    '900': 'Black',
  };
  const weight = weightMap[m[1]] ?? m[1];
  if (m[2]) {
    return weight === 'Regular' ? 'Italic' : `${weight} Italic`;
  }
  return weight;
}

function fileExtFromUrl(url: string): string {
  const m = url.match(/\.(ttf|otf|woff|woff2)(\?.*)?$/i);
  return m ? `.${m[1].toLowerCase()}` : '.ttf';
}

function sanitizeFamilyDir(name: string): string {
  return name.replace(/[\\/:*?"<>|]/g, '_').trim();
}

async function downloadFile(url: string, dest: string): Promise<void> {
  const res = await fetch(url);
  if (!res.ok) throw new Error(`download ${url} -> ${res.status}`);
  if (!res.body) throw new Error(`empty body for ${url}`);
  await fsp.mkdir(path.dirname(dest), { recursive: true });
  await pipeline(Readable.fromWeb(res.body as never), fs.createWriteStream(dest));
}

/**
 * Trigger a sync. Returns immediately with a jobId; the actual work runs in
 * the background. Concurrent triggers return the in-flight job's id rather
 * than spawning a second run.
 *
 * `limit` caps the number of families processed — useful for smoke tests
 * (otherwise the full catalog is ~1500 families and well over a GB on disk).
 */
export async function triggerGoogleSync(input?: { limit?: number }): Promise<{ jobId: string }> {
  if (!env.GOOGLE_FONTS_API_KEY) {
    throw new Error('GOOGLE_FONTS_API_KEY is not set');
  }

  const locked = await redis.set(IN_PROGRESS_KEY, '1', 'EX', 3600, 'NX');
  if (locked !== 'OK') {
    const existing = await redis.get(CURRENT_JOB_KEY);
    return { jobId: existing ?? 'in-progress' };
  }

  const jobId = makeJobId();
  await redis.set(CURRENT_JOB_KEY, jobId, 'EX', 3600);
  await createJob(jobId, 0);

  // Fire and forget. Errors get captured into the job record.
  void runSync(jobId, input?.limit).catch(async (err) => {
    // eslint-disable-next-line no-console
    console.error('[google-sync] fatal', err);
    await appendJobError(jobId, err instanceof Error ? err.message : String(err));
    await updateJob(jobId, { status: 'error', completedAt: new Date().toISOString() });
  }).finally(async () => {
    await redis.del(IN_PROGRESS_KEY);
    await redis.del(CURRENT_JOB_KEY);
  });

  return { jobId };
}

async function runSync(jobId: string, limit?: number): Promise<void> {
  const url = `${API_URL}?key=${env.GOOGLE_FONTS_API_KEY}`;
  const res = await fetch(url);
  if (!res.ok) throw new Error(`Google Fonts API: ${res.status} ${res.statusText}`);
  const data = (await res.json()) as GoogleFontsResponse;

  const families = limit ? data.items.slice(0, limit) : data.items;
  const total = families.length;
  await updateJob(jobId, { status: 'processing', total });

  let processed = 0;
  const errors: string[] = [];

  for (const family of families) {
    try {
      await syncFamily(family);
    } catch (err) {
      const msg = `${family.family}: ${err instanceof Error ? err.message : String(err)}`;
      errors.push(msg);
      // eslint-disable-next-line no-console
      console.warn(`[google-sync] ${msg}`);
    }
    processed++;
    if (processed % 20 === 0 || processed === total) {
      await updateJob(jobId, { processed, errors });
    }
  }

  await updateJob(jobId, {
    status: 'complete',
    processed,
    errors,
    completedAt: new Date().toISOString(),
  });
  await redis.set(LAST_SYNC_KEY, new Date().toISOString());
}

/**
 * Synchronous helper used by the seed script to fetch only specific families
 * rather than the full catalog. Bypasses the job/lock machinery.
 */
export async function syncSelectedFamilies(
  families: string[],
): Promise<{ found: number; downloaded: number; missing: string[] }> {
  if (!env.GOOGLE_FONTS_API_KEY) {
    throw new Error('GOOGLE_FONTS_API_KEY is not set');
  }
  const wanted = new Set(families);
  const url = `${API_URL}?key=${env.GOOGLE_FONTS_API_KEY}`;
  const res = await fetch(url);
  if (!res.ok) throw new Error(`Google Fonts API: ${res.status} ${res.statusText}`);
  const data = (await res.json()) as GoogleFontsResponse;
  const matched = data.items.filter((f) => wanted.has(f.family));
  const matchedNames = new Set(matched.map((f) => f.family));
  const missing = families.filter((f) => !matchedNames.has(f));

  let downloaded = 0;
  for (const family of matched) {
    try {
      await syncFamily(family);
      downloaded++;
    } catch (err) {
      // eslint-disable-next-line no-console
      console.warn(`[google-sync] ${family.family} failed:`, err instanceof Error ? err.message : err);
    }
  }
  await redis.set(LAST_SYNC_KEY, new Date().toISOString());
  return { found: matched.length, downloaded, missing };
}

async function syncFamily(family: GoogleFontFamily): Promise<void> {
  const category = mapCategory(family.category);
  const familyDir = path.join(STORAGE_DIR, sanitizeFamilyDir(family.family));

  // Incremental — skip download if any existing variant already has this lastModified.
  const sentinelId = `${family.family}__${family.variants[0] ?? 'regular'}`;
  const { rows } = await query<{ metadata: { lastModified?: string } | null }>(
    `SELECT metadata FROM fonts WHERE source = 'google' AND source_id = $1`,
    [sentinelId],
  );
  const existingLastMod = rows[0]?.metadata?.lastModified;
  const needsDownload = !existingLastMod || existingLastMod < family.lastModified;

  if (needsDownload) {
    await fsp.mkdir(familyDir, { recursive: true });
  }

  for (const variant of family.variants) {
    const url = family.files[variant];
    if (!url) continue;
    const ext = fileExtFromUrl(url);
    const filename = `${variant}${ext}`;
    const filePath = path.join(familyDir, filename);
    const sourceId = `${family.family}__${variant}`;

    if (needsDownload) {
      await downloadFile(url, filePath);
    }

    await upsertFontBySource({
      source: 'google',
      sourceId,
      familyName: family.family,
      subfamily: humanizeVariant(variant),
      postscriptName: null,
      filePath,
      category,
      tags: family.subsets,
      metadata: {
        lastModified: family.lastModified,
        version: family.version,
        variant,
      },
    });
  }
}

export async function getGoogleStatus(): Promise<IntegrationStatus> {
  const [bySource, lastSyncAt, inProgress] = await Promise.all([
    countFontsBySource(),
    redis.get(LAST_SYNC_KEY),
    redis.exists(IN_PROGRESS_KEY).then((n) => n === 1),
  ]);
  return {
    source: 'google',
    count: bySource.google,
    lastSyncedAt: lastSyncAt ?? null,
    inProgress,
  };
}

// Nightly cron — 03:00 server time, runs full catalog sync. Skipped silently
// if a sync is already in progress (the trigger function handles that).
let cronTask: cron.ScheduledTask | null = null;

export function startGoogleFontsCron(): void {
  if (cronTask || !env.GOOGLE_FONTS_API_KEY) return;
  cronTask = cron.schedule('0 3 * * *', () => {
    // eslint-disable-next-line no-console
    console.log('[google-sync] nightly sync starting');
    triggerGoogleSync().catch((err) => {
      // eslint-disable-next-line no-console
      console.error('[google-sync] nightly trigger failed', err);
    });
  });
}

export function stopGoogleFontsCron(): void {
  if (cronTask) {
    cronTask.stop();
    cronTask = null;
  }
}
