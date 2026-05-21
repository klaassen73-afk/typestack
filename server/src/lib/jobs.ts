import crypto from 'node:crypto';
import { redis } from '../redis/client';
import type { ImportJob } from '@shared/types';

const JOB_PREFIX = 'import:job:';
const JOB_TTL_SECONDS = 24 * 60 * 60;

export function makeJobId(): string {
  return crypto.randomUUID();
}

function key(jobId: string): string {
  return `${JOB_PREFIX}${jobId}`;
}

export async function createJob(jobId: string, total: number): Promise<void> {
  const now = new Date().toISOString();
  await redis.hset(key(jobId), {
    status: 'pending',
    total: String(total),
    processed: '0',
    errors: '[]',
    createdAt: now,
    completedAt: '',
  });
  await redis.expire(key(jobId), JOB_TTL_SECONDS);
}

export async function getJob(jobId: string): Promise<ImportJob | null> {
  const data = await redis.hgetall(key(jobId));
  if (!data || Object.keys(data).length === 0) return null;
  return {
    jobId,
    status: (data.status as ImportJob['status']) || 'pending',
    total: parseInt(data.total || '0', 10),
    processed: parseInt(data.processed || '0', 10),
    errors: data.errors ? (JSON.parse(data.errors) as string[]) : [],
    createdAt: data.createdAt || new Date().toISOString(),
    completedAt: data.completedAt || null,
  };
}

export async function updateJob(
  jobId: string,
  patch: Partial<{
    status: ImportJob['status'];
    processed: number;
    total: number;
    errors: string[];
    completedAt: string | null;
  }>,
): Promise<void> {
  const update: Record<string, string> = {};
  if (patch.status !== undefined) update.status = patch.status;
  if (patch.processed !== undefined) update.processed = String(patch.processed);
  if (patch.total !== undefined) update.total = String(patch.total);
  if (patch.errors !== undefined) update.errors = JSON.stringify(patch.errors);
  if (patch.completedAt !== undefined) update.completedAt = patch.completedAt ?? '';
  if (Object.keys(update).length > 0) await redis.hset(key(jobId), update);
}

export async function appendJobError(jobId: string, error: string): Promise<void> {
  const job = await getJob(jobId);
  if (!job) return;
  const errors = [...job.errors, error];
  await updateJob(jobId, { errors });
}
