import type { Request, Response } from 'express';
import { ConflictError, ForbiddenError, NotFoundError } from '../lib/errors';
import {
  createRule,
  deleteRule,
  getRuleById,
  listRulesForCollection,
  listRulesForUser,
  updateRule,
} from '../models/autoActivationRule';
import { getCollectionById, userHasCollectionAccess } from '../models/collection';
import type { CreateRuleBody, UpdateRuleBody } from '../validators/autoActivation';

async function assertCollectionVisible(
  collectionId: string,
  userId: string,
  isAdmin: boolean,
): Promise<void> {
  const col = await getCollectionById(collectionId);
  if (!col) throw new NotFoundError('Collection');
  const visible =
    isAdmin || col.ownerUserId === userId || (await userHasCollectionAccess(collectionId, userId, false));
  if (!visible) throw new ForbiddenError('You do not have access to this collection');
}

export async function listMyRulesHandler(req: Request, res: Response): Promise<void> {
  const rules = await listRulesForUser(req.user!.id);
  res.json({ data: rules });
}

export async function listRulesForCollectionHandler(req: Request, res: Response): Promise<void> {
  const collectionId = (req.params as { id: string }).id;
  await assertCollectionVisible(collectionId, req.user!.id, req.user!.role === 'admin');
  const rules = await listRulesForCollection(collectionId, req.user!.id);
  res.json({ data: rules });
}

export async function createRuleHandler(req: Request, res: Response): Promise<void> {
  const collectionId = (req.params as { id: string }).id;
  await assertCollectionVisible(collectionId, req.user!.id, req.user!.role === 'admin');
  const body = req.body as CreateRuleBody;

  const rule = await createRule({
    userId: req.user!.id,
    collectionId,
    bundleId: body.bundleId,
    appName: body.appName ?? null,
    priority: body.priority,
    enabled: body.enabled,
  });
  if (!rule) {
    throw new ConflictError('A rule already exists for this app and collection');
  }
  res.status(201).json(rule);
}

export async function updateRuleHandler(req: Request, res: Response): Promise<void> {
  const ruleId = (req.params as { ruleId: string }).ruleId;
  const existing = await getRuleById(ruleId);
  if (!existing) throw new NotFoundError('Rule');
  if (existing.userId !== req.user!.id && req.user!.role !== 'admin') {
    throw new ForbiddenError('You can only edit your own rules');
  }
  const body = req.body as UpdateRuleBody;
  const updated = await updateRule(ruleId, body);
  if (!updated) throw new NotFoundError('Rule');
  res.json(updated);
}

export async function deleteRuleHandler(req: Request, res: Response): Promise<void> {
  const ruleId = (req.params as { ruleId: string }).ruleId;
  const existing = await getRuleById(ruleId);
  if (!existing) throw new NotFoundError('Rule');
  if (existing.userId !== req.user!.id && req.user!.role !== 'admin') {
    throw new ForbiddenError('You can only delete your own rules');
  }
  const ok = await deleteRule(ruleId);
  if (!ok) throw new NotFoundError('Rule');
  res.json({ success: true });
}
