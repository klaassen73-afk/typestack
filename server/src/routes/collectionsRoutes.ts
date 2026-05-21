import { Router } from 'express';
import { validate } from '../middleware/validate';
import { authenticate } from '../middleware/authenticate';
import { generalRateLimit } from '../middleware/rateLimit';
import {
  addFontToCollectionSchema,
  addMemberBodySchema,
  collectionActivationBodySchema,
  collectionFontParamSchema,
  collectionIdParamSchema,
  collectionMemberParamSchema,
  createCollectionSchema,
  exportFormatQuerySchema,
  updateCollectionSchema,
} from '../validators/collections';
import { createRuleSchema } from '../validators/autoActivation';
import {
  activateCollectionHandler,
  addFontHandler,
  addMemberHandler,
  createCollectionHandler,
  deactivateCollectionHandler,
  deleteCollectionHandler,
  exportCollectionHandler,
  getCollectionHandler,
  listCollectionsHandler,
  listMembersHandler,
  removeFontHandler,
  removeMemberHandler,
  updateCollectionHandler,
} from '../controllers/collectionsController';
import {
  createRuleHandler,
  listRulesForCollectionHandler,
} from '../controllers/autoActivationRulesController';

const router = Router();
router.use(authenticate, generalRateLimit);

/**
 * @openapi
 * /api/collections:
 *   get:  { summary: List the current user's collections, tags: [Collections], responses: { 200: { description: Collections } } }
 *   post:
 *     summary: Create a collection
 *     tags: [Collections]
 *     requestBody:
 *       required: true
 *       content:
 *         application/json:
 *           schema:
 *             type: object
 *             required: [name]
 *             properties:
 *               name:          { type: string }
 *               description:   { type: string, nullable: true }
 *               outputProfile: { type: string, enum: [print, web, video, presentation], nullable: true }
 *     responses:
 *       201: { description: Created }
 */
router.get('/', listCollectionsHandler);
router.post('/', validate(createCollectionSchema), createCollectionHandler);

/**
 * @openapi
 * /api/collections/{id}:
 *   get:    { summary: Get a collection with its fonts, tags: [Collections], responses: { 200: { description: Collection } } }
 *   put:    { summary: Update a collection, tags: [Collections], responses: { 200: { description: Updated } } }
 *   delete: { summary: Delete a collection, tags: [Collections], responses: { 200: { description: Deleted } } }
 */
router.get('/:id', validate(collectionIdParamSchema, 'params'), getCollectionHandler);
router.put(
  '/:id',
  validate(collectionIdParamSchema, 'params'),
  validate(updateCollectionSchema),
  updateCollectionHandler,
);
router.delete('/:id', validate(collectionIdParamSchema, 'params'), deleteCollectionHandler);

/**
 * @openapi
 * /api/collections/{id}/fonts:
 *   post:
 *     summary: Add a font to a collection
 *     tags: [Collections]
 *     responses:
 *       201: { description: Added }
 *       200: { description: Already present }
 */
router.post(
  '/:id/fonts',
  validate(collectionIdParamSchema, 'params'),
  validate(addFontToCollectionSchema),
  addFontHandler,
);

/**
 * @openapi
 * /api/collections/{id}/fonts/{fontId}:
 *   delete: { summary: Remove a font from a collection, tags: [Collections], responses: { 200: { description: Removed } } }
 */
router.delete(
  '/:id/fonts/:fontId',
  validate(collectionFontParamSchema, 'params'),
  removeFontHandler,
);

/**
 * @openapi
 * /api/collections/{id}/activate:
 *   post:
 *     summary: Activate every font in this collection for the current user
 *     tags: [Collections]
 *     responses:
 *       200: { description: "{ activated, state, collectionId }" }
 */
router.post(
  '/:id/activate',
  validate(collectionIdParamSchema, 'params'),
  validate(collectionActivationBodySchema),
  activateCollectionHandler,
);

/**
 * @openapi
 * /api/collections/{id}/deactivate:
 *   post:
 *     summary: Deactivate every font in this collection for the current user
 *     tags: [Collections]
 *     responses:
 *       200: { description: "{ deactivated, state, collectionId }" }
 */
router.post(
  '/:id/deactivate',
  validate(collectionIdParamSchema, 'params'),
  validate(collectionActivationBodySchema),
  deactivateCollectionHandler,
);

/**
 * @openapi
 * /api/collections/{id}/export:
 *   get:
 *     summary: Export a collection as JSON manifest, CSS, or zip
 *     tags: [Collections]
 *     parameters:
 *       - { in: query, name: format, schema: { type: string, enum: [json, css, zip], default: json } }
 *     responses:
 *       200: { description: Export }
 *       501: { description: Zip export is implemented in phase 12 }
 */
router.get(
  '/:id/export',
  validate(collectionIdParamSchema, 'params'),
  validate(exportFormatQuerySchema, 'query'),
  exportCollectionHandler,
);

/**
 * @openapi
 * /api/collections/{id}/members:
 *   get:
 *     summary: List the users who have access to this collection (owner-or-member-or-admin to read)
 *     tags: [Collections]
 *     responses: { 200: { description: "{ ownerUserId, members: [{userId,email,name,addedAt}] }" } }
 *   post:
 *     summary: Add a user as a member of this collection (owner/admin only)
 *     tags: [Collections]
 *     requestBody:
 *       required: true
 *       content:
 *         application/json:
 *           schema:
 *             type: object
 *             required: [userId]
 *             properties:
 *               userId: { type: string, format: uuid }
 *     responses:
 *       201: { description: Added }
 *       200: { description: Already a member, or user is the owner }
 */
router.get('/:id/members', validate(collectionIdParamSchema, 'params'), listMembersHandler);
router.post(
  '/:id/members',
  validate(collectionIdParamSchema, 'params'),
  validate(addMemberBodySchema),
  addMemberHandler,
);

/**
 * @openapi
 * /api/collections/{id}/members/{userId}:
 *   delete:
 *     summary: Revoke a user's access to this collection (owner/admin only)
 *     tags: [Collections]
 *     responses: { 200: { description: Removed } }
 */
router.delete(
  '/:id/members/:userId',
  validate(collectionMemberParamSchema, 'params'),
  removeMemberHandler,
);

/**
 * @openapi
 * /api/collections/{id}/auto-activation-rules:
 *   get:
 *     summary: List the current user's auto-activation rules targeting this collection
 *     tags: [AutoActivation]
 *     responses: { 200: { description: "{ data: AutoActivationRule[] }" } }
 *   post:
 *     summary: Add an auto-activation rule for this collection
 *     tags: [AutoActivation]
 *     requestBody:
 *       required: true
 *       content:
 *         application/json:
 *           schema:
 *             type: object
 *             required: [bundleId]
 *             properties:
 *               bundleId: { type: string, example: "com.adobe.InDesign" }
 *               appName:  { type: string, nullable: true }
 *               priority: { type: integer, default: 0 }
 *               enabled:  { type: boolean, default: true }
 *     responses:
 *       201: { description: Created rule }
 *       409: { description: A rule for this app+collection already exists }
 */
router.get(
  '/:id/auto-activation-rules',
  validate(collectionIdParamSchema, 'params'),
  listRulesForCollectionHandler,
);
router.post(
  '/:id/auto-activation-rules',
  validate(collectionIdParamSchema, 'params'),
  validate(createRuleSchema),
  createRuleHandler,
);

export default router;
