-- Up Migration
-- SHA-256 of the source binary for local fonts. Used by services/fontIngestion.ts
-- to skip re-importing duplicates. Nullable so adobe/google rows can stay null.
ALTER TABLE fonts ADD COLUMN sha256 TEXT;
CREATE UNIQUE INDEX fonts_sha256_idx ON fonts (sha256) WHERE sha256 IS NOT NULL;

-- Down Migration
DROP INDEX IF EXISTS fonts_sha256_idx;
ALTER TABLE fonts DROP COLUMN IF EXISTS sha256;
