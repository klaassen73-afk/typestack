import { Router } from 'express';
import { validate } from '../middleware/validate';
import { authenticate } from '../middleware/authenticate';
import { authRateLimit } from '../middleware/rateLimit';
import { loginSchema, refreshSchema, logoutSchema } from '../validators/auth';
import {
  loginHandler,
  logoutHandler,
  markOnboardedHandler,
  meHandler,
  refreshHandler,
} from '../controllers/authController';

const router = Router();
router.use(authRateLimit);

/**
 * @openapi
 * /api/auth/login:
 *   post:
 *     summary: Log in with email and password
 *     tags: [Auth]
 *     security: []
 *     requestBody:
 *       required: true
 *       content:
 *         application/json:
 *           schema:
 *             type: object
 *             required: [email, password, machineId]
 *             properties:
 *               email:     { type: string, format: email }
 *               password:  { type: string }
 *               machineId: { type: string, description: "Stable per-device identifier" }
 *     responses:
 *       200: { description: Tokens issued }
 *       401: { description: Invalid credentials }
 *       429: { description: Rate limited }
 */
router.post('/login', validate(loginSchema), loginHandler);

/**
 * @openapi
 * /api/auth/refresh:
 *   post:
 *     summary: Exchange a refresh token for a new access + refresh pair
 *     tags: [Auth]
 *     security: []
 *     requestBody:
 *       required: true
 *       content:
 *         application/json:
 *           schema:
 *             type: object
 *             required: [refreshToken, machineId]
 *             properties:
 *               refreshToken: { type: string }
 *               machineId:    { type: string }
 *     responses:
 *       200: { description: New tokens issued (rotation; old refresh token is revoked) }
 *       401: { description: Invalid, expired, or revoked refresh token }
 */
router.post('/refresh', validate(refreshSchema), refreshHandler);

/**
 * @openapi
 * /api/auth/logout:
 *   post:
 *     summary: Revoke a refresh token (idempotent)
 *     tags: [Auth]
 *     security: []
 *     requestBody:
 *       required: true
 *       content:
 *         application/json:
 *           schema:
 *             type: object
 *             required: [refreshToken]
 *             properties:
 *               refreshToken: { type: string }
 *     responses:
 *       200: { description: Token revoked }
 */
router.post('/logout', validate(logoutSchema), logoutHandler);

/**
 * @openapi
 * /api/auth/me:
 *   get:
 *     summary: Current authenticated user (includes onboardedAt — null while the welcome flow is pending)
 *     tags: [Auth]
 *     responses:
 *       200: { description: PublicUser }
 */
router.get('/me', authenticate, meHandler);

/**
 * @openapi
 * /api/auth/onboarded:
 *   post:
 *     summary: Mark the current user as having completed the first-launch welcome
 *     tags: [Auth]
 *     responses:
 *       200: { description: Updated PublicUser with onboardedAt set }
 */
router.post('/onboarded', authenticate, markOnboardedHandler);

export default router;
