import type { Request, Response } from 'express';
import * as activation from '../services/activation';
import { redis } from '../redis/client';
import { openSse } from '../lib/sse';
import type { ActivateBody, DeactivateBody, SyncBody } from '../validators/activation';
import type { ApplyAutoBody } from '../validators/autoActivation';

export async function getStateHandler(req: Request, res: Response): Promise<void> {
  const state = await activation.getStateForUser(req.user!.id);
  res.json(state);
}

export async function activateHandler(req: Request, res: Response): Promise<void> {
  const body = req.body as ActivateBody;
  const result = await activation.activate({
    userId: req.user!.id,
    fontIds: body.fontIds,
    triggeredBy: body.triggeredBy,
    mode: body.mode,
    appName: body.appName ?? null,
  });
  res.json(result);
}

export async function clearTemporaryHandler(req: Request, res: Response): Promise<void> {
  const result = await activation.clearTemporary(req.user!.id);
  res.json(result);
}

export async function deactivateHandler(req: Request, res: Response): Promise<void> {
  const body = req.body as DeactivateBody;
  const result = await activation.deactivate({
    userId: req.user!.id,
    fontIds: body.fontIds,
    triggeredBy: body.triggeredBy,
    appName: body.appName ?? null,
  });
  res.json(result);
}

export async function applyAutoHandler(req: Request, res: Response): Promise<void> {
  const body = req.body as ApplyAutoBody;
  const result = await activation.applyAutoForApp({
    userId: req.user!.id,
    bundleId: body.bundleId,
    appName: body.appName ?? null,
  });
  res.json(result);
}

export async function syncHandler(req: Request, res: Response): Promise<void> {
  const body = req.body as SyncBody;
  const state = await activation.recordSync({
    userId: req.user!.id,
    machineId: body.machineId,
    clientVersion: body.clientVersion ?? null,
    platform: body.platform ?? null,
  });
  res.json({ state, syncedAt: new Date().toISOString() });
}

export async function historyHandler(req: Request, res: Response): Promise<void> {
  const limit = Math.min(parseInt(String(req.query.limit ?? '100'), 10) || 100, 500);
  const events = await activation.getRecentEvents(req.user!.id, limit);
  res.json({ data: events });
}

/**
 * SSE — server pushes activation state to the client whenever it changes.
 * Uses a per-connection duplicated ioredis client for the Redis SUBSCRIBE,
 * since a subscribed client can't issue normal commands.
 */
export async function streamHandler(req: Request, res: Response): Promise<void> {
  const userId = req.user!.id;
  const channel = activation.userChannel(userId);

  const sse = openSse(res);
  const sub = redis.duplicate();

  // Initial state push.
  try {
    const state = await activation.getStateForUser(userId);
    sse.send('state', state);
  } catch (err) {
    sse.send('error', { message: err instanceof Error ? err.message : String(err) });
    sse.close();
    return;
  }

  await sub.subscribe(channel);
  sub.on('message', async () => {
    try {
      const fresh = await activation.getStateForUser(userId);
      sse.send('state', fresh);
    } catch (err) {
      // eslint-disable-next-line no-console
      console.warn('[activation/stream] fetch after publish failed', err);
    }
  });

  const cleanup = (): void => {
    sub.unsubscribe(channel).catch(() => undefined);
    sub.quit().catch(() => undefined);
    sse.close();
  };
  req.on('close', cleanup);
  req.on('error', cleanup);
}
