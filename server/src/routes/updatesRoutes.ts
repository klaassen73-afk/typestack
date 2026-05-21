import { Router } from 'express';
import { latestUpdateHandler } from '../controllers/updatesController';

// No auth: the desktop client polls this before login to know if there's an
// update available. The download URL itself can require auth if needed.
const router = Router();

/**
 * @openapi
 * /api/updates/latest:
 *   get:
 *     summary: Latest desktop client version + download URL
 *     tags: [Updates]
 *     security: []
 *     responses:
 *       200: { description: LatestVersionInfo }
 */
router.get('/latest', latestUpdateHandler);

export default router;
