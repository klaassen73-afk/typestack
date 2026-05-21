import path from 'node:path';
import fs from 'node:fs';
import crypto from 'node:crypto';
import multer from 'multer';
import { env } from '../config/env';

const importStagingDir = path.join(env.STORAGE_PATH, 'imports');
const adobeStagingDir = path.join(env.STORAGE_PATH, 'imports-adobe');
fs.mkdirSync(importStagingDir, { recursive: true });
fs.mkdirSync(adobeStagingDir, { recursive: true });

// Sentinel separating the random staging prefix from the original filename.
// Recognised by services/fontIngestion.ts when moving files to their final
// /fonts/local/{family}/{filename} home.
export const STAGED_PREFIX_SEP = '__ts__';

// Local-font uploader (admin POST /api/fonts/import). Disk-staged per request,
// phase 6's ingestion service picks up from there.
//
// Filenames are prefixed with a random UUID so two files in the same batch
// with identical originalnames (common — many font packs ship a "Regular.ttf")
// don't collide on disk.
export const fontUpload = multer({
  storage: multer.diskStorage({
    destination: (req, _file, cb) => {
      const jobId = req.requestId || 'untagged';
      const dir = path.join(importStagingDir, jobId);
      fs.mkdir(dir, { recursive: true }, (err) => cb(err, dir));
    },
    filename: (_req, file, cb) =>
      cb(null, `${crypto.randomUUID()}${STAGED_PREFIX_SEP}${file.originalname}`),
  }),
  limits: { fileSize: env.MAX_UPLOAD_SIZE_MB * 1024 * 1024 },
  fileFilter: (_req, file, cb) => {
    const ext = path.extname(file.originalname).toLowerCase();
    if (['.ttf', '.otf', '.woff', '.woff2', '.ttc'].includes(ext)) cb(null, true);
    else cb(new Error(`Unsupported font file type: ${ext}`));
  },
});

// Adobe binary uploader. Files from the desktop client have no extension and
// hashed names — accept anything, detect format via magic bytes server-side.
// memoryStorage so the handler can write to the final location after detection.
export const adobeUpload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 50 * 1024 * 1024 }, // single Adobe font is well under 5MB
});

export function stagingDirForJob(jobId: string): string {
  return path.join(importStagingDir, jobId);
}
