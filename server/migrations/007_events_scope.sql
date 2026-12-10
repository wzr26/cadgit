-- 007_events_scope.sql — sự kiện cấp tổ chức (repo_id có thể NULL).
ALTER TABLE events ALTER COLUMN repo_id DROP NOT NULL;
ALTER TABLE events ADD COLUMN org_id bigint REFERENCES organizations(account_id) ON DELETE CASCADE;
CREATE INDEX events_org_idx ON events (org_id, at DESC);
