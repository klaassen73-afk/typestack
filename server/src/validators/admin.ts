import { z } from 'zod';

const ROLE = z.enum(['admin', 'user']);

export const userIdParamSchema = z.object({
  id: z.string().uuid(),
});

export const createUserSchema = z.object({
  email: z.string().email().max(320).transform((s) => s.toLowerCase()),
  name: z.string().min(1).max(120),
  role: ROLE.default('user'),
  password: z.string().min(8).max(256),
});
export type CreateUserBody = z.infer<typeof createUserSchema>;

export const updateUserSchema = z.object({
  name: z.string().min(1).max(120).optional(),
  role: ROLE.optional(),
  password: z.string().min(8).max(256).optional(),
});
export type UpdateUserBody = z.infer<typeof updateUserSchema>;

export const grantAccessBodySchema = z.object({
  collectionId: z.string().uuid(),
});
export type GrantAccessBody = z.infer<typeof grantAccessBodySchema>;

export const grantAccessParamSchema = z.object({
  id: z.string().uuid(),
  collectionId: z.string().uuid(),
});

const tagString = z.string().min(1).max(64);

export const tagParamSchema = z.object({
  tag: tagString,
});

export const renameTagBodySchema = z.object({
  newName: tagString,
});
export type RenameTagBody = z.infer<typeof renameTagBodySchema>;

export const mergeTagsBodySchema = z.object({
  sources: z.array(tagString).min(1).max(50),
  target: tagString,
});
export type MergeTagsBody = z.infer<typeof mergeTagsBodySchema>;
