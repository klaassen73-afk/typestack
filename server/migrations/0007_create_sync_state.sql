-- Up Migration
-- Per-machine sync state so each device tracks its own last-sync independently.
-- Diverges from the spec's single-row-per-user schema for consistency with the
-- refresh_tokens table (multi-session by design).
CREATE TABLE sync_state (
  user_id        UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  machine_id     TEXT NOT NULL,
  last_sync_at   TIMESTAMPTZ,
  client_version TEXT,
  platform       TEXT,
  PRIMARY KEY (user_id, machine_id)
);

-- Down Migration
DROP TABLE IF EXISTS sync_state;
