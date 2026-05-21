-- Up Migration
-- Adds activation persistence mode (Monotype Connect's Temporary vs Permanent
-- distinction). Temporary activations are dropped by the desktop client at
-- launch via POST /api/activation/clear-temporary; permanent activations
-- survive across sessions.
CREATE TYPE activation_mode AS ENUM ('temporary', 'permanent');

ALTER TABLE user_font_activations
  ADD COLUMN mode activation_mode NOT NULL DEFAULT 'permanent';

CREATE INDEX user_font_activations_mode_idx
  ON user_font_activations (user_id, mode);

-- Down Migration
DROP INDEX IF EXISTS user_font_activations_mode_idx;
ALTER TABLE user_font_activations DROP COLUMN IF EXISTS mode;
DROP TYPE IF EXISTS activation_mode;
