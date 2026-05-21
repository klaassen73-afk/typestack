import { query } from '../db/pool';
import type { Font, FontSource } from '@shared/types';
import { rowToFont } from '../models/font';

/**
 * Look up the best matches for a list of font names a user is missing —
 * typically pasted from an InDesign / Illustrator "missing fonts" dialog.
 *
 * Match strategy, in order of confidence:
 *   1. Exact (case-insensitive) family_name or postscript_name = 1.0
 *   2. Trigram similarity ≥ 0.5 over family_name OR postscript_name
 *
 * Returns up to 4 candidates per query, ordered by score descending. The
 * `accessibleByUser` filter is applied identically to other list endpoints so
 * non-admin users only see fonts they can actually access.
 */

export interface MissingFontMatch {
  font: Font;
  score: number;
  /** How the match was made — useful for the UI to display "exact" badges. */
  via: 'exact' | 'fuzzy';
}

export interface MissingFontResult {
  query: string;
  matches: MissingFontMatch[];
  /** Highest-confidence guess. Null when nothing crossed the threshold. */
  best: MissingFontMatch | null;
}

const SIMILARITY_THRESHOLD = 0.4;
const PER_QUERY_LIMIT = 4;

interface FontRow {
  id: string;
  family_name: string;
  subfamily: string | null;
  postscript_name: string | null;
  source: FontSource;
  source_id: string | null;
  file_path: string | null;
  category: Font['category'];
  tags: string[];
  variable_axes: Font['variableAxes'];
  is_active: boolean;
  metadata: Font['metadata'];
  created_at: Date;
  updated_at: Date;
  score: number;
}

export async function resolveMissingFonts(
  names: string[],
  opts: { accessibleByUser?: string },
): Promise<MissingFontResult[]> {
  const seen = new Set<string>();
  const cleaned = names
    .map((n) => n.trim())
    .filter((n) => n.length > 0)
    .filter((n) => {
      const key = n.toLowerCase();
      if (seen.has(key)) return false;
      seen.add(key);
      return true;
    })
    .slice(0, 50);

  const accessSql = opts.accessibleByUser
    ? `AND (
        source IN ('adobe', 'google', 'system', 'user-installed')
        OR EXISTS (
          SELECT 1 FROM collection_fonts cf
          INNER JOIN collections c ON c.id = cf.collection_id
          WHERE cf.font_id = fonts.id
            AND (c.owner_user_id = $2
              OR EXISTS (
                SELECT 1 FROM collection_members m
                WHERE m.collection_id = c.id AND m.user_id = $2
              ))
        )
      )`
    : '';

  const results: MissingFontResult[] = [];

  for (const name of cleaned) {
    const params: unknown[] = [name];
    if (opts.accessibleByUser) params.push(opts.accessibleByUser);

    const { rows } = await query<FontRow>(
      `SELECT *, GREATEST(
        CASE WHEN lower(family_name) = lower($1) THEN 1.0 ELSE 0 END,
        CASE WHEN postscript_name IS NOT NULL AND lower(postscript_name) = lower($1) THEN 1.0 ELSE 0 END,
        similarity(family_name, $1),
        CASE WHEN postscript_name IS NOT NULL THEN similarity(postscript_name, $1) ELSE 0 END
      ) AS score
      FROM fonts
      WHERE (
          lower(family_name) = lower($1)
          OR (postscript_name IS NOT NULL AND lower(postscript_name) = lower($1))
          OR family_name % $1
          OR (postscript_name IS NOT NULL AND postscript_name % $1)
        )
        ${accessSql}
      ORDER BY score DESC, family_name ASC
      LIMIT ${PER_QUERY_LIMIT}`,
      params,
    );

    const matches: MissingFontMatch[] = rows
      .filter((r) => r.score >= SIMILARITY_THRESHOLD)
      .map((r) => ({
        font: rowToFont(r),
        score: Number(r.score),
        via: r.score >= 0.999 ? 'exact' : 'fuzzy',
      }));

    results.push({
      query: name,
      matches,
      best: matches[0] ?? null,
    });
  }

  return results;
}
