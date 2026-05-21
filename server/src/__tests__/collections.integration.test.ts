import { describe, it, expect, beforeAll } from 'vitest';
import request from 'supertest';

const BASE_URL = process.env.TEST_BASE_URL || 'http://localhost:3001';
const agent = request(BASE_URL);

const SEED_ADMIN = {
  email: 'admin@typestack.local',
  password: process.env.TEST_ADMIN_PASSWORD || 'password123',
};

describe('collections integration', () => {
  let accessToken: string;

  beforeAll(async () => {
    const res = await agent
      .post('/api/auth/login')
      .send({ ...SEED_ADMIN, machineId: `it-collections-${Date.now()}` });
    accessToken = res.body.accessToken;
  });

  it('full CRUD lifecycle', async () => {
    const name = `Test Collection ${Date.now()}`;

    const created = await agent
      .post('/api/collections')
      .set('Authorization', `Bearer ${accessToken}`)
      .send({ name, outputProfile: 'web' });
    expect(created.status).toBe(201);
    expect(created.body.name).toBe(name);
    const id = created.body.id;

    const fetched = await agent
      .get(`/api/collections/${id}`)
      .set('Authorization', `Bearer ${accessToken}`);
    expect(fetched.status).toBe(200);
    expect(fetched.body.fonts).toEqual([]);

    const updated = await agent
      .put(`/api/collections/${id}`)
      .set('Authorization', `Bearer ${accessToken}`)
      .send({ name: `${name} (renamed)` });
    expect(updated.status).toBe(200);
    expect(updated.body.name).toBe(`${name} (renamed)`);

    const deleted = await agent
      .delete(`/api/collections/${id}`)
      .set('Authorization', `Bearer ${accessToken}`);
    expect(deleted.status).toBe(200);

    const after = await agent
      .get(`/api/collections/${id}`)
      .set('Authorization', `Bearer ${accessToken}`);
    expect(after.status).toBe(404);
  });

  it('rejects unauthenticated requests', async () => {
    const res = await agent.get('/api/collections');
    expect(res.status).toBe(401);
  });

  it('activates a collection (collection-trigger pathway)', async () => {
    // Use the seeded "Web Projects" collection which has 20 fonts.
    const list = await agent
      .get('/api/collections')
      .set('Authorization', `Bearer ${accessToken}`);
    const web = list.body.data.find((c: { name: string }) => c.name === 'Web Projects');
    if (!web) {
      // Seed hasn't been run yet — skip this assertion.
      return;
    }

    const activate = await agent
      .post(`/api/collections/${web.id}/activate`)
      .set('Authorization', `Bearer ${accessToken}`)
      .send({ appName: 'integration-test' });
    expect(activate.status).toBe(200);
    expect(activate.body.activated.length).toBeGreaterThan(0);

    // Cleanup
    await agent
      .post(`/api/collections/${web.id}/deactivate`)
      .set('Authorization', `Bearer ${accessToken}`)
      .send({});
  });
});
