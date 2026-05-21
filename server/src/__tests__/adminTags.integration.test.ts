import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import request from 'supertest';

const BASE_URL = process.env.TEST_BASE_URL || 'http://localhost:3001';
const agent = request(BASE_URL);

const SEED_ADMIN = {
  email: 'admin@typestack.local',
  password: process.env.TEST_ADMIN_PASSWORD || 'password123',
};

const RUN = `it-admintags-${Date.now()}`;
// Unique per-run tag stems so reruns don't collide with leftover data.
const STEM = `${RUN}-`;
const TAG_A = `${STEM}alpha`;
const TAG_B = `${STEM}bravo`;
const TAG_C = `${STEM}charlie`;
const TAG_MERGED = `${STEM}merged`;

describe('admin tag governance', () => {
  let adminToken: string;
  let fontIds: string[] = [];

  beforeAll(async () => {
    const al = await agent
      .post('/api/auth/login')
      .send({ ...SEED_ADMIN, machineId: `${RUN}-admin` });
    expect(al.status).toBe(200);
    adminToken = al.body.accessToken;

    // Grab three accessible fonts and stamp them with our test tags so we can
    // rename/merge/delete without disturbing seeded data.
    const list = await agent
      .get('/api/fonts?pageSize=3')
      .set('Authorization', `Bearer ${adminToken}`);
    expect(list.status).toBe(200);
    fontIds = list.body.data.map((f: { id: string }) => f.id);
    expect(fontIds.length).toBe(3);

    // Font 0: TAG_A
    // Font 1: TAG_A + TAG_B
    // Font 2: TAG_B + TAG_C
    const stampings: Array<[string, string]> = [
      [fontIds[0], TAG_A],
      [fontIds[1], TAG_A],
      [fontIds[1], TAG_B],
      [fontIds[2], TAG_B],
      [fontIds[2], TAG_C],
    ];
    for (const [fontId, tag] of stampings) {
      const r = await agent
        .post(`/api/tags/font/${fontId}`)
        .set('Authorization', `Bearer ${adminToken}`)
        .send({ tag });
      expect(r.status).toBe(200);
    }
  });

  afterAll(async () => {
    // Best-effort cleanup of any of our stems still lingering.
    for (const tag of [TAG_A, TAG_B, TAG_C, TAG_MERGED]) {
      await agent
        .delete(`/api/admin/tags/${encodeURIComponent(tag)}`)
        .set('Authorization', `Bearer ${adminToken}`);
    }
  });

  it('lists tags including our newly stamped ones', async () => {
    const r = await agent.get('/api/admin/tags').set('Authorization', `Bearer ${adminToken}`);
    expect(r.status).toBe(200);
    const tagMap = new Map<string, number>(
      r.body.data.map((t: { tag: string; count: number }) => [t.tag, t.count]),
    );
    expect(tagMap.get(TAG_A)).toBe(2);
    expect(tagMap.get(TAG_B)).toBe(2);
    expect(tagMap.get(TAG_C)).toBe(1);
  });

  it('renames a tag globally', async () => {
    const newName = `${STEM}alpha-renamed`;
    const r = await agent
      .patch(`/api/admin/tags/${encodeURIComponent(TAG_A)}`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ newName });
    expect(r.status).toBe(200);
    expect(r.body.updatedFonts).toBe(2);

    const list = await agent.get('/api/admin/tags').set('Authorization', `Bearer ${adminToken}`);
    const tags = new Map<string, number>(
      list.body.data.map((t: { tag: string; count: number }) => [t.tag, t.count]),
    );
    expect(tags.get(TAG_A)).toBeUndefined();
    expect(tags.get(newName)).toBe(2);

    // Rename back so the merge step below works on a known shape.
    const r2 = await agent
      .patch(`/api/admin/tags/${encodeURIComponent(newName)}`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ newName: TAG_A });
    expect(r2.status).toBe(200);
  });

  it('merges two tags into a target, deduping fonts that had both', async () => {
    // Font 1 currently has [TAG_A, TAG_B]. Merging A+B into TAG_MERGED should
    // collapse to just [TAG_MERGED] on Font 1 (no duplicate).
    const r = await agent
      .post('/api/admin/tags/merge')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ sources: [TAG_A, TAG_B], target: TAG_MERGED });
    expect(r.status).toBe(200);
    // Font 0 (had A), Font 1 (had A+B), Font 2 (had B+C) → 3 rows touched.
    expect(r.body.updatedFonts).toBe(3);

    const list = await agent.get('/api/admin/tags').set('Authorization', `Bearer ${adminToken}`);
    const tags = new Map<string, number>(
      list.body.data.map((t: { tag: string; count: number }) => [t.tag, t.count]),
    );
    expect(tags.get(TAG_A)).toBeUndefined();
    expect(tags.get(TAG_B)).toBeUndefined();
    expect(tags.get(TAG_MERGED)).toBe(3);
    // TAG_C should survive untouched.
    expect(tags.get(TAG_C)).toBe(1);
  });

  it('deletes a tag globally', async () => {
    const r = await agent
      .delete(`/api/admin/tags/${encodeURIComponent(TAG_C)}`)
      .set('Authorization', `Bearer ${adminToken}`);
    expect(r.status).toBe(200);
    expect(r.body.updatedFonts).toBe(1);

    const list = await agent.get('/api/admin/tags').set('Authorization', `Bearer ${adminToken}`);
    const tags = new Map<string, number>(
      list.body.data.map((t: { tag: string; count: number }) => [t.tag, t.count]),
    );
    expect(tags.get(TAG_C)).toBeUndefined();
  });

  it('rejects non-admin tokens with 403', async () => {
    // Create a fresh non-admin via admin endpoint, then try to hit the tag routes.
    const email = `tag-noadmin-${Date.now()}@typestack.local`;
    const created = await agent
      .post('/api/admin/users')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ email, name: 'No Admin', password: 'password123' });
    expect(created.status).toBe(201);
    const userId = created.body.id;

    const login = await agent
      .post('/api/auth/login')
      .send({ email, password: 'password123', machineId: `${RUN}-noadmin` });
    expect(login.status).toBe(200);
    const userToken = login.body.accessToken;

    const r = await agent.get('/api/admin/tags').set('Authorization', `Bearer ${userToken}`);
    expect(r.status).toBe(403);

    // Cleanup.
    await agent
      .delete(`/api/admin/users/${userId}`)
      .set('Authorization', `Bearer ${adminToken}`);
  });
});
