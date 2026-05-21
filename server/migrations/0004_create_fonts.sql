-- Up Migration
CREATE TABLE fonts (
  id              UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  family_name     TEXT NOT NULL,
  subfamily       TEXT,
  postscript_name TEXT,
  source          font_source NOT NULL,
  source_id       TEXT,
  file_path       TEXT,
  category        font_category,
  tags            TEXT[] NOT NULL DEFAULT '{}',
  variable_axes   JSONB,
  is_active       BOOLEAN NOT NULL DEFAULT false,
  metadata        JSONB,
  created_at      TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at      TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX fonts_source_idx          ON fonts (source);
CREATE INDEX fonts_category_idx        ON fonts (category);
CREATE INDEX fonts_family_name_idx     ON fonts (family_name);
CREATE INDEX fonts_postscript_name_idx ON fonts (postscript_name) WHERE postscript_name IS NOT NULL;
CREATE INDEX fonts_tags_idx            ON fonts USING gin (tags);
-- Dedup key: (source, source_id) must be unique for cloud-origin fonts.
CREATE UNIQUE INDEX fonts_source_source_id_idx
  ON fonts (source, source_id)
  WHERE source_id IS NOT NULL;

CREATE TRIGGER fonts_set_updated_at
BEFORE UPDATE ON fonts
FOR EACH ROW EXECUTE FUNCTION set_updated_at();

-- Down Migration
DROP TRIGGER IF EXISTS fonts_set_updated_at ON fonts;
DROP TABLE IF EXISTS fonts;
