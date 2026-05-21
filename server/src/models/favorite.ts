import { query } from '../db/pool';

export async function listFavoriteFontIds(userId: string): Promise<string[]> {
  const { rows } = await query<{ font_id: string }>(
    'SELECT font_id FROM user_font_favorites WHERE user_id = $1 ORDER BY starred_at DESC',
    [userId],
  );
  return rows.map((r) => r.font_id);
}

export async function isFavorite(userId: string, fontId: string): Promise<boolean> {
  const { rows } = await query<{ ok: boolean }>(
    'SELECT EXISTS(SELECT 1 FROM user_font_favorites WHERE user_id = $1 AND font_id = $2) AS ok',
    [userId, fontId],
  );
  return rows[0]?.ok ?? false;
}

export async function addFavorite(userId: string, fontId: string): Promise<boolean> {
  const { rowCount } = await query(
    `INSERT INTO user_font_favorites (user_id, font_id)
     VALUES ($1, $2)
     ON CONFLICT (user_id, font_id) DO NOTHING`,
    [userId, fontId],
  );
  return (rowCount ?? 0) > 0;
}

export async function removeFavorite(userId: string, fontId: string): Promise<boolean> {
  const { rowCount } = await query(
    'DELETE FROM user_font_favorites WHERE user_id = $1 AND font_id = $2',
    [userId, fontId],
  );
  return (rowCount ?? 0) > 0;
}
