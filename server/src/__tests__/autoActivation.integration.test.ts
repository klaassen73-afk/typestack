import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import request from 'supertest';

const BASE_URL = process.env.TEST_BASE_URL || 'http://localhost:3001';
const agent = request(BASE_URL);

const SEED_ADMIN = {
  email: 'admin@typestack.local',
  password: process.env.TEST_ADMIN_PASSWORD || 'password123',
};

// Each test run uses a unique bundleId so concurrent runs don't fight over
// the same auto-activation slot for the admin user.
const RUN = `it-auto-${Date.now()}`;
const BUNDLE_A = `com.test.${RUN}.a`;
const BUNDLE_B = `com.test.${RUN}.b`;

interface FontSummary { id: string }

interface ActivationStateBody {
  state: {
    activeFonts: Array<{
      fontId: string;
      triggeredBy: 'manual' | 'auto' | 'collection';
      mode: 'temporary' | 'permanent';
    }>;
  };
}

describe('auto-activation integration', () => {
  let accessToken: string;
  let collectionId: string;
  let collectionFontIds: string[] = [];
  let permanentFontId: string | null = null;
  let createdRuleId: string | null = null;

  beforeAll(async () => {
    const login = await agent
      .post('/api/auth/login')
      .send({ ...SEED_ADMIN, machineId: RUN });
    expect(login.status).toBe(200);
    accessToken = login.body.accessToken;

    // Need a few real font IDs so we can build a collection plus a separate
    // permanent activation that should survive auto-switches.
    const fontsRes = await agent
      .get('/api/fonts?pageSize=10')
      .set('Authorization', `Bearer ${accessToken}`);
    expect(fontsRes.status).toBe(200);
    const fonts: FontSummary[] = fontsRes.body.data;
    if (fonts.length < 3) {
      throw new Error(
        'auto-activation test needs at least 3 fonts in the DB — run the seed/ingest first',
      );
    }
    collectionFontIds = [fonts[0].id, fonts[1].id];
    permanentFontId = fonts[2].id;

    const created = await agent
      .post('/api/collections')
      .set('Authorization', `Bearer ${accessToken}`)
      .send({ name: `AutoActivation Test ${RUN}` });
    expect(created.status).toBe(201);
    collectionId = created.body.id;

    for (const fid of collectionFontIds) {
      const add = await agent
        .post(`/api/collections/${collectionId}/fonts`)
        .set('Authorization', `Bearer ${accessToken}`)
        .send({ fontId: fid });
      expect([200, 201]).toContain(add.status);
    }
  });

  afterAll(async () => {
    if (!accessToken) return;
    // Best-effort cleanup so a failed run doesn't leave permanent rows behind.
    if (createdRuleId) {
      await agent
        .delete(`/api/auto-activation-rules/${createdRuleId}`)
        .set('Authorization', `Bearer ${accessToken}`)
        .send();
    }
    if (permanentFontId) {
      await agent
        .post('/api/activation/deactivate')
        .set('Authorization', `Bearer ${accessToken}`)
        .send({ fontIds: [permanentFontId] });
    }
    // Clear any lingering auto-temporary activations from this run.
    await agent
      .post('/api/activation/auto')
      .set('Authorization', `Bearer ${accessToken}`)
      .send({ bundleId: BUNDLE_B });
    if (collectionId) {
      await agent
        .delete(`/api/collections/${collectionId}`)
        .set('Authorization', `Bearer ${accessToken}`)
        .send();
    }
  });

  it('creates a rule for a (bundleId, collection) pair', async () => {
    const create = await agent
      .post(`/api/collections/${collectionId}/auto-activation-rules`)
      .set('Authorization', `Bearer ${accessToken}`)
      .send({ bundleId: BUNDLE_A, appName: 'Test App A' });
    expect(create.status).toBe(201);
    expect(create.body.bundleId).toBe(BUNDLE_A);
    expect(create.body.collectionId).toBe(collectionId);
    expect(create.body.enabled).toBe(true);
    createdRuleId = create.body.id;

    // Duplicate (user, bundleId, collection) → 409.
    const dup = await agent
      .post(`/api/collections/${collectionId}/auto-activation-rules`)
      .set('Authorization', `Bearer ${accessToken}`)
      .send({ bundleId: BUNDLE_A });
    expect(dup.status).toBe(409);
  });

  it('activates the collection as auto/temporary when the bundleId matches', async () => {
    const apply = await agent
      .post('/api/activation/auto')
      .set('Authorization', `Bearer ${accessToken}`)
      .send({ bundleId: BUNDLE_A, appName: 'Test App A' });
    expect(apply.status).toBe(200);
    const body = apply.body as ActivationStateBody & { activated: string[] };
    expect(body.activated.sort()).toEqual([...collectionFontIds].sort());

    const autoTempIds = body.state.activeFonts
      .filter((f) => f.triggeredBy === 'auto' && f.mode === 'temporary')
      .map((f) => f.fontId)
      .sort();
    expect(autoTempIds).toEqual([...collectionFontIds].sort());
  });

  it('deactivates the prior auto/temp set when switching to an unmatched bundleId', async () => {
    const apply = await agent
      .post('/api/activation/auto')
      .set('Authorization', `Bearer ${accessToken}`)
      .send({ bundleId: BUNDLE_B });
    expect(apply.status).toBe(200);
    expect(apply.body.activated).toEqual([]);
    expect((apply.body.deactivated as string[]).sort()).toEqual([...collectionFontIds].sort());

    const stillAutoTemp = (apply.body.state.activeFonts as Array<{ triggeredBy: string; mode: string }>).filter(
      (f) => f.triggeredBy === 'auto' && f.mode === 'temporary',
    );
    expect(stillAutoTemp).toEqual([]);
  });

  it('leaves permanent + manually activated fonts alone on app switch', async () => {
    // Manually activate a font outside the collection as permanent.
    const manual = await agent
      .post('/api/activation/activate')
      .set('Authorization', `Bearer ${accessToken}`)
      .send({
        fontIds: [permanentFontId!],
        triggeredBy: 'manual',
        mode: 'permanent',
      });
    expect(manual.status).toBe(200);

    // Switch to A (rule matches): collection fonts come in as auto/temp.
    const toA = await agent
      .post('/api/activation/auto')
      .set('Authorization', `Bearer ${accessToken}`)
      .send({ bundleId: BUNDLE_A });
    expect(toA.status).toBe(200);

    // Switch to B (no rule): only auto/temp gets cleared. The permanent
    // manual activation must still be present.
    const toB = await agent
      .post('/api/activation/auto')
      .set('Authorization', `Bearer ${accessToken}`)
      .send({ bundleId: BUNDLE_B });
    expect(toB.status).toBe(200);
    const remaining = toB.body.state.activeFonts as Array<{
      fontId: string;
      triggeredBy: string;
      mode: string;
    }>;
    const permanentStill = remaining.find((f) => f.fontId === permanentFontId);
    expect(permanentStill).toBeTruthy();
    expect(permanentStill?.mode).toBe('permanent');
  });

  it('lists the current user’s rules across all collections', async () => {
    const list = await agent
      .get('/api/auto-activation-rules')
      .set('Authorization', `Bearer ${accessToken}`);
    expect(list.status).toBe(200);
    const found = (list.body.data as Array<{ id: string }>).find((r) => r.id === createdRuleId);
    expect(found).toBeTruthy();
  });

  it('toggles a rule off and stops auto-applying it', async () => {
    const patched = await agent
      .patch(`/api/auto-activation-rules/${createdRuleId}`)
      .set('Authorization', `Bearer ${accessToken}`)
      .send({ enabled: false });
    expect(patched.status).toBe(200);
    expect(patched.body.enabled).toBe(false);

    const apply = await agent
      .post('/api/activation/auto')
      .set('Authorization', `Bearer ${accessToken}`)
      .send({ bundleId: BUNDLE_A });
    expect(apply.status).toBe(200);
    expect(apply.body.matchedRuleIds).toEqual([]);
    expect(apply.body.activated).toEqual([]);
  });
});
