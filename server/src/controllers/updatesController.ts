import type { Request, Response } from 'express';
import type { LatestVersionInfo } from '@shared/types';

// Static for now — phase 14 may move this to a JSON file under storage/updates/
// or to the GitHub Releases API. The desktop client's electron-updater hits
// this endpoint on startup and on a 24h interval.
const CURRENT: LatestVersionInfo = {
  version: '0.1.0',
  downloadUrl: '/downloads/TypeStack-0.1.0-arm64.dmg',
  releaseNotes: 'Initial development release.',
  releasedAt: '2026-05-14T00:00:00.000Z',
};

export async function latestUpdateHandler(_req: Request, res: Response): Promise<void> {
  res.json(CURRENT);
}
