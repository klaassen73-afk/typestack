import { query } from '../db/pool';
import type { AutoActivationRule } from '@shared/types';

interface RuleRow {
  id: string;
  user_id: string;
  bundle_id: string;
  collection_id: string;
  collection_name: string;
  app_name: string | null;
  priority: number;
  enabled: boolean;
  created_at: Date;
  updated_at: Date;
}

function rowToRule(row: RuleRow): AutoActivationRule {
  return {
    id: row.id,
    userId: row.user_id,
    bundleId: row.bundle_id,
    collectionId: row.collection_id,
    collectionName: row.collection_name,
    appName: row.app_name,
    priority: row.priority,
    enabled: row.enabled,
    createdAt: row.created_at.toISOString(),
    updatedAt: row.updated_at.toISOString(),
  };
}

const SELECT = `
  SELECT r.id, r.user_id, r.bundle_id, r.collection_id, c.name AS collection_name,
         r.app_name, r.priority, r.enabled, r.created_at, r.updated_at
  FROM auto_activation_rules r
  INNER JOIN collections c ON c.id = r.collection_id
`;

export async function listRulesForUser(userId: string): Promise<AutoActivationRule[]> {
  const { rows } = await query<RuleRow>(
    `${SELECT}
     WHERE r.user_id = $1
     ORDER BY r.bundle_id ASC, r.priority ASC, r.created_at ASC`,
    [userId],
  );
  return rows.map(rowToRule);
}

export async function listRulesForCollection(
  collectionId: string,
  userId: string,
): Promise<AutoActivationRule[]> {
  const { rows } = await query<RuleRow>(
    `${SELECT}
     WHERE r.collection_id = $1 AND r.user_id = $2
     ORDER BY r.priority ASC, r.created_at ASC`,
    [collectionId, userId],
  );
  return rows.map(rowToRule);
}

export async function getRuleById(ruleId: string): Promise<AutoActivationRule | null> {
  const { rows } = await query<RuleRow>(`${SELECT} WHERE r.id = $1`, [ruleId]);
  return rows[0] ? rowToRule(rows[0]) : null;
}

/**
 * Returns enabled rules that match (user, bundleId), ordered by priority ASC.
 * Used by the auto-activation apply flow.
 */
export async function findEnabledRulesForApp(
  userId: string,
  bundleId: string,
): Promise<AutoActivationRule[]> {
  const { rows } = await query<RuleRow>(
    `${SELECT}
     WHERE r.user_id = $1 AND r.bundle_id = $2 AND r.enabled = true
     ORDER BY r.priority ASC, r.created_at ASC`,
    [userId, bundleId],
  );
  return rows.map(rowToRule);
}

export interface CreateRuleInput {
  userId: string;
  collectionId: string;
  bundleId: string;
  appName?: string | null;
  priority?: number;
  enabled?: boolean;
}

export async function createRule(input: CreateRuleInput): Promise<AutoActivationRule | null> {
  // ON CONFLICT DO NOTHING + RETURNING returns no rows on duplicate; the
  // controller treats that as 409.
  const { rows } = await query<{ id: string }>(
    `INSERT INTO auto_activation_rules
       (user_id, bundle_id, collection_id, app_name, priority, enabled)
     VALUES ($1, $2, $3, $4, $5, $6)
     ON CONFLICT (user_id, bundle_id, collection_id) DO NOTHING
     RETURNING id`,
    [
      input.userId,
      input.bundleId,
      input.collectionId,
      input.appName ?? null,
      input.priority ?? 0,
      input.enabled ?? true,
    ],
  );
  if (rows.length === 0) return null;
  return getRuleById(rows[0].id);
}

export interface UpdateRuleInput {
  bundleId?: string;
  appName?: string | null;
  priority?: number;
  enabled?: boolean;
}

export async function updateRule(
  ruleId: string,
  input: UpdateRuleInput,
): Promise<AutoActivationRule | null> {
  const set: string[] = [];
  const values: unknown[] = [];
  let p = 0;
  if (input.bundleId !== undefined) {
    set.push(`bundle_id = $${++p}`);
    values.push(input.bundleId);
  }
  if (input.appName !== undefined) {
    set.push(`app_name = $${++p}`);
    values.push(input.appName);
  }
  if (input.priority !== undefined) {
    set.push(`priority = $${++p}`);
    values.push(input.priority);
  }
  if (input.enabled !== undefined) {
    set.push(`enabled = $${++p}`);
    values.push(input.enabled);
  }
  if (set.length === 0) return getRuleById(ruleId);
  values.push(ruleId);
  await query(
    `UPDATE auto_activation_rules SET ${set.join(', ')} WHERE id = $${++p}`,
    values,
  );
  return getRuleById(ruleId);
}

export async function deleteRule(ruleId: string): Promise<boolean> {
  const { rowCount } = await query('DELETE FROM auto_activation_rules WHERE id = $1', [ruleId]);
  return (rowCount ?? 0) > 0;
}
