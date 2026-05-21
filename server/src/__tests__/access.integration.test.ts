import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import request from 'supertest';

const BASE_URL = process.env.TEST_BASE_URL || 'http://localhost:3001';
const agent = request(BASE_URL);

const SEED_ADMIN = {
  email: 'admin@typestack.local',
  password: process.env.TEST_ADMIN_PASSWORD || 'password123',
};

const RUN = `it-access-${Date.now()}`;
const TEST_PASSWORD = 'password123';
const TEST_EMAIL = `access-test-${Date.now()}@typestack.local`;

/**
 * Access enforcement integration tests.
 *
 * These exercise the security-sensitive routes end-to-end with both an admin
 * and a brand-new non-admin user that has no library memberships, and prove:
 *
 *   1. Source-bypass rule — subscription/system/user-installed are visible to
 *      every authenticated user regardless of library access.
 *   2. Local fonts are gated by library membership.
 *   3. Single-font endpoints (detail, preview) enforce the same rule.
 *   4. Admin-only endpoints reject non-admin tokens with 403.
 *   5. Library-access grants narrow the visibility correctly.
 */

interface FontsListResponse {
  data: Array<{ id: string; familyName: string; source: string }>;
  pagination: { total: number };
}

describe('access enforcement integration', () => {
  let adminToken: string;
  let userToken: string;
  let testUserId: string;
  let firstLocalFontId: string;
  let firstGoogleFontId: string;
  let allCreativeFontsId: string;

  beforeAll(async () => {
    // Admin login
    const al = await agent
      .post('/api/auth/login')
      .send({ ...SEED_ADMIN, machineId: `${RUN}-admin` });
    expect(al.status).toBe(200);
    adminToken = al.body.accessToken;

    // Pick reference font IDs we'll reason about
    const localList = (
      await agent
        .get('/api/fonts?source=local&pageSize=1')
        .set('Authorization', `Bearer ${adminToken}`)
    ).body as FontsListResponse;
    if (localList.data.length === 0) {
      throw new Error('access tests need at least one local font in the DB');
    }
    firstLocalFontId = localList.data[0].id;

    const googleList = (
      await agent
        .get('/api/fonts?source=google&pageSize=1')
        .set('Authorization', `Bearer ${adminToken}`)
    ).body as FontsListResponse;
    if (googleList.data.length === 0) {
      throw new Error('access tests need at least one google font in the DB');
    }
    firstGoogleFontId = googleList.data[0].id;

    // Find the curated team library
    const cols = await agent
      .get('/api/collections')
      .set('Authorization', `Bearer ${adminToken}`);
    const found = (cols.body.data as Array<{ id: string; name: string }>).find(
      (c) => c.name === 'All Creative Fonts',
    );
    if (!found) throw new Error('access tests need the seeded "All Creative Fonts" library');
    allCreativeFontsId = found.id;

    // Create a fresh non-admin user with no library memberships
    const created = await agent
      .post('/api/admin/users')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        email: TEST_EMAIL,
        name: 'Access Test',
        role: 'user',
        password: TEST_PASSWORD,
      });
    expect(created.status).toBe(201);
    testUserId = created.body.id;

    const ul = await agent
      .post('/api/auth/login')
      .send({
        email: TEST_EMAIL,
        password: TEST_PASSWORD,
        machineId: `${RUN}-user`,
      });
    expect(ul.status).toBe(200);
    userToken = ul.body.accessToken;
  });

  afterAll(async () => {
    if (!adminToken || !testUserId) return;
    await agent
      .delete(`/api/admin/users/${testUserId}`)
      .set('Authorization', `Bearer ${adminToken}`);
  });

  describe('font listing visibility', () => {
    it('non-admin sees zero local fonts before being granted a library', async () => {
      const r = await agent
        .get('/api/fonts?source=local&pageSize=1')
        .set('Authorization', `Bearer ${userToken}`);
      expect(r.status).toBe(200);
      expect(r.body.pagination.total).toBe(0);
    });

    it('non-admin sees google fonts without any library access (source bypass)', async () => {
      const r = await agent
        .get('/api/fonts?source=google&pageSize=1')
        .set('Authorization', `Bearer ${userToken}`);
      expect(r.status).toBe(200);
      expect(r.body.pagination.total).toBeGreaterThan(0);
    });

    it('non-admin sees system fonts without any library access', async () => {
      const r = await agent
        .get('/api/fonts?source=system&pageSize=1')
        .set('Authorization', `Bearer ${userToken}`);
      expect(r.status).toBe(200);
      expect(r.body.pagination.total).toBeGreaterThan(0);
    });

    it('admin sees the full local catalog', async () => {
      const r = await agent
        .get('/api/fonts?source=local&pageSize=1')
        .set('Authorization', `Bearer ${adminToken}`);
      expect(r.status).toBe(200);
      expect(r.body.pagination.total).toBeGreaterThan(0);
    });
  });

  describe('single-font endpoints', () => {
    it('non-admin gets 403 fetching a local font without library access', async () => {
      const r = await agent
        .get(`/api/fonts/${firstLocalFontId}`)
        .set('Authorization', `Bearer ${userToken}`);
      expect(r.status).toBe(403);
    });

    it('non-admin can fetch a google font without library access', async () => {
      const r = await agent
        .get(`/api/fonts/${firstGoogleFontId}`)
        .set('Authorization', `Bearer ${userToken}`);
      expect(r.status).toBe(200);
      expect(r.body.source).toBe('google');
    });

    it('non-admin gets 403 on local-font preview without access', async () => {
      const r = await agent
        .get(`/api/fonts/${firstLocalFontId}/preview`)
        .set('Authorization', `Bearer ${userToken}`);
      expect(r.status).toBe(403);
    });
  });

  describe('admin-only endpoints', () => {
    it('rejects non-admin from listing users', async () => {
      const r = await agent
        .get('/api/admin/users')
        .set('Authorization', `Bearer ${userToken}`);
      expect(r.status).toBe(403);
    });

    it('rejects non-admin from granting library access', async () => {
      const r = await agent
        .post(`/api/admin/users/${testUserId}/library-access`)
        .set('Authorization', `Bearer ${userToken}`)
        .send({ collectionId: allCreativeFontsId });
      expect(r.status).toBe(403);
    });

    it('rejects unauthenticated request entirely', async () => {
      const r = await agent.get('/api/admin/users');
      expect(r.status).toBe(401);
    });
  });

  describe('grant + revoke library access', () => {
    it('granting access exposes local fonts; revoking hides them again', async () => {
      // Before grant: 0 local visible
      const before = await agent
        .get('/api/fonts?source=local&pageSize=1')
        .set('Authorization', `Bearer ${userToken}`);
      expect(before.body.pagination.total).toBe(0);

      // Grant access
      const grant = await agent
        .post(`/api/admin/users/${testUserId}/library-access`)
        .set('Authorization', `Bearer ${adminToken}`)
        .send({ collectionId: allCreativeFontsId });
      expect([200, 201]).toContain(grant.status);

      // After grant: local visible
      const after = await agent
        .get('/api/fonts?source=local&pageSize=1')
        .set('Authorization', `Bearer ${userToken}`);
      expect(after.body.pagination.total).toBeGreaterThan(0);

      // Single-font detail now allowed
      const detail = await agent
        .get(`/api/fonts/${firstLocalFontId}`)
        .set('Authorization', `Bearer ${userToken}`);
      expect(detail.status).toBe(200);

      // Revoke
      const revoke = await agent
        .delete(`/api/admin/users/${testUserId}/library-access/${allCreativeFontsId}`)
        .set('Authorization', `Bearer ${adminToken}`);
      expect(revoke.status).toBe(200);

      // Back to invisible
      const final = await agent
        .get('/api/fonts?source=local&pageSize=1')
        .set('Authorization', `Bearer ${userToken}`);
      expect(final.body.pagination.total).toBe(0);
    });
  });
});
