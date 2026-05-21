import {
  activateFonts as activateInDb,
  clearAutoTemporary,
  clearTemporaryActivations as clearTempInDb,
  deactivateFonts as deactivateInDb,
  getActivationState,
  listActivationEvents,
  upsertSyncState,
} from '../models/activation';
import { findEnabledRulesForApp } from '../models/autoActivationRule';
import { getFontById } from '../models/font';
import { query } from '../db/pool';
import { redis } from '../redis/client';
import { NotFoundError } from '../lib/errors';
import type {
  ActivationEvent,
  ActivationMode,
  ActivationState,
  ActivationTrigger,
  AutoActivationApplyResult,
} from '@shared/types';

export const userChannel = (userId: string): string => `activation:user:${userId}`;

async function publishChange(userId: string): Promise<void> {
  try {
    await redis.publish(userChannel(userId), JSON.stringify({ at: new Date().toISOString() }));
  } catch (err) {
    // eslint-disable-next-line no-console
    console.error('[activation] publish failed', err);
  }
}

export async function getStateForUser(userId: string): Promise<ActivationState> {
  return getActivationState(userId);
}

export async function activate(input: {
  userId: string;
  fontIds: string[];
  triggeredBy: ActivationTrigger;
  mode: ActivationMode;
  appName?: string | null;
}): Promise<{ activated: string[]; state: ActivationState }> {
  const activated = await activateInDb(input);
  const state = await getActivationState(input.userId);
  if (activated.length > 0) await publishChange(input.userId);
  return { activated, state };
}

export async function clearTemporary(
  userId: string,
): Promise<{ cleared: string[]; state: ActivationState }> {
  const cleared = await clearTempInDb(userId);
  const state = await getActivationState(userId);
  if (cleared.length > 0) await publishChange(userId);
  return { cleared, state };
}

export async function deactivate(input: {
  userId: string;
  fontIds: string[];
  triggeredBy: ActivationTrigger;
  appName?: string | null;
}): Promise<{ deactivated: string[]; state: ActivationState }> {
  const deactivated = await deactivateInDb(input);
  const state = await getActivationState(input.userId);
  if (deactivated.length > 0) await publishChange(input.userId);
  return { deactivated, state };
}

export async function activateCollection(input: {
  userId: string;
  collectionId: string;
  appName?: string | null;
}): Promise<{ collectionId: string; activated: string[]; state: ActivationState }> {
  const fontIds = await fontIdsInCollection(input.collectionId);
  if (fontIds.length === 0) {
    return {
      collectionId: input.collectionId,
      activated: [],
      state: await getActivationState(input.userId),
    };
  }
  const result = await activate({
    userId: input.userId,
    fontIds,
    triggeredBy: 'collection',
    mode: 'permanent',
    appName: input.appName,
  });
  return { collectionId: input.collectionId, ...result };
}

export async function deactivateCollection(input: {
  userId: string;
  collectionId: string;
  appName?: string | null;
}): Promise<{ collectionId: string; deactivated: string[]; state: ActivationState }> {
  const fontIds = await fontIdsInCollection(input.collectionId);
  if (fontIds.length === 0) {
    return {
      collectionId: input.collectionId,
      deactivated: [],
      state: await getActivationState(input.userId),
    };
  }
  const result = await deactivate({
    userId: input.userId,
    fontIds,
    triggeredBy: 'collection',
    appName: input.appName,
  });
  return { collectionId: input.collectionId, ...result };
}

async function fontIdsInCollection(collectionId: string): Promise<string[]> {
  const { rows } = await query<{ font_id: string }>(
    'SELECT font_id FROM collection_fonts WHERE collection_id = $1 ORDER BY sort_order ASC',
    [collectionId],
  );
  return rows.map((r) => r.font_id);
}

/**
 * Frontmost-app change handler. Looks up enabled rules for (user, bundleId),
 * unions the targeted collections' fonts, deactivates any prior auto/temporary
 * activations that aren't in the new set, and inserts the new set as
 * (triggered_by='auto', mode='temporary'). If no rules match, the prior
 * auto-temporary set is simply cleared.
 */
export async function applyAutoForApp(input: {
  userId: string;
  bundleId: string;
  appName?: string | null;
}): Promise<AutoActivationApplyResult> {
  const appName = input.appName ?? null;
  const rules = await findEnabledRulesForApp(input.userId, input.bundleId);

  const targetFontIds = rules.length > 0
    ? await fontIdsAcrossCollections(rules.map((r) => r.collectionId))
    : [];

  const deactivated = await clearAutoTemporary(input.userId, targetFontIds, appName);

  let activated: string[] = [];
  if (targetFontIds.length > 0) {
    activated = await activateInDb({
      userId: input.userId,
      fontIds: targetFontIds,
      triggeredBy: 'auto',
      mode: 'temporary',
      appName,
    });
  }

  if (activated.length > 0 || deactivated.length > 0) {
    await publishChange(input.userId);
  }

  return {
    bundleId: input.bundleId,
    appName,
    matchedRuleIds: rules.map((r) => r.id),
    activated,
    deactivated,
    state: await getActivationState(input.userId),
  };
}

async function fontIdsAcrossCollections(collectionIds: string[]): Promise<string[]> {
  if (collectionIds.length === 0) return [];
  const { rows } = await query<{ font_id: string }>(
    `SELECT DISTINCT font_id FROM collection_fonts WHERE collection_id = ANY($1::uuid[])`,
    [collectionIds],
  );
  return rows.map((r) => r.font_id);
}

export async function recordSync(input: {
  userId: string;
  machineId: string;
  clientVersion?: string | null;
  platform?: string | null;
}): Promise<ActivationState> {
  await upsertSyncState(input);
  return getActivationState(input.userId);
}

export async function getRecentEvents(userId: string, limit = 100): Promise<ActivationEvent[]> {
  return listActivationEvents(userId, limit);
}

export async function ensureFontExists(fontId: string): Promise<void> {
  const font = await getFontById(fontId);
  if (!font) throw new NotFoundError('Font');
}
