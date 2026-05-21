import { Router } from 'express';
import { validate } from '../middleware/validate';
import { authenticate } from '../middleware/authenticate';
import { generalRateLimit } from '../middleware/rateLimit';
import {
  adobeScanBodySchema,
  adobeUploadQuerySchema,
  googleSyncBodySchema,
  systemScanBodySchema,
} from '../validators/integrations';
import {
  adobeScanHandler,
  adobeStatusHandler,
  adobeUploadHandler,
  googleStatusHandler,
  googleSyncHandler,
  systemScanHandler,
} from '../controllers/integrationsController';
import { adobeUpload } from '../lib/upload';

const router = Router();
router.use(authenticate, generalRateLimit);

/**
 * @openapi
 * /api/integrations/adobe/scan:
 *   post:
 *     summary: Desktop posts results of scanning the local Adobe CC livetype cache
 *     tags: [Integrations]
 *     responses:
 *       200: { description: Upserted Adobe-source fonts }
 */
router.post('/adobe/scan', validate(adobeScanBodySchema), adobeScanHandler);

/**
 * @openapi
 * /api/integrations/adobe/upload:
 *   post:
 *     summary: Upload Adobe font binaries (one file per multipart field — fieldname = sourceId)
 *     tags: [Integrations]
 *     parameters:
 *       - { in: query, name: machineId, required: true, schema: { type: string } }
 *     requestBody:
 *       required: true
 *       content:
 *         multipart/form-data:
 *           schema:
 *             type: object
 *             additionalProperties: { type: string, format: binary }
 *     responses:
 *       200: { description: Per-file upload outcomes }
 */
router.post(
  '/adobe/upload',
  validate(adobeUploadQuerySchema, 'query'),
  adobeUpload.any(),
  adobeUploadHandler,
);

/**
 * @openapi
 * /api/integrations/adobe/status:
 *   get: { summary: Count, last-scan time, and binaries-present count for Adobe fonts, tags: [Integrations], responses: { 200: { description: IntegrationStatus } } }
 */
router.get('/adobe/status', adobeStatusHandler);

/**
 * @openapi
 * /api/integrations/google/sync:
 *   post:
 *     summary: Trigger a Google Fonts catalog sync (admin only in practice)
 *     tags: [Integrations]
 *     responses:
 *       202: { description: Started }
 *       501: { description: Implemented in phase 5 }
 */
router.post('/google/sync', validate(googleSyncBodySchema), googleSyncHandler);

/**
 * @openapi
 * /api/integrations/google/status:
 *   get: { summary: Count and last-sync time for Google fonts, tags: [Integrations], responses: { 200: { description: IntegrationStatus } } }
 */
router.get('/google/status', googleStatusHandler);

/**
 * @openapi
 * /api/integrations/system/scan:
 *   post:
 *     summary: Desktop posts results of scanning macOS system + user-installed font directories
 *     tags: [Integrations]
 *     requestBody:
 *       required: true
 *       content:
 *         application/json:
 *           schema:
 *             type: object
 *             required: [machineId, kind, fonts]
 *             properties:
 *               machineId: { type: string }
 *               kind:      { type: string, enum: [system, user-installed] }
 *               fonts:     { type: array }
 *     responses:
 *       200: { description: Upserted system / user-installed fonts (metadata only) }
 */
router.post('/system/scan', validate(systemScanBodySchema), systemScanHandler);

export default router;
