import { z } from 'zod';

const FONT_SOURCE = z.enum(['local', 'adobe', 'google', 'system', 'user-installed']);
const FONT_CATEGORY = z.enum(['serif', 'sans-serif', 'monospace', 'display', 'handwriting']);

export const fontsListQuerySchema = z.object({
  page: z.coerce.number().int().positive().default(1),
  pageSize: z.coerce.number().int().positive().max(200).default(50),
  source: FONT_SOURCE.optional(),
  category: FONT_CATEGORY.optional(),
  tag: z.string().min(1).max(64).optional(),
  search: z.string().min(1).max(120).optional(),
  variable: z
    .union([z.literal('true'), z.literal('false'), z.boolean()])
    .transform((v) => v === true || v === 'true')
    .optional(),
  active: z
    .union([z.literal('true'), z.literal('false'), z.boolean()])
    .transform((v) => v === true || v === 'true')
    .optional(),
  sort: z.enum(['name', 'recent', 'activated']).default('name'),
  collectionId: z.string().uuid().optional(),
  favorited: z
    .union([z.literal('true'), z.literal('false'), z.boolean()])
    .transform((v) => v === true || v === 'true')
    .optional(),
});
export type FontsListQuery = z.infer<typeof fontsListQuerySchema>;

export const fontIdParamSchema = z.object({
  id: z.string().uuid(),
});

export const previewQuerySchema = z.object({
  text: z.string().min(1).max(500).default('Aa Bb Cc 123'),
  size: z.coerce.number().int().min(8).max(120).default(48),
  bg: z
    .string()
    .regex(/^[0-9a-fA-F]{6}$/, 'bg must be a 6-character hex color')
    .default('ffffff'),
  fg: z
    .string()
    .regex(/^[0-9a-fA-F]{6}$/, 'fg must be a 6-character hex color')
    .default('000000'),
  width: z.coerce.number().int().min(50).max(2400).default(800),
});
export type PreviewQuery = z.infer<typeof previewQuerySchema>;

export const importJobParamSchema = z.object({
  jobId: z.string().uuid(),
});
