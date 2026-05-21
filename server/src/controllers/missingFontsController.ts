import type { Request, Response } from 'express';
import { resolveMissingFonts } from '../services/missingFonts';

export async function resolveMissingFontsHandler(req: Request, res: Response): Promise<void> {
  const body = req.body as { names: string[] };
  const accessibleByUser = req.user!.role === 'admin' ? undefined : req.user!.id;
  const results = await resolveMissingFonts(body.names, { accessibleByUser });
  res.json({ data: results });
}
