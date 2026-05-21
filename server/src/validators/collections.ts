import { z } from 'zod';

const OUTPUT_PROFILE = z.enum(['print', 'web', 'video', 'presentation']);

export const collectionIdParamSchema = z.object({
  id: z.string().uuid(),
});

export const collectionFontParamSchema = z.object({
  id: z.string().uuid(),
  fontId: z.string().uuid(),
});

export const createCollectionSchema = z.object({
  name: z.string().min(1).max(120),
  description: z.string().max(2000).optional().nullable(),
  outputProfile: OUTPUT_PROFILE.optional().nullable(),
});
export type CreateCollectionBody = z.infer<typeof createCollectionSchema>;

export const updateCollectionSchema = z.object({
  name: z.string().min(1).max(120).optional(),
  description: z.string().max(2000).optional().nullable(),
  outputProfile: OUTPUT_PROFILE.optional().nullable(),
});
export type UpdateCollectionBody = z.infer<typeof updateCollectionSchema>;

export const addFontToCollectionSchema = z.object({
  fontId: z.string().uuid(),
  sortOrder: z.number().int().min(0).optional(),
});
export type AddFontToCollectionBody = z.infer<typeof addFontToCollectionSchema>;

export const exportFormatQuerySchema = z.object({
  format: z.enum(['json', 'css', 'zip']).default('json'),
});

// Optional context for activate/deactivate-collection.
export const collectionActivationBodySchema = z.object({
  appName: z.string().max(120).optional().nullable(),
});
export type CollectionActivationBody = z.infer<typeof collectionActivationBodySchema>;

export const collectionMemberParamSchema = z.object({
  id: z.string().uuid(),
  userId: z.string().uuid(),
});

export const addMemberBodySchema = z.object({
  email: z.string().email().max(320).transform((s) => s.toLowerCase()),
});
export type AddMemberBody = z.infer<typeof addMemberBodySchema>;
