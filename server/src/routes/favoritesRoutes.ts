import { Router } from 'express';
import { z } from 'zod';
import { authenticate } from '../middleware/authenticate';
import { generalRateLimit } from '../middleware/rateLimit';
import { validate } from '../middleware/validate';
import {
  addFavoriteHandler,
  listFavoritesHandler,
  removeFavoriteHandler,
} from '../controllers/favoritesController';

const router = Router();
router.use(authenticate, generalRateLimit);

const fontIdParam = z.object({ fontId: z.string().uuid() });

/**
 * @openapi
 * /api/favorites:
 *   get: { summary: List font IDs the current user has starred, tags: [Favorites], responses: { 200: { description: "{ data: uuid[] }" } } }
 */
router.get('/', listFavoritesHandler);

/**
 * @openapi
 * /api/favorites/{fontId}:
 *   put:    { summary: Star a font, tags: [Favorites], responses: { 201: { description: Added }, 200: { description: Already starred } } }
 *   delete: { summary: Unstar a font, tags: [Favorites], responses: { 200: { description: Removed } } }
 */
router.put('/:fontId', validate(fontIdParam, 'params'), addFavoriteHandler);
router.delete('/:fontId', validate(fontIdParam, 'params'), removeFavoriteHandler);

export default router;
