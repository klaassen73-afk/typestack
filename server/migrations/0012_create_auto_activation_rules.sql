-- Up Migration
-- Per-user rules: "when macOS bundleId X is frontmost, activate collection Y".
-- The auto-activation flow (POST /api/activation/auto) reads enabled rules for
-- (user_id, bundle_id), unions the fonts across matched collections, deactivates
-- any prior auto/temporary activations, and inserts the new set as
-- (triggered_by='auto', mode='temporary'). Multiple rules per bundleId are
-- allowed and applied in priority order (lower priority = applied first).
CREATE TABLE auto_activation_rules (
  id            UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id       UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  bundle_id     TEXT NOT NULL,
  collection_id UUID NOT NULL REFERENCES collections(id) ON DELETE CASCADE,
  app_name      TEXT,
  priority      INTEGER NOT NULL DEFAULT 0,
  enabled       BOOLEAN NOT NULL DEFAULT true,
  created_at    TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at    TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (user_id, bundle_id, collection_id)
);

CREATE INDEX auto_activation_rules_lookup_idx
  ON auto_activation_rules (user_id, bundle_id)
  WHERE enabled = true;

CREATE INDEX auto_activation_rules_collection_idx
  ON auto_activation_rules (collection_id);

CREATE TRIGGER auto_activation_rules_set_updated_at
BEFORE UPDATE ON auto_activation_rules
FOR EACH ROW EXECUTE FUNCTION set_updated_at();

-- Down Migration
DROP TRIGGER IF EXISTS auto_activation_rules_set_updated_at ON auto_activation_rules;
DROP TABLE IF EXISTS auto_activation_rules;
