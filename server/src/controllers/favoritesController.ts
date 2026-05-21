import type { Request, Response } from 'express';
import { ForbiddenError, NotFoundError } from '../lib/errors';
import {
  addFavorite,
  listFavoriteFontIds,
  removeFavorite,
} from '../models/favorite';
import { getFontById, userCanAccessFont } from '../models/font';

export async function listFavoritesHandler(req: Request, res: Response): Promise<void> {
  const ids = await listFavoriteFontIds(req.user!.id);
  res.json({ data: ids });
}

export async function addFavoriteHandler(req: Request, res: Response): Promise<void> {
  const fontId = (req.params as { fontId: string }).fontId;
  const font = await getFontById(fontId);
  if (!font) throw new NotFoundError('Font');
  if (req.user!.role !== 'admin') {
    const ok = await userCanAccessFont(req.user!.id, fontId);
    if (!ok) throw new ForbiddenError('No access to this font');
  }
  const added = await addFavorite(req.user!.id, fontId);
  res.status(added ? 201 : 200).json({ success: true, added });
}

export async function removeFavoriteHandler(req: Request, res: Response): Promise<void> {
  const fontId = (req.params as { fontId: string }).fontId;
  await removeFavorite(req.user!.id, fontId);
  res.json({ success: true });
}
