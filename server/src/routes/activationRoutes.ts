import { Router } from 'express';
import { validate } from '../middleware/validate';
import { authenticate } from '../middleware/authenticate';
import { generalRateLimit } from '../middleware/rateLimit';
import {
  activateBodySchema,
  deactivateBodySchema,
  syncBodySchema,
} from '../validators/activation';
import { applyAutoBodySchema } from '../validators/autoActivation';
import {
  activateHandler,
  applyAutoHandler,
  clearTemporaryHandler,
  deactivateHandler,
  getStateHandler,
  historyHandler,
  streamHandler,
  syncHandler,
} from '../controllers/activationController';

const router = Router();
router.use(authenticate, generalRateLimit);

/**
 * @openapi
 * /api/activation/state:
 *   get: { summary: Current activation state for the authenticated user, tags: [Activation], responses: { 200: { description: ActivationState } } }
 */
router.get('/state', getStateHandler);

/**
 * @openapi
 * /api/activation/activate:
 *   post:
 *     summary: Activate fonts for the current user
 *     tags: [Activation]
 *     requestBody:
 *       required: true
 *       content:
 *         application/json:
 *           schema:
 *             type: object
 *             required: [fontIds]
 *             properties:
 *               fontIds:     { type: array, items: { type: string, format: uuid } }
 *               triggeredBy: { type: string, enum: [manual, auto, collection], default: manual }
 *               appName:     { type: string, nullable: true }
 *     responses:
 *       200: { description: Updated activation state }
 */
router.post('/activate', validate(activateBodySchema), activateHandler);

/**
 * @openapi
 * /api/activation/deactivate:
 *   post: { summary: Deactivate fonts, tags: [Activation], responses: { 200: { description: Updated state } } }
 */
router.post('/deactivate', validate(deactivateBodySchema), deactivateHandler);

/**
 * @openapi
 * /api/activation/auto:
 *   post:
 *     summary: Apply auto-activation rules for the frontmost app
 *     description: |
 *       Called by the desktop client when the macOS frontmost app changes.
 *       The server looks up enabled rules for (current user, bundleId), unions
 *       all targeted collections' fonts, deactivates any prior auto/temporary
 *       activations not in the new set, and activates the new set as
 *       (triggered_by='auto', mode='temporary'). Manual and permanent
 *       activations are never touched.
 *     tags: [Activation]
 *     requestBody:
 *       required: true
 *       content:
 *         application/json:
 *           schema:
 *             type: object
 *             required: [bundleId]
 *             properties:
 *               bundleId: { type: string, example: "com.adobe.InDesign" }
 *               appName:  { type: string, nullable: true, example: "Adobe InDesign 2026" }
 *     responses:
 *       200: { description: "{ bundleId, appName, matchedRuleIds, activated, deactivated, state }" }
 */
router.post('/auto', validate(applyAutoBodySchema), applyAutoHandler);

/**
 * @openapi
 * /api/activation/clear-temporary:
 *   post:
 *     summary: Drop all temporary activations for the current user (called by desktop client on launch)
 *     tags: [Activation]
 *     responses:
 *       200: { description: cleared list + new state }
 */
router.post('/clear-temporary', clearTemporaryHandler);

/**
 * @openapi
 * /api/activation/sync:
 *   post:
 *     summary: Desktop sync — desktop posts its identity and gets back canonical state
 *     tags: [Activation]
 *     responses:
 *       200: { description: state + syncedAt }
 */
router.post('/sync', validate(syncBodySchema), syncHandler);

/**
 * @openapi
 * /api/activation/history:
 *   get:
 *     summary: Recent activation events for the current user
 *     tags: [Activation]
 *     parameters:
 *       - { in: query, name: limit, schema: { type: integer, default: 100, maximum: 500 } }
 *     responses:
 *       200: { description: Events }
 */
router.get('/history', historyHandler);

/**
 * @openapi
 * /api/activation/stream:
 *   get:
 *     summary: SSE stream of activation state changes
 *     tags: [Activation]
 *     responses:
 *       200: { description: text/event-stream — `state` event with the full ActivationState on every change }
 */
router.get('/stream', streamHandler);

export default router;
