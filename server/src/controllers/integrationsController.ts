import type { Request, Response } from 'express';
import {
  getAdobeStatus,
  processAdobeScan,
  processAdobeUpload,
  processSystemScan,
} from '../services/adobeFonts';
import { getGoogleStatus, triggerGoogleSync } from '../services/googleFonts';
import { ValidationError } from '../lib/errors';
import type {
  AdobeScanBody,
  AdobeUploadQuery,
  GoogleSyncBody,
  SystemScanBody,
} from '../validators/integrations';

export async function adobeScanHandler(req: Request, res: Response): Promise<void> {
  const body = req.body as AdobeScanBody;
  const result = await processAdobeScan(body);
  res.json({
    scanned: result.scanned,
    registered: result.registered.length,
    fonts: result.registered,
    missingBinaries: result.missingBinaries,
    uploadUrl: `/api/integrations/adobe/upload?machineId=${encodeURIComponent(body.machineId)}`,
  });
}

export async function adobeUploadHandler(req: Request, res: Response): Promise<void> {
  const q = req.query as unknown as AdobeUploadQuery;
  const files = (req.files as Express.Multer.File[] | undefined) ?? [];
  if (files.length === 0) throw new ValidationError('No files in upload');
  const result = await processAdobeUpload(
    q.machineId,
    files.map((f) => ({ fieldname: f.fieldname, buffer: f.buffer, size: f.size })),
  );
  res.json(result);
}

export async function adobeStatusHandler(_req: Request, res: Response): Promise<void> {
  res.json(await getAdobeStatus());
}

export async function googleSyncHandler(req: Request, res: Response): Promise<void> {
  const body = (req.body ?? {}) as GoogleSyncBody;
  const result = await triggerGoogleSync({ limit: body.limit });
  res.status(202).json({
    status: 'started',
    ...result,
    progressUrl: `/api/fonts/import/progress/${result.jobId}`,
  });
}

export async function googleStatusHandler(_req: Request, res: Response): Promise<void> {
  res.json(await getGoogleStatus());
}

export async function systemScanHandler(req: Request, res: Response): Promise<void> {
  const body = req.body as SystemScanBody;
  const result = await processSystemScan({
    machineId: body.machineId,
    kind: body.kind,
    scannedAt: body.scannedAt,
    fonts: body.fonts,
  });
  res.json({
    scanned: result.scanned,
    registered: result.registered.length,
  });
}
