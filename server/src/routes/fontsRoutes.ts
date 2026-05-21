import { Router } from 'express';
import { validate } from '../middleware/validate';
import { authenticate } from '../middleware/authenticate';
import { requireRole } from '../middleware/requireRole';
import { generalRateLimit } from '../middleware/rateLimit';
import { fontUpload } from '../lib/upload';
import {
  fontIdParamSchema,
  fontsListQuerySchema,
  importJobParamSchema,
  previewQuerySchema,
} from '../validators/fonts';
import {
  deleteFontHandler,
  downloadFontHandler,
  getFontHandler,
  importFontsHandler,
  importProgressHandler,
  listFontFamiliesHandler,
  listFontsHandler,
  previewHandler,
  waterfallHandler,
} from '../controllers/fontsController';

const router = Router();
router.use(authenticate, generalRateLimit);

/**
 * @openapi
 * /api/fonts:
 *   get:
 *     summary: Paginated font catalog
 *     tags: [Fonts]
 *     parameters:
 *       - { in: query, name: page, schema: { type: integer, default: 1 } }
 *       - { in: query, name: pageSize, schema: { type: integer, default: 50, maximum: 200 } }
 *       - { in: query, name: source, schema: { type: string, enum: [local, adobe, google] } }
 *       - { in: query, name: category, schema: { type: string, enum: [serif, sans-serif, monospace, display, handwriting] } }
 *       - { in: query, name: tag, schema: { type: string } }
 *       - { in: query, name: search, schema: { type: string } }
 *       - { in: query, name: variable, schema: { type: boolean } }
 *       - { in: query, name: active, schema: { type: boolean } }
 *       - { in: query, name: sort, schema: { type: string, enum: [name, recent, activated], default: name } }
 *     responses:
 *       200: { description: Paginated list of fonts }
 */
router.get('/', validate(fontsListQuerySchema, 'query'), listFontsHandler);

/**
 * @openapi
 * /api/fonts/families:
 *   get:
 *     summary: Paginated catalog grouped by family (one entry per family+source). Variants embedded.
 *     tags: [Fonts]
 *     parameters:
 *       - { in: query, name: page, schema: { type: integer, default: 1 } }
 *       - { in: query, name: pageSize, schema: { type: integer, default: 50, maximum: 200 } }
 *       - { in: query, name: source, schema: { type: string, enum: [local, adobe, google] } }
 *       - { in: query, name: category, schema: { type: string, enum: [serif, sans-serif, monospace, display, handwriting] } }
 *       - { in: query, name: search, schema: { type: string } }
 *       - { in: query, name: variable, schema: { type: boolean } }
 *       - { in: query, name: sort, schema: { type: string, enum: [name, recent, activated], default: name } }
 *     responses:
 *       200: { description: Paginated list of family groups }
 */
router.get('/families', validate(fontsListQuerySchema, 'query'), listFontFamiliesHandler);

/**
 * @openapi
 * /api/fonts/waterfall/{id}:
 *   get:
 *     summary: Render a waterfall (8, 10, 12, 14, 18, 24, 36, 48, 72pt) as PNG
 *     tags: [Fonts]
 *     responses:
 *       200: { description: PNG, content: { image/png: {} } }
 *       501: { description: Implemented in phase 6 }
 */
router.get(
  '/waterfall/:id',
  validate(fontIdParamSchema, 'params'),
  validate(previewQuerySchema, 'query'),
  waterfallHandler,
);

/**
 * @openapi
 * /api/fonts/import:
 *   post:
 *     summary: Batch import local font files (admin only)
 *     tags: [Fonts]
 *     requestBody:
 *       required: true
 *       content:
 *         multipart/form-data:
 *           schema:
 *             type: object
 *             properties:
 *               files:
 *                 type: array
 *                 items: { type: string, format: binary }
 *     responses:
 *       202: { description: Job queued; poll progress via SSE }
 *       403: { description: Admin role required }
 */
router.post('/import', requireRole('admin'), fontUpload.array('files', 1000), importFontsHandler);

/**
 * @openapi
 * /api/fonts/import/progress/{jobId}:
 *   get:
 *     summary: SSE stream of import job progress
 *     tags: [Fonts]
 *     responses:
 *       200: { description: text/event-stream with `snapshot` then `progress` events }
 *       404: { description: Unknown job id (likely TTL expired) }
 */
router.get(
  '/import/progress/:jobId',
  validate(importJobParamSchema, 'params'),
  importProgressHandler,
);

/**
 * @openapi
 * /api/fonts/{id}:
 *   get:
 *     summary: Get a font by id
 *     tags: [Fonts]
 *     responses:
 *       200: { description: Font detail }
 *       404: { description: Not found }
 */
router.get('/:id', validate(fontIdParamSchema, 'params'), getFontHandler);

/**
 * @openapi
 * /api/fonts/{id}/preview:
 *   get:
 *     summary: Render a preview PNG
 *     tags: [Fonts]
 *     parameters:
 *       - { in: query, name: text,  schema: { type: string, default: "Aa Bb Cc 123" } }
 *       - { in: query, name: size,  schema: { type: integer, default: 48, maximum: 120 } }
 *       - { in: query, name: bg,    schema: { type: string, default: "ffffff" } }
 *       - { in: query, name: fg,    schema: { type: string, default: "000000" } }
 *       - { in: query, name: width, schema: { type: integer, default: 800 } }
 *     responses:
 *       200: { description: PNG, content: { image/png: {} } }
 *       501: { description: Implemented in phase 6 }
 */
router.get(
  '/:id/preview',
  validate(fontIdParamSchema, 'params'),
  validate(previewQuerySchema, 'query'),
  previewHandler,
);

/**
 * @openapi
 * /api/fonts/{id}/download:
 *   get:
 *     summary: Download a font binary (requires JWT — no anonymous downloads)
 *     tags: [Fonts]
 *     responses:
 *       200: { description: Binary file }
 *       404: { description: Font or binary not found (Adobe fonts may legitimately fall here) }
 */
router.get('/:id/download', validate(fontIdParamSchema, 'params'), downloadFontHandler);

/**
 * @openapi
 * /api/fonts/{id}:
 *   delete:
 *     summary: Delete a font (admin only)
 *     tags: [Fonts]
 *     responses:
 *       200: { description: Deleted; binary cleaned up on best-effort basis }
 */
router.delete(
  '/:id',
  requireRole('admin'),
  validate(fontIdParamSchema, 'params'),
  deleteFontHandler,
);

export default router;
