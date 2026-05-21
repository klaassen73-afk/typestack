import { Router } from 'express';
import { z } from 'zod';
import { authenticate } from '../middleware/authenticate';
import { generalRateLimit } from '../middleware/rateLimit';
import { validate } from '../middleware/validate';
import {
  addFontTagHandler,
  listTagsHandler,
  removeFontTagHandler,
} from '../controllers/tagsController';

const router = Router();
router.use(authenticate, generalRateLimit);

const fontParam = z.object({ fontId: z.string().uuid() });
const fontTagParam = z.object({ fontId: z.string().uuid(), tag: z.string().min(1).max(64) });
const tagBody = z.object({ tag: z.string().min(1).max(64) });

/**
 * @openapi
 * /api/tags:
 *   get: { summary: List all tags (with counts) the current user can see, tags: [Tags] }
 */
router.get('/', listTagsHandler);

/**
 * @openapi
 * /api/tags/font/{fontId}:
 *   post:
 *     summary: Add a tag to a font (case-insensitive, normalized)
 *     tags: [Tags]
 *     requestBody:
 *       required: true
 *       content:
 *         application/json:
 *           schema: { type: object, required: [tag], properties: { tag: { type: string } } }
 *     responses: { 200: { description: "{ fontId, tags: string[] }" } }
 */
router.post(
  '/font/:fontId',
  validate(fontParam, 'params'),
  validate(tagBody),
  addFontTagHandler,
);

/**
 * @openapi
 * /api/tags/font/{fontId}/{tag}:
 *   delete: { summary: Remove a tag from a font, tags: [Tags] }
 */
router.delete(
  '/font/:fontId/:tag',
  validate(fontTagParam, 'params'),
  removeFontTagHandler,
);

export default router;
