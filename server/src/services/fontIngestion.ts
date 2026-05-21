import path from 'node:path';
import fs from 'node:fs/promises';
import crypto from 'node:crypto';
import opentype from 'opentype.js';
import { env } from '../config/env';
import {
  appendJobError,
  createJob,
  makeJobId,
  updateJob,
} from '../lib/jobs';
import { stagingDirForJob, STAGED_PREFIX_SEP } from '../lib/upload';
import { findFontBySha256, insertFont } from '../models/font';
import type { VariableAxis } from '@shared/types';

interface OpenTypeAxis {
  tag: string;
  minValue: number;
  maxValue: number;
  defaultValue: number;
}

interface OpenTypeFvar {
  axes?: OpenTypeAxis[];
}

interface OpenTypeFont {
  names: {
    fontFamily?: Record<string, string>;
    fontSubfamily?: Record<string, string>;
    postScriptName?: Record<string, string>;
    designer?: Record<string, string>;
    manufacturer?: Record<string, string>;
    license?: Record<string, string>;
    version?: Record<string, string>;
  };
  tables: { fvar?: OpenTypeFvar };
  unitsPerEm: number;
}

const LOCAL_DIR = path.join(env.STORAGE_PATH, 'local');

function pickName(record: Record<string, string> | undefined): string | null {
  if (!record) return null;
  return record.en ?? record[''] ?? Object.values(record)[0] ?? null;
}

function sanitize(name: string): string {
  return name.replace(/[\\/:*?"<>|]/g, '_').trim();
}

async function exists(p: string): Promise<boolean> {
  return fs.access(p).then(() => true).catch(() => false);
}

function extractVariableAxes(font: OpenTypeFont): Record<string, VariableAxis> | null {
  const axes = font.tables.fvar?.axes;
  if (!axes || axes.length === 0) return null;
  const out: Record<string, VariableAxis> = {};
  for (const ax of axes) {
    out[ax.tag] = { min: ax.minValue, max: ax.maxValue, default: ax.defaultValue };
  }
  return out;
}

export interface QueuedImport {
  jobId: string;
  total: number;
  totalBytes: number;
}

/**
 * Move multer-staged files into the job's canonical staging dir, register the
 * job in Redis, and kick off the async ingestion worker.
 */
export async function queueImportJob(
  files: Array<{ path: string; originalname: string; size: number }>,
): Promise<QueuedImport> {
  const jobId = makeJobId();
  await createJob(jobId, files.length);
  const totalBytes = files.reduce((sum, f) => sum + f.size, 0);

  const target = stagingDirForJob(jobId);
  await fs.mkdir(target, { recursive: true });
  for (const f of files) {
    // The multer-staged path already has a unique random prefix; copy the
    // basename (which includes that prefix) so collisions in the same batch
    // don't overwrite each other.
    await fs.rename(f.path, path.join(target, path.basename(f.path)));
  }
  await updateJob(jobId, { status: 'pending', total: files.length });

  // Fire-and-forget worker. Errors are captured into the job record.
  void processImportJob(jobId).catch(async (err) => {
    // eslint-disable-next-line no-console
    console.error(`[import ${jobId}] fatal`, err);
    await appendJobError(jobId, err instanceof Error ? err.message : String(err));
    await updateJob(jobId, { status: 'error', completedAt: new Date().toISOString() });
  });

  return { jobId, total: files.length, totalBytes };
}

export async function processImportJob(jobId: string): Promise<void> {
  await updateJob(jobId, { status: 'processing' });
  const stagingDir = stagingDirForJob(jobId);
  let entries: string[];
  try {
    entries = await fs.readdir(stagingDir);
  } catch {
    await updateJob(jobId, {
      status: 'error',
      completedAt: new Date().toISOString(),
    });
    await appendJobError(jobId, `staging directory missing: ${stagingDir}`);
    return;
  }

  const errors: string[] = [];
  let processed = 0;

  for (const name of entries) {
    const stagedPath = path.join(stagingDir, name);
    try {
      await ingestStagedFile(stagedPath);
    } catch (err) {
      const msg = `${name}: ${err instanceof Error ? err.message : String(err)}`;
      errors.push(msg);
      // eslint-disable-next-line no-console
      console.warn(`[import ${jobId}] ${msg}`);
    }
    processed++;
    await updateJob(jobId, { processed, errors });
  }

  // Best-effort cleanup of the staging directory.
  await fs.rm(stagingDir, { recursive: true, force: true }).catch(() => undefined);

  await updateJob(jobId, {
    status: 'complete',
    processed,
    errors,
    completedAt: new Date().toISOString(),
  });
}

async function ingestStagedFile(stagedPath: string): Promise<void> {
  const buffer = await fs.readFile(stagedPath);
  const sha256 = crypto.createHash('sha256').update(buffer).digest('hex');

  // Dedup
  const existing = await findFontBySha256(sha256);
  if (existing) {
    await fs.unlink(stagedPath).catch(() => undefined);
    return;
  }

  const arrayBuffer = buffer.buffer.slice(
    buffer.byteOffset,
    buffer.byteOffset + buffer.byteLength,
  );
  const font = opentype.parse(arrayBuffer) as unknown as OpenTypeFont;

  const familyName = pickName(font.names.fontFamily) ?? path.basename(stagedPath, path.extname(stagedPath));
  const subfamily = pickName(font.names.fontSubfamily);
  const postscriptName = pickName(font.names.postScriptName);
  const variableAxes = extractVariableAxes(font);

  // Strip the multer collision-avoidance prefix to recover the user-facing
  // filename. If for some reason there's no prefix, fall back to the basename.
  const stagedBase = path.basename(stagedPath);
  const sepIdx = stagedBase.indexOf(STAGED_PREFIX_SEP);
  const cleanName = sepIdx >= 0 ? stagedBase.slice(sepIdx + STAGED_PREFIX_SEP.length) : stagedBase;

  const familyDir = path.join(LOCAL_DIR, sanitize(familyName));
  await fs.mkdir(familyDir, { recursive: true });

  // Two different files in the same family CAN share an originalname (e.g.
  // both "Regular.ttf"). De-collide with a numeric suffix at the final hop.
  let targetPath = path.join(familyDir, cleanName);
  if (await exists(targetPath)) {
    const ext = path.extname(cleanName);
    const stem = path.basename(cleanName, ext);
    let n = 2;
    while (await exists(path.join(familyDir, `${stem}-${n}${ext}`))) n++;
    targetPath = path.join(familyDir, `${stem}-${n}${ext}`);
  }
  await fs.rename(stagedPath, targetPath);

  await insertFont({
    familyName,
    subfamily,
    postscriptName,
    source: 'local',
    filePath: targetPath,
    variableAxes,
    metadata: {
      designer: pickName(font.names.designer),
      manufacturer: pickName(font.names.manufacturer),
      license: pickName(font.names.license),
      version: pickName(font.names.version),
      unitsPerEm: font.unitsPerEm,
      size: buffer.byteLength,
    },
    sha256,
  });
}
