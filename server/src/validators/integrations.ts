import { z } from 'zod';

// Optional body for triggering a Google Fonts sync. `limit` caps the number
// of families processed — handy for smoke tests against the live API.
export const googleSyncBodySchema = z.object({
  limit: z.coerce.number().int().positive().max(2000).optional(),
});
export type GoogleSyncBody = z.infer<typeof googleSyncBodySchema>;

// Posted from the desktop client after it walks ~/Library/.../livetype/.r/.
// Each entry is one font file resolved by the Swift bridge. The desktop then
// follows up with POST /api/integrations/adobe/upload for any sourceIds that
// the server reports as missingBinaries in this response.
export const adobeScanBodySchema = z.object({
  machineId: z.string().min(1).max(255),
  scannedAt: z.string().datetime().optional(),
  fonts: z
    .array(
      z.object({
        localPath: z.string().min(1).max(1024),
        familyName: z.string().min(1).max(200),
        subfamily: z.string().max(200).optional().nullable(),
        postscriptName: z.string().max(200).optional().nullable(),
        // Stable per-binary id — Swift bridge derives this from SHA-256 of the
        // file contents so it's invariant across machines.
        sourceId: z.string().min(1).max(200),
      }),
    )
    .max(20_000),
});
export type AdobeScanBody = z.infer<typeof adobeScanBodySchema>;

export const adobeUploadQuerySchema = z.object({
  machineId: z.string().min(1).max(255),
});
export type AdobeUploadQuery = z.infer<typeof adobeUploadQuerySchema>;

// Posted by the desktop client after scanning the macOS system / user font
// directories. Metadata-only: server stores the entry but never the binary,
// since these fonts are either on every Mac (system) or live on the user's
// machine (user-installed).
export const systemScanBodySchema = z.object({
  machineId: z.string().min(1).max(255),
  kind: z.enum(['system', 'user-installed']),
  scannedAt: z.string().datetime().optional(),
  fonts: z
    .array(
      z.object({
        localPath: z.string().min(1).max(1024),
        familyName: z.string().min(1).max(200),
        subfamily: z.string().max(200).optional().nullable(),
        postscriptName: z.string().max(200).optional().nullable(),
        sourceId: z.string().min(1).max(200),
      }),
    )
    .max(20_000),
});
export type SystemScanBody = z.infer<typeof systemScanBodySchema>;
