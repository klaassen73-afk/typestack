-- Up Migration
-- Current per-user activation state. activation_events remains the audit log;
-- this table is the canonical "what is active right now for user X" lookup
-- used by /api/activation/state and the desktop client poll.
CREATE TABLE user_font_activations (
  user_id      UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  font_id      UUID NOT NULL REFERENCES fonts(id) ON DELETE CASCADE,
  activated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  triggered_by activation_trigger NOT NULL DEFAULT 'manual',
  PRIMARY KEY (user_id, font_id)
);

CREATE INDEX user_font_activations_font_idx ON user_font_activations (font_id);

-- Down Migration
DROP TABLE IF EXISTS user_font_activations;
