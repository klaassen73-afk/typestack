-- Up Migration
CREATE TABLE activation_events (
  id            UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id       UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  font_id       UUID NOT NULL REFERENCES fonts(id) ON DELETE CASCADE,
  action        activation_action NOT NULL,
  app_name      TEXT,
  triggered_by  activation_trigger NOT NULL DEFAULT 'manual',
  created_at    TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX activation_events_user_id_idx       ON activation_events (user_id);
CREATE INDEX activation_events_user_created_idx  ON activation_events (user_id, created_at DESC);
CREATE INDEX activation_events_font_id_idx       ON activation_events (font_id);

-- Down Migration
DROP TABLE IF EXISTS activation_events;
