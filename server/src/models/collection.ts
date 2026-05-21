import { query, withTransaction } from '../db/pool';
import { rowToFont } from './font';
import type {
  Collection,
  CollectionFontEntry,
  CollectionWithFonts,
  OutputProfile,
} from '@shared/types';

interface CollectionRow {
  id: string;
  name: string;
  description: string | null;
  owner_user_id: string;
  output_profile: OutputProfile | null;
  font_count: number;
  member_count: number;
  created_at: Date;
  updated_at: Date;
}

function rowToCollection(row: CollectionRow): Collection {
  return {
    id: row.id,
    name: row.name,
    description: row.description,
    ownerUserId: row.owner_user_id,
    outputProfile: row.output_profile,
    fontCount: row.font_count,
    memberCount: row.member_count,
    createdAt: row.created_at.toISOString(),
    updatedAt: row.updated_at.toISOString(),
  };
}

const BASE_SELECT = `
  SELECT c.*,
    (SELECT count(*)::int FROM collection_fonts cf WHERE cf.collection_id = c.id) AS font_count,
    (SELECT count(*)::int FROM collection_members cm WHERE cm.collection_id = c.id) AS member_count
  FROM collections c
`;

export async function listCollectionsByOwner(ownerId: string): Promise<Collection[]> {
  const { rows } = await query<CollectionRow>(
    `${BASE_SELECT} WHERE c.owner_user_id = $1 ORDER BY c.name ASC`,
    [ownerId],
  );
  return rows.map(rowToCollection);
}

export async function listAllCollections(): Promise<Collection[]> {
  const { rows } = await query<CollectionRow>(`${BASE_SELECT} ORDER BY c.name ASC`);
  return rows.map(rowToCollection);
}

/**
 * Collections visible to a user: their own + any they've been added to as a member.
 * Admins see everything.
 */
export async function listAccessibleCollections(
  userId: string,
  isAdmin: boolean,
): Promise<Collection[]> {
  if (isAdmin) return listAllCollections();
  const { rows } = await query<CollectionRow>(
    `${BASE_SELECT}
     WHERE c.owner_user_id = $1
        OR EXISTS (
          SELECT 1 FROM collection_members m
          WHERE m.collection_id = c.id AND m.user_id = $1
        )
     ORDER BY c.name ASC`,
    [userId],
  );
  return rows.map(rowToCollection);
}

export async function userHasCollectionAccess(
  collectionId: string,
  userId: string,
  isAdmin: boolean,
): Promise<boolean> {
  if (isAdmin) return true;
  const { rows } = await query<{ allowed: boolean }>(
    `SELECT (
       EXISTS (SELECT 1 FROM collections WHERE id = $1 AND owner_user_id = $2)
       OR EXISTS (SELECT 1 FROM collection_members WHERE collection_id = $1 AND user_id = $2)
     ) AS allowed`,
    [collectionId, userId],
  );
  return rows[0]?.allowed ?? false;
}

export interface CollectionMember {
  userId: string;
  email: string;
  name: string;
  addedAt: string;
}

export async function listCollectionMembers(collectionId: string): Promise<CollectionMember[]> {
  const { rows } = await query<{
    user_id: string;
    email: string;
    name: string;
    added_at: Date;
  }>(
    `SELECT u.id AS user_id, u.email, u.name, m.added_at
     FROM collection_members m
     JOIN users u ON u.id = m.user_id
     WHERE m.collection_id = $1
     ORDER BY u.name ASC`,
    [collectionId],
  );
  return rows.map((r) => ({
    userId: r.user_id,
    email: r.email,
    name: r.name,
    addedAt: r.added_at.toISOString(),
  }));
}

export async function addCollectionMember(
  collectionId: string,
  userId: string,
): Promise<boolean> {
  const { rowCount } = await query(
    `INSERT INTO collection_members (collection_id, user_id)
     VALUES ($1, $2)
     ON CONFLICT (collection_id, user_id) DO NOTHING`,
    [collectionId, userId],
  );
  return (rowCount ?? 0) > 0;
}

export async function removeCollectionMember(
  collectionId: string,
  userId: string,
): Promise<boolean> {
  const { rowCount } = await query(
    'DELETE FROM collection_members WHERE collection_id = $1 AND user_id = $2',
    [collectionId, userId],
  );
  return (rowCount ?? 0) > 0;
}

export async function getCollectionById(id: string): Promise<Collection | null> {
  const { rows } = await query<CollectionRow>(`${BASE_SELECT} WHERE c.id = $1`, [id]);
  return rows[0] ? rowToCollection(rows[0]) : null;
}

export async function getCollectionWithFonts(id: string): Promise<CollectionWithFonts | null> {
  const collection = await getCollectionById(id);
  if (!collection) return null;

  const { rows: fontRows } = await query<
    Parameters<typeof rowToFont>[0] & { sort_order: number; added_at: Date }
  >(
    `SELECT f.*, cf.sort_order, cf.added_at
     FROM collection_fonts cf
     INNER JOIN fonts f ON f.id = cf.font_id
     WHERE cf.collection_id = $1
     ORDER BY cf.sort_order ASC, f.family_name ASC`,
    [id],
  );

  const fonts: CollectionFontEntry[] = fontRows.map((r) => ({
    ...rowToFont(r),
    sortOrder: r.sort_order,
    addedAt: r.added_at.toISOString(),
  }));

  return { ...collection, fonts };
}

export interface CreateCollectionInput {
  name: string;
  description?: string | null;
  ownerUserId: string;
  outputProfile?: OutputProfile | null;
}

export async function createCollection(input: CreateCollectionInput): Promise<Collection> {
  const { rows } = await query<CollectionRow>(
    `INSERT INTO collections (name, description, owner_user_id, output_profile)
     VALUES ($1, $2, $3, $4)
     RETURNING *, 0 AS font_count, 0 AS member_count`,
    [input.name, input.description ?? null, input.ownerUserId, input.outputProfile ?? null],
  );
  return rowToCollection(rows[0]);
}

export interface UpdateCollectionInput {
  name?: string;
  description?: string | null;
  outputProfile?: OutputProfile | null;
}

export async function updateCollection(id: string, input: UpdateCollectionInput): Promise<Collection | null> {
  const set: string[] = [];
  const values: unknown[] = [];
  let p = 0;
  if (input.name !== undefined) {
    set.push(`name = $${++p}`);
    values.push(input.name);
  }
  if (input.description !== undefined) {
    set.push(`description = $${++p}`);
    values.push(input.description);
  }
  if (input.outputProfile !== undefined) {
    set.push(`output_profile = $${++p}`);
    values.push(input.outputProfile);
  }
  if (set.length === 0) return getCollectionById(id);

  values.push(id);
  const { rows } = await query<CollectionRow>(
    `UPDATE collections SET ${set.join(', ')} WHERE id = $${++p}
     RETURNING *,
       (SELECT count(*)::int FROM collection_fonts WHERE collection_id = collections.id) AS font_count,
       (SELECT count(*)::int FROM collection_members WHERE collection_id = collections.id) AS member_count`,
    values,
  );
  return rows[0] ? rowToCollection(rows[0]) : null;
}

export async function deleteCollection(id: string): Promise<boolean> {
  const { rowCount } = await query('DELETE FROM collections WHERE id = $1', [id]);
  return (rowCount ?? 0) > 0;
}

export async function addFontToCollection(
  collectionId: string,
  fontId: string,
  sortOrder?: number,
): Promise<boolean> {
  return withTransaction(async (client) => {
    let nextSort = sortOrder;
    if (nextSort === undefined) {
      const { rows } = await client.query<{ max: number | null }>(
        'SELECT max(sort_order) AS max FROM collection_fonts WHERE collection_id = $1',
        [collectionId],
      );
      nextSort = (rows[0]?.max ?? -1) + 1;
    }
    const { rowCount } = await client.query(
      `INSERT INTO collection_fonts (collection_id, font_id, sort_order)
       VALUES ($1, $2, $3)
       ON CONFLICT (collection_id, font_id) DO NOTHING`,
      [collectionId, fontId, nextSort],
    );
    if ((rowCount ?? 0) > 0) {
      await client.query('UPDATE collections SET updated_at = now() WHERE id = $1', [collectionId]);
    }
    return (rowCount ?? 0) > 0;
  });
}

export async function removeFontFromCollection(collectionId: string, fontId: string): Promise<boolean> {
  return withTransaction(async (client) => {
    const { rowCount } = await client.query(
      'DELETE FROM collection_fonts WHERE collection_id = $1 AND font_id = $2',
      [collectionId, fontId],
    );
    if ((rowCount ?? 0) > 0) {
      await client.query('UPDATE collections SET updated_at = now() WHERE id = $1', [collectionId]);
    }
    return (rowCount ?? 0) > 0;
  });
}

export async function reorderCollectionFonts(
  collectionId: string,
  orderedFontIds: string[],
): Promise<void> {
  await withTransaction(async (client) => {
    for (let i = 0; i < orderedFontIds.length; i++) {
      await client.query(
        'UPDATE collection_fonts SET sort_order = $1 WHERE collection_id = $2 AND font_id = $3',
        [i, collectionId, orderedFontIds[i]],
      );
    }
    await client.query('UPDATE collections SET updated_at = now() WHERE id = $1', [collectionId]);
  });
}

export async function countCollections(): Promise<number> {
  const { rows } = await query<{ count: number }>('SELECT count(*)::int AS count FROM collections');
  return rows[0]?.count ?? 0;
}
