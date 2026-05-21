-- Up Migration
CREATE TABLE users (
  id            UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  email         TEXT UNIQUE NOT NULL,
  name          TEXT NOT NULL,
  role          user_role NOT NULL DEFAULT 'user',
  password_hash TEXT NOT NULL,
  last_seen_at  TIMESTAMPTZ,
  created_at    TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- Per-machine refresh tokens so web + desktop + multiple devices can hold
-- independent sessions for the same user. Replaces the spec's single
-- users.refresh_token_hash / users.machine_id columns.
CREATE TABLE refresh_tokens (
  id           UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id      UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  machine_id   TEXT NOT NULL,
  token_hash   TEXT NOT NULL,
  user_agent   TEXT,
  ip_address   INET,
  expires_at   TIMESTAMPTZ NOT NULL,
  created_at   TIMESTAMPTZ NOT NULL DEFAULT now(),
  last_used_at TIMESTAMPTZ,
  revoked_at   TIMESTAMPTZ
);

CREATE INDEX refresh_tokens_user_id_idx       ON refresh_tokens (user_id);
CREATE INDEX refresh_tokens_user_machine_idx  ON refresh_tokens (user_id, machine_id);
CREATE UNIQUE INDEX refresh_tokens_hash_idx   ON refresh_tokens (token_hash);
CREATE INDEX refresh_tokens_expires_at_idx    ON refresh_tokens (expires_at);

-- Down Migration
DROP TABLE IF EXISTS refresh_tokens;
DROP TABLE IF EXISTS users;
