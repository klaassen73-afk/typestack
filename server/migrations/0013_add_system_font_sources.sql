-- Up Migration
-- Two new font_source values for the macOS system surface:
--   'system'         — read-only fonts at /System/Library/Fonts/ and
--                       /Library/Fonts/. Locked to the OS, always available,
--                       can't be deactivated by TypeStack.
--   'user-installed' — fonts at ~/Library/Fonts/ (typically Font Book installs).
--                       The OS auto-activates these, bypassing TypeStack's
--                       CoreText flow.
--
-- PG 16 allows ADD VALUE inside a transaction provided the value isn't read in
-- the same transaction, which it isn't here.
ALTER TYPE font_source ADD VALUE IF NOT EXISTS 'system';
ALTER TYPE font_source ADD VALUE IF NOT EXISTS 'user-installed';

-- Down Migration
-- PostgreSQL has no DROP VALUE; reversing this requires recreating the enum
-- with all dependent columns. For a self-hosted internal app the down is a
-- no-op — leaving orphan enum values is harmless.
SELECT 1;
