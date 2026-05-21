import { Router } from 'express';
import { authenticate } from '../middleware/authenticate';
import { generalRateLimit } from '../middleware/rateLimit';
import { validate } from '../middleware/validate';
import {
  ruleIdParamSchema,
  updateRuleSchema,
} from '../validators/autoActivation';
import {
  deleteRuleHandler,
  listMyRulesHandler,
  updateRuleHandler,
} from '../controllers/autoActivationRulesController';

// Routes that aren't naturally nested under /api/collections/:id live here.
// Per-collection list/create is mounted in collectionsRoutes for proximity.
const router = Router();
router.use(authenticate, generalRateLimit);

/**
 * @openapi
 * /api/auto-activation-rules:
 *   get:
 *     summary: List the current user's auto-activation rules across all collections
 *     tags: [AutoActivation]
 *     responses:
 *       200: { description: "{ data: AutoActivationRule[] }" }
 */
router.get('/', listMyRulesHandler);

/**
 * @openapi
 * /api/auto-activation-rules/{ruleId}:
 *   patch:
 *     summary: Update an auto-activation rule (owner-only)
 *     tags: [AutoActivation]
 *     responses:
 *       200: { description: Updated rule }
 *   delete:
 *     summary: Delete an auto-activation rule (owner-only)
 *     tags: [AutoActivation]
 *     responses:
 *       200: { description: Deleted }
 */
router.patch(
  '/:ruleId',
  validate(ruleIdParamSchema, 'params'),
  validate(updateRuleSchema),
  updateRuleHandler,
);
router.delete('/:ruleId', validate(ruleIdParamSchema, 'params'), deleteRuleHandler);

export default router;
