import type { Request, Response } from 'express';
import { ForbiddenError, NotFoundError } from '../lib/errors';
import {
  addFontTag,
  getFontById,
  listTagUsage,
  removeFontTag,
  userCanAccessFont,
} from '../models/font';

function accessFilterFor(req: Request): string | undefined {
  return req.user!.role === 'admin' ? undefined : req.user!.id;
}

export async function listTagsHandler(req: Request, res: Response): Promise<void> {
  const tags = await listTagUsage({ accessibleByUser: accessFilterFor(req) });
  res.json({ data: tags });
}

export async function addFontTagHandler(req: Request, res: Response): Promise<void> {
  const { fontId } = req.params as { fontId: string };
  const font = await getFontById(fontId);
  if (!font) throw new NotFoundError('Font');
  if (req.user!.role !== 'admin') {
    const ok = await userCanAccessFont(req.user!.id, fontId);
    if (!ok) throw new ForbiddenError('No access to this font');
  }
  const body = req.body as { tag: string };
  const tags = await addFontTag(fontId, body.tag);
  res.json({ fontId, tags });
}

export async function removeFontTagHandler(req: Request, res: Response): Promise<void> {
  const { fontId, tag } = req.params as { fontId: string; tag: string };
  const font = await getFontById(fontId);
  if (!font) throw new NotFoundError('Font');
  if (req.user!.role !== 'admin') {
    const ok = await userCanAccessFont(req.user!.id, fontId);
    if (!ok) throw new ForbiddenError('No access to this font');
  }
  const tags = await removeFontTag(fontId, tag);
  res.json({ fontId, tags });
}
