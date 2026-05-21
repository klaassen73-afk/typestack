import { Router } from 'express';
import { z } from 'zod';
import { authenticate } from '../middleware/authenticate';
import { generalRateLimit } from '../middleware/rateLimit';
import { validate } from '../middleware/validate';
import { resolveMissingFontsHandler } from '../controllers/missingFontsController';

const router = Router();
router.use(authenticate, generalRateLimit);

const resolveBody = z.object({
  names: z.array(z.string().min(1).max(200)).min(1).max(50),
});

/**
 * @openapi
 * /api/missing-fonts/resolve:
 *   post:
 *     summary: Fuzzy-match a list of font names against the catalog
 *     description: |
 *       Paste the family names from a "missing fonts" dialog and get back the
 *       best matches with confidence scores. Honors the caller's library
 *       access — admins see everything, users see only what they can access.
 *     tags: [MissingFonts]
 *     requestBody:
 *       required: true
 *       content:
 *         application/json:
 *           schema:
 *             type: object
 *             required: [names]
 *             properties:
 *               names: { type: array, items: { type: string } }
 *     responses:
 *       200: { description: "{ data: [{ query, matches, best }] }" }
 */
router.post('/resolve', validate(resolveBody), resolveMissingFontsHandler);

export default router;
