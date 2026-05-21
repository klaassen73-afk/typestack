import { z } from 'zod';

// macOS bundle identifiers are reverse-DNS strings; cap length defensively.
const BUNDLE_ID = z.string().min(1).max(255);

export const applyAutoBodySchema = z.object({
  bundleId: BUNDLE_ID,
  appName: z.string().max(120).optional().nullable(),
});
export type ApplyAutoBody = z.infer<typeof applyAutoBodySchema>;

export const createRuleSchema = z.object({
  bundleId: BUNDLE_ID,
  appName: z.string().max(120).optional().nullable(),
  priority: z.number().int().min(0).max(1000).optional(),
  enabled: z.boolean().optional(),
});
export type CreateRuleBody = z.infer<typeof createRuleSchema>;

export const updateRuleSchema = z.object({
  bundleId: BUNDLE_ID.optional(),
  appName: z.string().max(120).optional().nullable(),
  priority: z.number().int().min(0).max(1000).optional(),
  enabled: z.boolean().optional(),
});
export type UpdateRuleBody = z.infer<typeof updateRuleSchema>;

export const ruleIdParamSchema = z.object({
  ruleId: z.string().uuid(),
});
