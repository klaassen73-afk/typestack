-- Up Migration
-- Per-user starred fonts. Separate from user_font_activations because a
-- favorite is a *bookmark*, not an active CoreText registration — users want
-- to star fonts they're considering, not just ones they're using right now.
CREATE TABLE user_font_favorites (
  user_id     UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  font_id     UUID NOT NULL REFERENCES fonts(id) ON DELETE CASCADE,
  starred_at  TIMESTAMPTZ NOT NULL DEFAULT now(),
  PRIMARY KEY (user_id, font_id)
);

CREATE INDEX user_font_favorites_user_starred_idx
  ON user_font_favorites (user_id, starred_at DESC);

-- Down Migration
DROP TABLE IF EXISTS user_font_favorites;
