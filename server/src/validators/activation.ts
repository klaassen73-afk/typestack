import { z } from 'zod';

const TRIGGER = z.enum(['manual', 'auto', 'collection']);
const MODE = z.enum(['temporary', 'permanent']);

export const activateBodySchema = z.object({
  fontIds: z.array(z.string().uuid()).min(1).max(1000),
  triggeredBy: TRIGGER.default('manual'),
  mode: MODE.default('permanent'),
  appName: z.string().max(120).optional().nullable(),
});
export type ActivateBody = z.infer<typeof activateBodySchema>;

export const deactivateBodySchema = z.object({
  fontIds: z.array(z.string().uuid()).min(1).max(1000),
  triggeredBy: TRIGGER.default('manual'),
  appName: z.string().max(120).optional().nullable(),
});
export type DeactivateBody = z.infer<typeof deactivateBodySchema>;

export const syncBodySchema = z.object({
  machineId: z.string().min(1).max(255),
  clientVersion: z.string().max(64).optional().nullable(),
  platform: z.string().max(64).optional().nullable(),
  currentlyActive: z.array(z.string().uuid()).max(10_000).optional(),
});
export type SyncBody = z.infer<typeof syncBodySchema>;
