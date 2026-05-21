-- Up Migration
CREATE TABLE collections (
  id             UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  name           TEXT NOT NULL,
  description    TEXT,
  owner_user_id  UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  output_profile output_profile,
  created_at     TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at     TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX collections_owner_user_id_idx ON collections (owner_user_id);
CREATE INDEX collections_output_profile_idx ON collections (output_profile) WHERE output_profile IS NOT NULL;

CREATE TRIGGER collections_set_updated_at
BEFORE UPDATE ON collections
FOR EACH ROW EXECUTE FUNCTION set_updated_at();

CREATE TABLE collection_fonts (
  collection_id UUID NOT NULL REFERENCES collections(id) ON DELETE CASCADE,
  font_id       UUID NOT NULL REFERENCES fonts(id) ON DELETE CASCADE,
  sort_order    INTEGER NOT NULL DEFAULT 0,
  added_at      TIMESTAMPTZ NOT NULL DEFAULT now(),
  PRIMARY KEY (collection_id, font_id)
);

CREATE INDEX collection_fonts_font_id_idx ON collection_fonts (font_id);
CREATE INDEX collection_fonts_sort_idx    ON collection_fonts (collection_id, sort_order);

-- Down Migration
DROP TABLE IF EXISTS collection_fonts;
DROP TRIGGER IF EXISTS collections_set_updated_at ON collections;
DROP TABLE IF EXISTS collections;
