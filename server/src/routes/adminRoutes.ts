import { Router } from 'express';
import { validate } from '../middleware/validate';
import { authenticate } from '../middleware/authenticate';
import { requireRole } from '../middleware/requireRole';
import { generalRateLimit } from '../middleware/rateLimit';
import {
  createUserSchema,
  grantAccessBodySchema,
  grantAccessParamSchema,
  mergeTagsBodySchema,
  renameTagBodySchema,
  tagParamSchema,
  updateUserSchema,
  userIdParamSchema,
} from '../validators/admin';
import {
  createUserHandler,
  deleteAdminTagHandler,
  deleteUserHandler,
  grantUserLibraryAccessHandler,
  listAdminTagsHandler,
  listUsersHandler,
  mergeAdminTagsHandler,
  renameAdminTagHandler,
  revokeUserLibraryAccessHandler,
  statsHandler,
  updateUserHandler,
  userLibraryAccessHandler,
} from '../controllers/adminController';

const router = Router();
router.use(authenticate, requireRole('admin'), generalRateLimit);

/**
 * @openapi
 * /api/admin/users:
 *   get:  { summary: List all users, tags: [Admin], responses: { 200: { description: Users } } }
 *   post:
 *     summary: Create a user
 *     tags: [Admin]
 *     requestBody:
 *       required: true
 *       content:
 *         application/json:
 *           schema:
 *             type: object
 *             required: [email, name, password]
 *             properties:
 *               email:    { type: string, format: email }
 *               name:     { type: string }
 *               role:     { type: string, enum: [admin, user], default: user }
 *               password: { type: string, minLength: 8 }
 *     responses:
 *       201: { description: Created }
 *       409: { description: Email already in use }
 */
router.get('/users', listUsersHandler);
router.post('/users', validate(createUserSchema), createUserHandler);

/**
 * @openapi
 * /api/admin/users/{id}:
 *   put:    { summary: Update a user, tags: [Admin], responses: { 200: { description: Updated } } }
 *   delete: { summary: Delete a user, tags: [Admin], responses: { 200: { description: Deleted }, 409: { description: Cannot delete self } } }
 */
router.put(
  '/users/:id',
  validate(userIdParamSchema, 'params'),
  validate(updateUserSchema),
  updateUserHandler,
);
router.delete('/users/:id', validate(userIdParamSchema, 'params'), deleteUserHandler);

/**
 * @openapi
 * /api/admin/users/{id}/library-access:
 *   get:
 *     summary: List every collection in the system tagged with this user's relation ('owner' | 'member' | 'none')
 *     tags: [Admin]
 *     responses: { 200: { description: "{ userId, rows: [{ collection, relation }] }" } }
 *   post:
 *     summary: Grant the user membership in a collection
 *     tags: [Admin]
 *     requestBody:
 *       required: true
 *       content:
 *         application/json:
 *           schema:
 *             type: object
 *             required: [collectionId]
 *             properties:
 *               collectionId: { type: string, format: uuid }
 *     responses: { 201: { description: Added }, 200: { description: Already a member } }
 */
router.get(
  '/users/:id/library-access',
  validate(userIdParamSchema, 'params'),
  userLibraryAccessHandler,
);
router.post(
  '/users/:id/library-access',
  validate(userIdParamSchema, 'params'),
  validate(grantAccessBodySchema),
  grantUserLibraryAccessHandler,
);

/**
 * @openapi
 * /api/admin/users/{id}/library-access/{collectionId}:
 *   delete:
 *     summary: Revoke the user's membership in a collection (owner relationship is untouched)
 *     tags: [Admin]
 *     responses: { 200: { description: Removed } }
 */
router.delete(
  '/users/:id/library-access/:collectionId',
  validate(grantAccessParamSchema, 'params'),
  revokeUserLibraryAccessHandler,
);

/**
 * @openapi
 * /api/admin/stats:
 *   get: { summary: Aggregate stats — fonts by source, active sessions, storage used, etc., tags: [Admin], responses: { 200: { description: AdminStats } } }
 */
router.get('/stats', statsHandler);

/**
 * @openapi
 * /api/admin/tags:
 *   get: { summary: List every tag across the library with usage counts, tags: [Admin] }
 */
router.get('/tags', listAdminTagsHandler);

/**
 * @openapi
 * /api/admin/tags/{tag}:
 *   patch:
 *     summary: Rename a tag globally (every font using the old tag is updated; dedupes if newName already present)
 *     tags: [Admin]
 *     requestBody:
 *       required: true
 *       content:
 *         application/json:
 *           schema:
 *             type: object
 *             required: [newName]
 *             properties: { newName: { type: string, minLength: 1, maxLength: 64 } }
 *     responses: { 200: { description: "{ updatedFonts: number }" } }
 *   delete:
 *     summary: Remove a tag from every font in the library
 *     tags: [Admin]
 *     responses: { 200: { description: "{ updatedFonts: number }" } }
 */
router.patch(
  '/tags/:tag',
  validate(tagParamSchema, 'params'),
  validate(renameTagBodySchema),
  renameAdminTagHandler,
);
router.delete('/tags/:tag', validate(tagParamSchema, 'params'), deleteAdminTagHandler);

/**
 * @openapi
 * /api/admin/tags/merge:
 *   post:
 *     summary: Collapse N source tags into a single target tag (dedupes per font)
 *     tags: [Admin]
 *     requestBody:
 *       required: true
 *       content:
 *         application/json:
 *           schema:
 *             type: object
 *             required: [sources, target]
 *             properties:
 *               sources: { type: array, items: { type: string }, minItems: 1, maxItems: 50 }
 *               target:  { type: string, minLength: 1, maxLength: 64 }
 *     responses: { 200: { description: "{ updatedFonts: number }" } }
 */
router.post('/tags/merge', validate(mergeTagsBodySchema), mergeAdminTagsHandler);

export default router;
