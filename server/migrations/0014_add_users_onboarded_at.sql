-- Up Migration
-- Track when a user has dismissed the onboarding flow so the web client knows
-- whether to show the welcome modal. NULL = hasn't seen it; timestamptz = the
-- moment they finished it.
ALTER TABLE users
  ADD COLUMN onboarded_at TIMESTAMPTZ;

-- Existing seeded admin/test users don't need the modal — they predate the
-- feature and are presumed to know how the app works.
UPDATE users SET onboarded_at = created_at WHERE onboarded_at IS NULL;

-- Down Migration
ALTER TABLE users DROP COLUMN IF EXISTS onboarded_at;
