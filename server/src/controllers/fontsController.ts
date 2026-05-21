import fs from 'node:fs';
import path from 'node:path';
import type { Request, Response } from 'express';
import { ForbiddenError, NotFoundError, ValidationError } from '../lib/errors';
import { paginated } from '../lib/pagination';
import { openSse } from '../lib/sse';
import { getJob } from '../lib/jobs';
import {
  deleteFont as deleteFontModel,
  getFontById,
  listFontFamilies,
  listFonts,
  userCanAccessFont,
} from '../models/font';

// Non-admin users only see fonts that belong to a collection they own or are
// a member of. Admins see everything.
function accessFilterFor(req: Request): string | undefined {
  return req.user!.role === 'admin' ? undefined : req.user!.id;
}

async function assertFontVisible(req: Request, fontId: string): Promise<void> {
  if (req.user!.role === 'admin') return;
  const ok = await userCanAccessFont(req.user!.id, fontId);
  if (!ok) {
    throw new ForbiddenError('This font is not in any library you have access to');
  }
}
import { renderPreviewPng, renderWaterfallPng } from '../services/preview';
import { queueImportJob } from '../services/fontIngestion';
import type {
  FontsListQuery,
  PreviewQuery,
} from '../validators/fonts';

export async function listFontsHandler(req: Request, res: Response): Promise<void> {
  const q = req.query as unknown as FontsListQuery;
  const { fonts, total } = await listFonts({
    page: q.page,
    pageSize: q.pageSize,
    source: q.source,
    category: q.category,
    tag: q.tag,
    search: q.search,
    variable: q.variable,
    active: q.active,
    sort: q.sort,
    accessibleByUser: accessFilterFor(req),
    collectionId: q.collectionId,
    favoritedBy: q.favorited ? req.user!.id : undefined,
  });
  res.json(paginated(fonts, q.page, q.pageSize, total));
}

export async function listFontFamiliesHandler(req: Request, res: Response): Promise<void> {
  const q = req.query as unknown as FontsListQuery;
  const { families, total } = await listFontFamilies({
    page: q.page,
    pageSize: q.pageSize,
    source: q.source,
    category: q.category,
    tag: q.tag,
    search: q.search,
    variable: q.variable,
    active: q.active,
    sort: q.sort,
    accessibleByUser: accessFilterFor(req),
    collectionId: q.collectionId,
    favoritedBy: q.favorited ? req.user!.id : undefined,
  });
  res.json(paginated(families, q.page, q.pageSize, total));
}

export async function getFontHandler(req: Request, res: Response): Promise<void> {
  const id = (req.params as { id: string }).id;
  const font = await getFontById(id);
  if (!font) throw new NotFoundError('Font');
  await assertFontVisible(req, id);
  res.json(font);
}

export async function previewHandler(req: Request, res: Response): Promise<void> {
  const id = (req.params as { id: string }).id;
  const font = await getFontById(id);
  if (!font) throw new NotFoundError('Font');
  await assertFontVisible(req, id);
  const q = req.query as unknown as PreviewQuery;
  const png = await renderPreviewPng({
    font,
    text: q.text,
    size: q.size,
    width: q.width,
    bgHex: q.bg,
    fgHex: q.fg,
  });
  res.setHeader('Content-Type', 'image/png');
  res.setHeader('Cache-Control', 'public, max-age=86400');
  res.send(png);
}

export async function waterfallHandler(req: Request, res: Response): Promise<void> {
  const id = (req.params as { id: string }).id;
  const font = await getFontById(id);
  if (!font) throw new NotFoundError('Font');
  await assertFontVisible(req, id);
  const q = req.query as unknown as PreviewQuery;
  const png = await renderWaterfallPng({
    font,
    text: q.text,
    width: q.width,
    bgHex: q.bg,
    fgHex: q.fg,
  });
  res.setHeader('Content-Type', 'image/png');
  res.setHeader('Cache-Control', 'public, max-age=86400');
  res.send(png);
}

export async function downloadFontHandler(req: Request, res: Response): Promise<void> {
  const id = (req.params as { id: string }).id;
  const font = await getFontById(id);
  if (!font) throw new NotFoundError('Font');
  await assertFontVisible(req, id);
  if (!font.filePath) throw new NotFoundError('Font binary');

  if (!fs.existsSync(font.filePath)) {
    // Adobe fonts can fall into this branch — the file_path points at the
    // desktop user's local machine, not the server's filesystem.
    throw new NotFoundError(`Font binary at ${font.filePath} (this is expected for source='adobe')`);
  }

  const filename = path.basename(font.filePath);
  res.setHeader('Content-Disposition', `attachment; filename="${filename}"`);
  res.setHeader('Content-Type', mimeForExt(path.extname(filename)));
  fs.createReadStream(font.filePath).pipe(res);
}

function mimeForExt(ext: string): string {
  switch (ext.toLowerCase()) {
    case '.ttf': return 'font/ttf';
    case '.otf': return 'font/otf';
    case '.woff': return 'font/woff';
    case '.woff2': return 'font/woff2';
    case '.ttc': return 'font/collection';
    default: return 'application/octet-stream';
  }
}

export async function importFontsHandler(req: Request, res: Response): Promise<void> {
  const files = (req.files as Express.Multer.File[] | undefined) ?? [];
  if (files.length === 0) throw new ValidationError('No font files uploaded');
  const result = await queueImportJob(files);
  res.status(202).json({
    jobId: result.jobId,
    status: 'pending',
    fileCount: result.total,
    totalBytes: result.totalBytes,
    progressUrl: `/api/fonts/import/progress/${result.jobId}`,
  });
}

export async function importProgressHandler(req: Request, res: Response): Promise<void> {
  const { jobId } = req.params as { jobId: string };
  const job = await getJob(jobId);
  if (!job) throw new NotFoundError('Import job');

  const sse = openSse(res);
  sse.send('snapshot', job);

  // Poll job state every second. Closes once the job is complete or errored,
  // or when the client disconnects.
  let lastProcessed = job.processed;
  let lastStatus = job.status;
  const interval = setInterval(async () => {
    const current = await getJob(jobId);
    if (!current) {
      sse.send('expired', { jobId });
      clearInterval(interval);
      sse.close();
      return;
    }
    if (current.processed !== lastProcessed || current.status !== lastStatus) {
      sse.send('progress', current);
      lastProcessed = current.processed;
      lastStatus = current.status;
    }
    if (current.status === 'complete' || current.status === 'error') {
      clearInterval(interval);
      sse.close();
    }
  }, 1000);

  req.on('close', () => {
    clearInterval(interval);
  });
}

export async function deleteFontHandler(req: Request, res: Response): Promise<void> {
  const id = (req.params as { id: string }).id;
  const deleted = await deleteFontModel(id);
  if (!deleted) throw new NotFoundError('Font');
  // Best-effort cleanup of the font binary (only for files we own — under STORAGE_PATH).
  if (deleted.filePath && fs.existsSync(deleted.filePath)) {
    try {
      await fs.promises.unlink(deleted.filePath);
    } catch {
      // ignore — file may have been removed externally
    }
  }
  res.json({ success: true });
}
