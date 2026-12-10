-- 006_refs.sql — ref, nhật ký ref, sự kiện.

CREATE TABLE refs (
  repo_id     bigint NOT NULL REFERENCES repos(id) ON DELETE CASCADE,
  name        text NOT NULL,
  commit_hash text NOT NULL,
  updated_at  timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (repo_id, name)
);

-- Moi lan ref doi deu ghi MOT dong o day.
CREATE TABLE ref_log (
  id             bigserial PRIMARY KEY,
  repo_id        bigint NOT NULL REFERENCES repos(id) ON DELETE CASCADE,
  name           text NOT NULL,
  old            text,
  new            text,
  user_id        bigint,
  at             timestamptz NOT NULL DEFAULT now(),
  as_site_admin  boolean NOT NULL DEFAULT false
);

CREATE INDEX ref_log_repo_idx ON ref_log (repo_id, name, at DESC);

-- Bang su kien (ghi day du va API doc o P3-10).
CREATE TABLE events (
  id        bigserial PRIMARY KEY,
  repo_id   bigint NOT NULL REFERENCES repos(id) ON DELETE CASCADE,
  type      text NOT NULL,
  actor_id  bigint,
  at        timestamptz NOT NULL DEFAULT now(),
  ref       text,
  data      jsonb
);

CREATE INDEX events_repo_idx ON events (repo_id, at DESC);
