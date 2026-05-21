-- Up Migration
-- pg_trgm powers fuzzy matching for the missing-font resolver. The extension
-- ships with stock postgres images so this is a no-cost enable.
CREATE EXTENSION IF NOT EXISTS pg_trgm;

-- Trigram index on family_name (and postscript_name) for fast similarity().
CREATE INDEX IF NOT EXISTS fonts_family_trgm_idx
  ON fonts USING gin (family_name gin_trgm_ops);

CREATE INDEX IF NOT EXISTS fonts_postscript_trgm_idx
  ON fonts USING gin (postscript_name gin_trgm_ops);

-- Down Migration
DROP INDEX IF EXISTS fonts_postscript_trgm_idx;
DROP INDEX IF EXISTS fonts_family_trgm_idx;
-- Leave pg_trgm enabled — extensions are cheap and other features may use it.
