-- Up Migration
-- Access control for collections (a.k.a. "libraries" in the UI).
-- A user can see a collection if they are:
--   - the owner (collections.owner_user_id), OR
--   - a member (this table), OR
--   - an admin (users.role = 'admin')
CREATE TABLE collection_members (
  collection_id UUID NOT NULL REFERENCES collections(id) ON DELETE CASCADE,
  user_id       UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  added_at      TIMESTAMPTZ NOT NULL DEFAULT now(),
  PRIMARY KEY (collection_id, user_id)
);

CREATE INDEX collection_members_user_idx ON collection_members (user_id);

-- Down Migration
DROP TABLE IF EXISTS collection_members;
