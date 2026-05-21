import { query, withTransaction } from '../db/pool';
import type { Font, FontSource, FontCategory } from '@shared/types';

interface FontRow {
  id: string;
  family_name: string;
  subfamily: string | null;
  postscript_name: string | null;
  source: FontSource;
  source_id: string | null;
  file_path: string | null;
  category: FontCategory | null;
  tags: string[];
  variable_axes: Font['variableAxes'];
  is_active: boolean;
  metadata: Font['metadata'];
  created_at: Date;
  updated_at: Date;
}

export function rowToFont(row: FontRow): Font {
  return {
    id: row.id,
    familyName: row.family_name,
    subfamily: row.subfamily,
    postscriptName: row.postscript_name,
    source: row.source,
    sourceId: row.source_id,
    filePath: row.file_path,
    category: row.category,
    tags: row.tags,
    variableAxes: row.variable_axes,
    isActive: row.is_active,
    metadata: row.metadata,
    createdAt: row.created_at.toISOString(),
    updatedAt: row.updated_at.toISOString(),
  };
}

export interface FontListFilters {
  source?: FontSource;
  category?: FontCategory;
  tag?: string;
  search?: string;
  variable?: boolean;
  active?: boolean;
  userActiveFor?: string; // user id — restrict to fonts active for this user
  /**
   * If set, restrict the result to fonts in at least one collection the user
   * owns or is a member of. Admin callers pass `undefined` to see everything.
   */
  accessibleByUser?: string;
  /** If set, restrict the result to fonts inside this specific collection. */
  collectionId?: string;
  /** If set, restrict to fonts the user has starred. */
  favoritedBy?: string;
}

/**
 * SQL EXISTS fragment that restricts `fonts.id` (referenced as the supplied
 * alias) to rows the user can see via collection ownership/membership.
 * Caller appends two parameters to its values array in the same order: the
 * userId twice (one per EXISTS subquery branch — owner OR member).
 */
/**
 * True when the user is allowed to see this font.
 *
 * Library membership only gates `source = 'local'` fonts (the team's curated /
 * licensed typefaces). Subscription (adobe/google) and OS-provided
 * (system/user-installed) sources are always visible to any authenticated
 * user — those represent fonts everyone already has access to through other
 * channels (Adobe CC subscription, open-source license, macOS install).
 *
 * Admin callers bypass this check at the controller layer.
 */
export async function userCanAccessFont(userId: string, fontId: string): Promise<boolean> {
  const { rows } = await query<{ ok: boolean }>(
    `SELECT (
       (SELECT source FROM fonts WHERE id = $1) IN ('adobe', 'google', 'system', 'user-installed')
       OR EXISTS (
         SELECT 1 FROM collection_fonts cf
         INNER JOIN collections c ON c.id = cf.collection_id
         WHERE cf.font_id = $1
           AND (c.owner_user_id = $2
             OR EXISTS (
               SELECT 1 FROM collection_members m
               WHERE m.collection_id = c.id AND m.user_id = $2
             ))
       )
     ) AS ok`,
    [fontId, userId],
  );
  return rows[0]?.ok ?? false;
}

function accessibleFontExistsSql(alias: string, ownerPh: string, memberPh: string): string {
  // `alias` is "f.id" or "fonts.id" — derive the table reference so we can
  // also check the source column on the same row.
  const tableRef = alias.endsWith('.id') ? alias.slice(0, -3) : 'fonts';
  return `(
    ${tableRef}.source IN ('adobe', 'google', 'system', 'user-installed')
    OR EXISTS (
      SELECT 1 FROM collection_fonts cf
      INNER JOIN collections c ON c.id = cf.collection_id
      WHERE cf.font_id = ${alias}
        AND (c.owner_user_id = ${ownerPh}
          OR EXISTS (
            SELECT 1 FROM collection_members m
            WHERE m.collection_id = c.id AND m.user_id = ${memberPh}
          ))
    )
  )`;
}

export interface FontListOptions extends FontListFilters {
  page: number;
  pageSize: number;
  sort: 'name' | 'recent' | 'activated';
}

export async function listFonts(opts: FontListOptions): Promise<{ fonts: Font[]; total: number }> {
  const conditions: string[] = [];
  const values: unknown[] = [];
  let p = 0;
  const ph = () => `$${++p}`;

  if (opts.source) {
    conditions.push(`f.source = ${ph()}`);
    values.push(opts.source);
  }
  if (opts.category) {
    conditions.push(`f.category = ${ph()}`);
    values.push(opts.category);
  }
  if (opts.tag) {
    conditions.push(`${ph()} = ANY(f.tags)`);
    values.push(opts.tag);
  }
  if (opts.search) {
    const a = ph();
    const b = ph();
    conditions.push(`(f.family_name ILIKE ${a} OR f.postscript_name ILIKE ${b})`);
    const term = `%${opts.search.replace(/[%_]/g, '\\$&')}%`;
    values.push(term, term);
  }
  if (opts.variable !== undefined) {
    conditions.push(opts.variable ? 'f.variable_axes IS NOT NULL' : 'f.variable_axes IS NULL');
  }
  if (opts.active !== undefined) {
    conditions.push(`f.is_active = ${ph()}`);
    values.push(opts.active);
  }
  if (opts.accessibleByUser) {
    conditions.push(accessibleFontExistsSql('f.id', ph(), ph()));
    values.push(opts.accessibleByUser, opts.accessibleByUser);
  }
  if (opts.collectionId) {
    conditions.push(
      `EXISTS (SELECT 1 FROM collection_fonts cf WHERE cf.font_id = f.id AND cf.collection_id = ${ph()})`,
    );
    values.push(opts.collectionId);
  }
  if (opts.favoritedBy) {
    conditions.push(
      `EXISTS (SELECT 1 FROM user_font_favorites uf WHERE uf.font_id = f.id AND uf.user_id = ${ph()})`,
    );
    values.push(opts.favoritedBy);
  }

  let joinSql = '';
  if (opts.userActiveFor) {
    joinSql = `INNER JOIN user_font_activations ufa ON ufa.font_id = f.id AND ufa.user_id = ${ph()}`;
    values.push(opts.userActiveFor);
  }

  const where = conditions.length ? `WHERE ${conditions.join(' AND ')}` : '';

  let orderBy = 'f.family_name ASC, f.subfamily ASC NULLS FIRST';
  if (opts.sort === 'recent') orderBy = 'f.created_at DESC';
  else if (opts.sort === 'activated') {
    orderBy = `(SELECT count(*) FROM activation_events WHERE font_id = f.id AND action = 'activate') DESC, f.family_name ASC`;
  }

  const offset = (opts.page - 1) * opts.pageSize;
  const listSql = `
    SELECT f.*
    FROM fonts f
    ${joinSql}
    ${where}
    ORDER BY ${orderBy}
    LIMIT ${ph()} OFFSET ${ph()}
  `;
  values.push(opts.pageSize, offset);

  const countSql = `SELECT count(*)::int AS total FROM fonts f ${joinSql} ${where}`;
  const countValues = values.slice(0, values.length - 2);

  const [list, count] = await Promise.all([
    query<FontRow>(listSql, values),
    query<{ total: number }>(countSql, countValues),
  ]);

  return {
    fonts: list.rows.map(rowToFont),
    total: count.rows[0]?.total ?? 0,
  };
}

export interface FamilyVariant {
  id: string;
  subfamily: string | null;
  origFamilyName: string;        // family_name as recorded in the font's name table
  category: FontCategory | null;
  filePath: string | null;
}

export interface FamilyGroup {
  familyName: string;            // root family — modifier suffixes stripped
  source: FontSource;
  variantCount: number;
  primaryId: string;             // best id to use for the click-through preview (Regular if available)
  category: FontCategory | null;
  variants: FamilyVariant[];
}

// Foundries routinely bake weight/width/style modifiers into the family name
// itself (e.g. "Helvetica Now Display Cn Blk Hai"), which prevents simple
// GROUP BY family_name from collapsing a typeface back together. This regex
// matches one-or-more recognized modifier tokens anchored at the end of the
// string, case-insensitively. Tokens like "Display"/"Text"/"Micro" are
// intentionally NOT in the list because they're optical-size sub-typefaces
// that the foundry intends to be separate.
const MODIFIER_TOKENS = [
  // weights
  'thin', 'thi', 'th', 'hairline', 'hai', 'super',
  'extralight', 'extra ?light', 'ext ?light', 'extlt', 'xlight', 'xlt', 'ultralight', 'ulight',
  'light', 'lt',
  'book', 'regular', 'rg', 'roman',
  'medium', 'med', 'md',
  'semibold', 'semi ?bold', 'demibold', 'demi ?bold', 'demi', 'sb',
  'bold', 'bd',
  'extrabold', 'extra ?bold', 'ext ?bold', 'extbd', 'xbold', 'xbd', 'ebold',
  'extrablack', 'extra ?black', 'ext ?black', 'extbk', 'xblack', 'xbk',
  'heavy', 'hvy',
  'black', 'blk', 'bl',
  'ultra',
  // widths
  'condensed', 'cond', 'cnd', 'cn',
  'compressed', 'cpsd',
  'narrow',
  'wide', 'extended', 'expanded', 'ext', 'exp',
  // styles
  'italic', 'it', 'ital',
  'oblique', 'obl',
];
const MODIFIER_RE = `(\\s+(${MODIFIER_TOKENS.join('|')}))+$`;
const ROOT_FAMILY_SQL = `COALESCE(NULLIF(btrim(regexp_replace(family_name, '${MODIFIER_RE}', '', 'gi')), ''), family_name)`;

/**
 * Paginated list of font FAMILIES rather than individual variants.
 * Group key is (root_family, source), where root_family strips recognized
 * weight/width/style modifier suffixes so every "Helvetica Now Display *"
 * cut collapses into a single Helvetica Now Display entry.
 */
export async function listFontFamilies(
  opts: FontListOptions,
): Promise<{ families: FamilyGroup[]; total: number }> {
  const conditions: string[] = [];
  const values: unknown[] = [];
  let p = 0;
  const ph = (): string => `$${++p}`;

  if (opts.source) {
    conditions.push(`source = ${ph()}`);
    values.push(opts.source);
  }
  if (opts.category) {
    conditions.push(`category = ${ph()}`);
    values.push(opts.category);
  }
  if (opts.tag) {
    conditions.push(`${ph()} = ANY(tags)`);
    values.push(opts.tag);
  }
  if (opts.search) {
    const a = ph();
    const b = ph();
    conditions.push(`(family_name ILIKE ${a} OR postscript_name ILIKE ${b})`);
    const term = `%${opts.search.replace(/[%_]/g, '\\$&')}%`;
    values.push(term, term);
  }
  if (opts.variable !== undefined) {
    conditions.push(opts.variable ? 'variable_axes IS NOT NULL' : 'variable_axes IS NULL');
  }
  if (opts.active !== undefined) {
    conditions.push(`is_active = ${ph()}`);
    values.push(opts.active);
  }
  if (opts.accessibleByUser) {
    conditions.push(accessibleFontExistsSql('fonts.id', ph(), ph()));
    values.push(opts.accessibleByUser, opts.accessibleByUser);
  }
  if (opts.collectionId) {
    conditions.push(
      `EXISTS (SELECT 1 FROM collection_fonts cf WHERE cf.font_id = fonts.id AND cf.collection_id = ${ph()})`,
    );
    values.push(opts.collectionId);
  }
  if (opts.favoritedBy) {
    conditions.push(
      `EXISTS (SELECT 1 FROM user_font_favorites uf WHERE uf.font_id = fonts.id AND uf.user_id = ${ph()})`,
    );
    values.push(opts.favoritedBy);
  }
  // userActiveFor is intentionally not supported in family mode (we'd need a
  // semi-join); the FontBrowser computes active state on the client.

  const where = conditions.length ? `WHERE ${conditions.join(' AND ')}` : '';

  let orderBy = 'lower(root_family) ASC';
  if (opts.sort === 'recent') orderBy = 'max(created_at) DESC';
  else if (opts.sort === 'activated') {
    orderBy = `(SELECT count(*) FROM activation_events e
                INNER JOIN fonts f2 ON f2.id = e.font_id
                WHERE ${ROOT_FAMILY_SQL.replace(/family_name/g, 'f2.family_name')} = root_family
                  AND f2.source = base.source
                  AND e.action = 'activate') DESC, lower(root_family) ASC`;
  }

  const offset = (opts.page - 1) * opts.pageSize;
  const listSql = `
    WITH base AS (
      SELECT
        ${ROOT_FAMILY_SQL} AS root_family,
        family_name,
        source,
        id,
        subfamily,
        category,
        file_path,
        created_at
      FROM fonts
      ${where}
    )
    SELECT
      root_family,
      source,
      count(*)::int AS variant_count,
      (array_agg(category) FILTER (WHERE category IS NOT NULL))[1] AS category,
      max(created_at) AS latest_created_at,
      json_agg(
        json_build_object(
          'id', id,
          'subfamily', subfamily,
          'origFamilyName', family_name,
          'category', category,
          'filePath', file_path
        )
        ORDER BY
          -- regular cuts of the canonical family first, then by file name
          (CASE WHEN lower(family_name) = lower(root_family) AND subfamily = 'Regular' THEN 0 ELSE 1 END),
          lower(family_name),
          lower(coalesce(subfamily, ''))
      ) AS variants
    FROM base
    GROUP BY root_family, source
    ORDER BY ${orderBy}
    LIMIT ${ph()} OFFSET ${ph()}
  `;
  values.push(opts.pageSize, offset);

  const countSql = `
    SELECT count(*)::int AS total FROM (
      SELECT 1 FROM fonts ${where} GROUP BY ${ROOT_FAMILY_SQL}, source
    ) g
  `;
  const countValues = values.slice(0, values.length - 2);

  interface Row {
    root_family: string;
    source: FontSource;
    variant_count: number;
    category: FontCategory | null;
    variants: Array<{
      id: string;
      subfamily: string | null;
      origFamilyName: string;
      category: FontCategory | null;
      filePath: string | null;
    }>;
  }

  const [list, count] = await Promise.all([
    query<Row>(listSql, values),
    query<{ total: number }>(countSql, countValues),
  ]);

  const families: FamilyGroup[] = list.rows.map((r) => {
    const variants = r.variants ?? [];
    // Prefer a variant whose origFamilyName matches the root and subfamily=Regular.
    // Falls back to anything with subfamily=Regular, then the first entry.
    const primary =
      variants.find(
        (v) => v.origFamilyName.toLowerCase() === r.root_family.toLowerCase() && v.subfamily === 'Regular',
      ) ??
      variants.find((v) => v.subfamily === 'Regular') ??
      variants[0];
    return {
      familyName: r.root_family,
      source: r.source,
      variantCount: r.variant_count,
      primaryId: primary?.id ?? '',
      category: r.category,
      variants,
    };
  });

  return { families, total: count.rows[0]?.total ?? 0 };
}

export async function getFontById(id: string): Promise<Font | null> {
  const { rows } = await query<FontRow>('SELECT * FROM fonts WHERE id = $1', [id]);
  return rows[0] ? rowToFont(rows[0]) : null;
}

export interface CreateFontInput {
  familyName: string;
  subfamily?: string | null;
  postscriptName?: string | null;
  source: FontSource;
  sourceId?: string | null;
  filePath?: string | null;
  category?: FontCategory | null;
  tags?: string[];
  variableAxes?: Font['variableAxes'];
  metadata?: Font['metadata'];
  sha256?: string | null;
}

export async function insertFont(input: CreateFontInput): Promise<Font> {
  const { rows } = await query<FontRow>(
    `INSERT INTO fonts (family_name, subfamily, postscript_name, source, source_id, file_path, category, tags, variable_axes, metadata, sha256)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8::text[], $9, $10, $11)
     RETURNING *`,
    [
      input.familyName,
      input.subfamily ?? null,
      input.postscriptName ?? null,
      input.source,
      input.sourceId ?? null,
      input.filePath ?? null,
      input.category ?? null,
      input.tags ?? [],
      input.variableAxes ?? null,
      input.metadata ?? null,
      input.sha256 ?? null,
    ],
  );
  return rowToFont(rows[0]);
}

export async function findFontBySha256(sha256: string): Promise<Font | null> {
  const { rows } = await query<FontRow>('SELECT * FROM fonts WHERE sha256 = $1', [sha256]);
  return rows[0] ? rowToFont(rows[0]) : null;
}

export async function upsertFontBySource(input: CreateFontInput & { sourceId: string }): Promise<Font> {
  const { rows } = await query<FontRow>(
    `INSERT INTO fonts (family_name, subfamily, postscript_name, source, source_id, file_path, category, tags, variable_axes, metadata)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8::text[], $9, $10)
     ON CONFLICT (source, source_id) WHERE source_id IS NOT NULL
     DO UPDATE SET
       family_name = EXCLUDED.family_name,
       subfamily = EXCLUDED.subfamily,
       postscript_name = EXCLUDED.postscript_name,
       file_path = EXCLUDED.file_path,
       category = COALESCE(EXCLUDED.category, fonts.category),
       tags = EXCLUDED.tags,
       variable_axes = EXCLUDED.variable_axes,
       metadata = EXCLUDED.metadata
     RETURNING *`,
    [
      input.familyName,
      input.subfamily ?? null,
      input.postscriptName ?? null,
      input.source,
      input.sourceId,
      input.filePath ?? null,
      input.category ?? null,
      input.tags ?? [],
      input.variableAxes ?? null,
      input.metadata ?? null,
    ],
  );
  return rowToFont(rows[0]);
}

export async function deleteFont(id: string): Promise<{ filePath: string | null } | null> {
  return withTransaction(async (client) => {
    const { rows } = await client.query<{ file_path: string | null }>(
      'DELETE FROM fonts WHERE id = $1 RETURNING file_path',
      [id],
    );
    if (rows.length === 0) return null;
    return { filePath: rows[0].file_path };
  });
}

/**
 * Distinct tags with usage counts, optionally scoped to fonts the caller can
 * see. Powers the Tags section in the sidebar and tag autocomplete.
 */
export async function listTagUsage(opts: {
  accessibleByUser?: string;
}): Promise<Array<{ tag: string; count: number }>> {
  const wheres: string[] = ['array_length(fonts.tags, 1) > 0'];
  const values: unknown[] = [];
  let p = 0;
  if (opts.accessibleByUser) {
    wheres.push(accessibleFontExistsSql('fonts.id', `$${++p}`, `$${++p}`));
    values.push(opts.accessibleByUser, opts.accessibleByUser);
  }
  const { rows } = await query<{ tag: string; count: number }>(
    `SELECT tag, count(*)::int AS count
     FROM fonts, unnest(fonts.tags) AS tag
     WHERE ${wheres.join(' AND ')}
     GROUP BY tag
     ORDER BY count DESC, tag ASC
     LIMIT 200`,
    values,
  );
  return rows;
}

export async function addFontTag(fontId: string, tag: string): Promise<string[]> {
  const t = tag.trim().toLowerCase();
  if (!t) {
    const f = await getFontById(fontId);
    return f?.tags ?? [];
  }
  const { rows } = await query<{ tags: string[] }>(
    `UPDATE fonts
     SET tags = (
       SELECT array_agg(DISTINCT x ORDER BY x)
       FROM unnest(array_append(coalesce(tags, ARRAY[]::text[]), $2)) AS x
     )
     WHERE id = $1
     RETURNING tags`,
    [fontId, t],
  );
  return rows[0]?.tags ?? [];
}

export async function removeFontTag(fontId: string, tag: string): Promise<string[]> {
  const t = tag.trim().toLowerCase();
  const { rows } = await query<{ tags: string[] }>(
    `UPDATE fonts
     SET tags = array_remove(tags, $2)
     WHERE id = $1
     RETURNING tags`,
    [fontId, t],
  );
  return rows[0]?.tags ?? [];
}

// Replace every occurrence of `oldTag` with `newTag` across all fonts, deduping
// when a font already had `newTag`. Returns the number of font rows touched.
// Both inputs are trim+lowercased to match the per-font addFontTag contract.
export async function renameTagGlobally(
  oldTag: string,
  newTag: string,
): Promise<{ updatedFonts: number }> {
  const o = oldTag.trim().toLowerCase();
  const n = newTag.trim().toLowerCase();
  if (!o || !n || o === n) return { updatedFonts: 0 };
  const { rowCount } = await query(
    `UPDATE fonts
     SET tags = (
       SELECT array_agg(DISTINCT x ORDER BY x)
       FROM unnest(array_replace(tags, $1, $2)) AS x
     )
     WHERE $1 = ANY(tags)`,
    [o, n],
  );
  return { updatedFonts: rowCount ?? 0 };
}

// Replace every occurrence of any tag in `sources` with `target`, deduping per
// font. Used by the admin merge UI to collapse near-duplicates ("serif" + "Serif"
// after a case mismatch slip) into a single canonical tag.
export async function mergeTagsGlobally(
  sources: string[],
  target: string,
): Promise<{ updatedFonts: number }> {
  const t = target.trim().toLowerCase();
  const srcs = Array.from(new Set(sources.map((s) => s.trim().toLowerCase()).filter((s) => s && s !== t)));
  if (!t || srcs.length === 0) return { updatedFonts: 0 };
  const { rowCount } = await query(
    `UPDATE fonts
     SET tags = (
       SELECT array_agg(DISTINCT x ORDER BY x)
       FROM unnest(
         array(
           SELECT CASE WHEN tag = ANY($1::text[]) THEN $2 ELSE tag END
           FROM unnest(tags) AS tag
         )
       ) AS x
     )
     WHERE tags && $1::text[]`,
    [srcs, t],
  );
  return { updatedFonts: rowCount ?? 0 };
}

export async function deleteTagGlobally(tag: string): Promise<{ updatedFonts: number }> {
  const t = tag.trim().toLowerCase();
  if (!t) return { updatedFonts: 0 };
  const { rowCount } = await query(
    `UPDATE fonts
     SET tags = array_remove(tags, $1)
     WHERE $1 = ANY(tags)`,
    [t],
  );
  return { updatedFonts: rowCount ?? 0 };
}

export async function countFontsBySource(): Promise<Record<FontSource, number>> {
  const { rows } = await query<{ source: FontSource; count: number }>(
    'SELECT source, count(*)::int AS count FROM fonts GROUP BY source',
  );
  const result: Record<FontSource, number> = {
    local: 0,
    adobe: 0,
    google: 0,
    system: 0,
    'user-installed': 0,
  };
  for (const row of rows) result[row.source] = row.count;
  return result;
}

export async function totalFonts(): Promise<number> {
  const { rows } = await query<{ count: number }>('SELECT count(*)::int AS count FROM fonts');
  return rows[0]?.count ?? 0;
}

export async function storageBytes(): Promise<number> {
  // Approximate — file size on disk isn't tracked in the DB. The admin route
  // computes this by walking STORAGE_PATH in the controller layer when needed.
  const { rows } = await query<{ count: number }>(
    `SELECT count(*)::int AS count FROM fonts WHERE file_path IS NOT NULL`,
  );
  return rows[0]?.count ?? 0;
}
