import fs from 'node:fs/promises';
import path from 'node:path';
import type { Request, Response } from 'express';
import { ConflictError, NotFoundError } from '../lib/errors';
import { env } from '../config/env';
import { hashPassword } from '../services/auth';
import {
  countActiveSessions,
  countUsers,
  deleteUser,
  getUserByEmail,
  getUserById,
  insertUser,
  listUsers,
  updateUser,
} from '../models/user';
import {
  addCollectionMember,
  countCollections,
  listAllCollections,
  removeCollectionMember,
} from '../models/collection';
import {
  countFontsBySource,
  deleteTagGlobally,
  listTagUsage,
  mergeTagsGlobally,
  renameTagGlobally,
  totalFonts,
} from '../models/font';
import { query } from '../db/pool';
import type { CreateUserBody, MergeTagsBody, RenameTagBody, UpdateUserBody } from '../validators/admin';
import type { AdminStats, Collection } from '@shared/types';

export async function listUsersHandler(_req: Request, res: Response): Promise<void> {
  const users = await listUsers();
  res.json({ data: users });
}

export async function createUserHandler(req: Request, res: Response): Promise<void> {
  const body = req.body as CreateUserBody;
  const existing = await getUserByEmail(body.email);
  if (existing) throw new ConflictError('A user with that email already exists');
  const passwordHash = await hashPassword(body.password);
  const user = await insertUser({
    email: body.email,
    name: body.name,
    role: body.role,
    passwordHash,
  });
  res.status(201).json(user);
}

export async function updateUserHandler(req: Request, res: Response): Promise<void> {
  const body = req.body as UpdateUserBody;
  const passwordHash = body.password ? await hashPassword(body.password) : undefined;
  const user = await updateUser((req.params as { id: string }).id, {
    name: body.name,
    role: body.role,
    passwordHash,
  });
  if (!user) throw new NotFoundError('User');
  res.json(user);
}

export async function deleteUserHandler(req: Request, res: Response): Promise<void> {
  if (req.user!.id === (req.params as { id: string }).id) {
    throw new ConflictError('Cannot delete the currently authenticated user');
  }
  const existing = await getUserById((req.params as { id: string }).id);
  if (!existing) throw new NotFoundError('User');
  await deleteUser((req.params as { id: string }).id);
  res.json({ success: true });
}

/**
 * Returns every collection in the system tagged with this user's relationship
 * to it: 'owner' (immutable for admin), 'member' (revocable), or 'none'
 * (grantable). The admin UI renders one row per collection and uses POST/DELETE
 * below to flip members.
 */
export async function userLibraryAccessHandler(req: Request, res: Response): Promise<void> {
  const userId = (req.params as { id: string }).id;
  const target = await getUserById(userId);
  if (!target) throw new NotFoundError('User');

  const all = await listAllCollections();
  const { rows: memberRows } = await query<{ collection_id: string }>(
    'SELECT collection_id FROM collection_members WHERE user_id = $1',
    [userId],
  );
  const memberSet = new Set(memberRows.map((r) => r.collection_id));

  const rows = all.map((c: Collection) => {
    let relation: 'owner' | 'member' | 'none' = 'none';
    if (c.ownerUserId === userId) relation = 'owner';
    else if (memberSet.has(c.id)) relation = 'member';
    return {
      collection: c,
      relation,
    };
  });

  res.json({ userId, rows });
}

export async function grantUserLibraryAccessHandler(req: Request, res: Response): Promise<void> {
  const userId = (req.params as { id: string }).id;
  const target = await getUserById(userId);
  if (!target) throw new NotFoundError('User');
  const body = req.body as { collectionId: string };
  const added = await addCollectionMember(body.collectionId, userId);
  res.status(added ? 201 : 200).json({ success: true, added });
}

export async function revokeUserLibraryAccessHandler(req: Request, res: Response): Promise<void> {
  const params = req.params as { id: string; collectionId: string };
  const removed = await removeCollectionMember(params.collectionId, params.id);
  if (!removed) throw new NotFoundError('Membership');
  res.json({ success: true });
}

export async function statsHandler(_req: Request, res: Response): Promise<void> {
  const [bySource, total, totalCols, totalUsersCount, sessionsCount, bytes] = await Promise.all([
    countFontsBySource(),
    totalFonts(),
    countCollections(),
    countUsers(),
    countActiveSessions(),
    walkStorageBytes(env.STORAGE_PATH),
  ]);
  const stats: AdminStats = {
    fontsBySource: bySource,
    totalFonts: total,
    totalCollections: totalCols,
    totalUsers: totalUsersCount,
    activeSessionsCount: sessionsCount,
    storageBytes: bytes,
  };
  res.json(stats);
}

async function walkStorageBytes(root: string): Promise<number> {
  let total = 0;
  try {
    const entries = await fs.readdir(root, { withFileTypes: true });
    for (const entry of entries) {
      const p = path.join(root, entry.name);
      if (entry.isDirectory()) total += await walkStorageBytes(p);
      else if (entry.isFile()) {
        const stat = await fs.stat(p);
        total += stat.size;
      }
    }
  } catch {
    // missing or unreadable — return what we have
  }
  return total;
}

export async function listAdminTagsHandler(_req: Request, res: Response): Promise<void> {
  // Admin sees all tags across the library (no access filter).
  const tags = await listTagUsage({});
  res.json({ data: tags });
}

export async function renameAdminTagHandler(req: Request, res: Response): Promise<void> {
  const { tag } = req.params as { tag: string };
  const body = req.body as RenameTagBody;
  const result = await renameTagGlobally(tag, body.newName);
  res.json(result);
}

export async function mergeAdminTagsHandler(req: Request, res: Response): Promise<void> {
  const body = req.body as MergeTagsBody;
  const result = await mergeTagsGlobally(body.sources, body.target);
  res.json(result);
}

export async function deleteAdminTagHandler(req: Request, res: Response): Promise<void> {
  const { tag } = req.params as { tag: string };
  const result = await deleteTagGlobally(tag);
  res.json(result);
}
