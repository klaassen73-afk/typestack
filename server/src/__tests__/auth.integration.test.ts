import { describe, it, expect } from 'vitest';
import request from 'supertest';

const BASE_URL = process.env.TEST_BASE_URL || 'http://localhost:3001';
const agent = request(BASE_URL);

// The dev stack must be running. Tests use unique machine ids per case so
// they don't collide with each other or with the dev session.
const SEED_ADMIN = {
  email: 'admin@typestack.local',
  password: process.env.TEST_ADMIN_PASSWORD || 'password123',
};

describe('auth integration', () => {
  it('logs in with valid credentials', async () => {
    const res = await agent
      .post('/api/auth/login')
      .send({ ...SEED_ADMIN, machineId: `it-login-${Date.now()}` });

    expect(res.status).toBe(200);
    expect(res.body.accessToken).toBeTypeOf('string');
    expect(res.body.refreshToken).toBeTypeOf('string');
    expect(res.body.user.email).toBe(SEED_ADMIN.email);
    expect(res.body.user.role).toBe('admin');
  });

  it('rejects bad password with 401', async () => {
    const res = await agent
      .post('/api/auth/login')
      .send({ email: SEED_ADMIN.email, password: 'wrong', machineId: 'it-badpw' });
    expect(res.status).toBe(401);
    expect(res.body.error?.code).toBe('UNAUTHORIZED');
  });

  it('rotates refresh tokens (old token revoked after refresh)', async () => {
    const machineId = `it-rotation-${Date.now()}`;
    const login = await agent
      .post('/api/auth/login')
      .send({ ...SEED_ADMIN, machineId });
    expect(login.status).toBe(200);
    const originalRefresh = login.body.refreshToken;

    const firstRefresh = await agent
      .post('/api/auth/refresh')
      .send({ refreshToken: originalRefresh, machineId });
    expect(firstRefresh.status).toBe(200);
    expect(firstRefresh.body.refreshToken).not.toBe(originalRefresh);

    const replay = await agent
      .post('/api/auth/refresh')
      .send({ refreshToken: originalRefresh, machineId });
    expect(replay.status).toBe(401);
  });

  it('rejects refresh with mismatched machineId (defensive revoke)', async () => {
    const machineId = `it-mismatch-${Date.now()}`;
    const login = await agent
      .post('/api/auth/login')
      .send({ ...SEED_ADMIN, machineId });
    const refreshToken = login.body.refreshToken;

    const mismatched = await agent
      .post('/api/auth/refresh')
      .send({ refreshToken, machineId: `${machineId}-DIFFERENT` });
    expect(mismatched.status).toBe(401);

    // After mismatch, even the legitimate machineId is rejected (defensively revoked).
    const afterRevoke = await agent
      .post('/api/auth/refresh')
      .send({ refreshToken, machineId });
    expect(afterRevoke.status).toBe(401);
  });
});
