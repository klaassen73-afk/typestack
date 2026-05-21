import { query, withTransaction } from '../db/pool';
import type {
  ActivationEvent,
  ActivationMode,
  ActivationTrigger,
  ActiveFontEntry,
  ActivationState,
  ActivationAction,
  CurrentAutoApp,
  FontSource,
} from '@shared/types';

interface ActiveRow {
  font_id: string;
  activated_at: Date;
  triggered_by: ActivationTrigger;
  mode: ActivationMode;
  source: FontSource;
  file_path: string | null;
  family_name: string;
  subfamily: string | null;
}

interface EventRow {
  id: string;
  user_id: string;
  font_id: string;
  family_name: string | null;
  subfamily: string | null;
  action: ActivationAction;
  app_name: string | null;
  triggered_by: ActivationTrigger;
  created_at: Date;
}

export async function getActivationState(userId: string): Promise<ActivationState> {
  const { rows } = await query<ActiveRow>(
    `SELECT ufa.font_id, ufa.activated_at, ufa.triggered_by, ufa.mode,
            f.source, f.file_path, f.family_name, f.subfamily
     FROM user_font_activations ufa
     INNER JOIN fonts f ON f.id = ufa.font_id
     WHERE ufa.user_id = $1
     ORDER BY ufa.activated_at DESC`,
    [userId],
  );
  const activeFonts: ActiveFontEntry[] = rows.map((r) => ({
    fontId: r.font_id,
    activatedAt: r.activated_at.toISOString(),
    triggeredBy: r.triggered_by,
    mode: r.mode,
    source: r.source,
    filePath: r.file_path,
    familyName: r.family_name,
    subfamily: r.subfamily,
  }));

  // Surface the most recent auto-activation app while any auto/temp font is
  // still active. Drives the "Auto-activated by X" toolbar badge.
  let currentAutoApp: CurrentAutoApp | null = null;
  const hasAutoTemp = activeFonts.some(
    (f) => f.triggeredBy === 'auto' && f.mode === 'temporary',
  );
  if (hasAutoTemp) {
    const { rows: autoRows } = await query<{ app_name: string | null; created_at: Date }>(
      `SELECT app_name, created_at
       FROM activation_events
       WHERE user_id = $1
         AND action = 'activate'
         AND triggered_by = 'auto'
         AND app_name IS NOT NULL
       ORDER BY created_at DESC
       LIMIT 1`,
      [userId],
    );
    const row = autoRows[0];
    if (row && row.app_name) {
      currentAutoApp = { appName: row.app_name, at: row.created_at.toISOString() };
    }
  }

  return {
    userId,
    activeFonts,
    lastUpdatedAt: activeFonts[0]?.activatedAt ?? null,
    currentAutoApp,
  };
}

/**
 * Activate fonts for a user. Non-existent font IDs are silently dropped.
 * Returns the list of font IDs that were actually applied.
 * Adobe-source fonts are still recorded here — the desktop client filters them
 * out when calling CTFontManagerRegisterFontsForURL (per project decision).
 */
export async function activateFonts(input: {
  userId: string;
  fontIds: string[];
  triggeredBy: ActivationTrigger;
  mode: ActivationMode;
  appName?: string | null;
}): Promise<string[]> {
  if (input.fontIds.length === 0) return [];

  return withTransaction(async (client) => {
    const { rows: valid } = await client.query<{ id: string }>(
      'SELECT id FROM fonts WHERE id = ANY($1::uuid[])',
      [input.fontIds],
    );
    const validIds = valid.map((r) => r.id);
    if (validIds.length === 0) return [];

    await client.query(
      `INSERT INTO user_font_activations (user_id, font_id, activated_at, triggered_by, mode)
       SELECT $1, fid, now(), $3, $4
       FROM unnest($2::uuid[]) AS fid
       ON CONFLICT (user_id, font_id)
       DO UPDATE SET activated_at = now(),
                     triggered_by = EXCLUDED.triggered_by,
                     mode = EXCLUDED.mode`,
      [input.userId, validIds, input.triggeredBy, input.mode],
    );

    await client.query(
      `INSERT INTO activation_events (user_id, font_id, action, triggered_by, app_name)
       SELECT $1, fid, 'activate', $3, $4
       FROM unnest($2::uuid[]) AS fid`,
      [input.userId, validIds, input.triggeredBy, input.appName ?? null],
    );

    return validIds;
  });
}

export async function clearTemporaryActivations(userId: string): Promise<string[]> {
  return withTransaction(async (client) => {
    const { rows } = await client.query<{ font_id: string }>(
      `DELETE FROM user_font_activations
       WHERE user_id = $1 AND mode = 'temporary'
       RETURNING font_id`,
      [userId],
    );
    const removed = rows.map((r) => r.font_id);
    if (removed.length === 0) return [];
    await client.query(
      `INSERT INTO activation_events (user_id, font_id, action, triggered_by, app_name)
       SELECT $1, fid, 'deactivate', 'auto', 'session-end'
       FROM unnest($2::uuid[]) AS fid`,
      [userId, removed],
    );
    return removed;
  });
}

/**
 * Clear only fonts that were auto-temporarily activated. Manual-temporary
 * activations (mode=temporary, triggered_by!='auto') are left in place so
 * the user's explicit choices survive app switches. Permanent activations
 * are never touched.
 *
 * `keepFontIds` lets the auto-apply flow keep entries that the new rule set
 * will re-activate anyway — avoids a churning deactivate→reactivate cycle
 * and the extra activation_events that would generate.
 */
export async function clearAutoTemporary(
  userId: string,
  keepFontIds: string[] = [],
  appName: string | null = null,
): Promise<string[]> {
  return withTransaction(async (client) => {
    const { rows } = await client.query<{ font_id: string }>(
      `DELETE FROM user_font_activations
       WHERE user_id = $1
         AND mode = 'temporary'
         AND triggered_by = 'auto'
         AND NOT (font_id = ANY($2::uuid[]))
       RETURNING font_id`,
      [userId, keepFontIds],
    );
    const removed = rows.map((r) => r.font_id);
    if (removed.length === 0) return [];
    await client.query(
      `INSERT INTO activation_events (user_id, font_id, action, triggered_by, app_name)
       SELECT $1, fid, 'deactivate', 'auto', $3
       FROM unnest($2::uuid[]) AS fid`,
      [userId, removed, appName],
    );
    return removed;
  });
}

export async function deactivateFonts(input: {
  userId: string;
  fontIds: string[];
  triggeredBy: ActivationTrigger;
  appName?: string | null;
}): Promise<string[]> {
  if (input.fontIds.length === 0) return [];

  return withTransaction(async (client) => {
    const { rows: removed } = await client.query<{ font_id: string }>(
      `DELETE FROM user_font_activations
       WHERE user_id = $1 AND font_id = ANY($2::uuid[])
       RETURNING font_id`,
      [input.userId, input.fontIds],
    );
    const removedIds = removed.map((r) => r.font_id);
    if (removedIds.length === 0) return [];

    await client.query(
      `INSERT INTO activation_events (user_id, font_id, action, triggered_by, app_name)
       SELECT $1, fid, 'deactivate', $3, $4
       FROM unnest($2::uuid[]) AS fid`,
      [input.userId, removedIds, input.triggeredBy, input.appName ?? null],
    );

    return removedIds;
  });
}

export async function listActivationEvents(
  userId: string,
  limit = 100,
): Promise<ActivationEvent[]> {
  const { rows } = await query<EventRow>(
    `SELECT e.id, e.user_id, e.font_id, e.action, e.app_name, e.triggered_by, e.created_at,
            f.family_name, f.subfamily
     FROM activation_events e
     LEFT JOIN fonts f ON f.id = e.font_id
     WHERE e.user_id = $1
     ORDER BY e.created_at DESC
     LIMIT $2`,
    [userId, limit],
  );
  return rows.map((r) => ({
    id: r.id,
    userId: r.user_id,
    fontId: r.font_id,
    familyName: r.family_name,
    subfamily: r.subfamily,
    action: r.action,
    appName: r.app_name,
    triggeredBy: r.triggered_by,
    createdAt: r.created_at.toISOString(),
  }));
}

export async function upsertSyncState(input: {
  userId: string;
  machineId: string;
  clientVersion?: string | null;
  platform?: string | null;
}): Promise<void> {
  await query(
    `INSERT INTO sync_state (user_id, machine_id, last_sync_at, client_version, platform)
     VALUES ($1, $2, now(), $3, $4)
     ON CONFLICT (user_id, machine_id)
     DO UPDATE SET last_sync_at = now(),
                   client_version = COALESCE(EXCLUDED.client_version, sync_state.client_version),
                   platform = COALESCE(EXCLUDED.platform, sync_state.platform)`,
    [input.userId, input.machineId, input.clientVersion ?? null, input.platform ?? null],
  );
}
