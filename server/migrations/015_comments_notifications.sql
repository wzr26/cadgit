-- 015_comments_notifications.sql — binh luan pull request, theo doi repo, thong bao (P7-04).

-- Binh luan cua pull request; `oid` tuy chon gan binh luan vao mot object.
CREATE TABLE pull_comments (
  id          bigserial PRIMARY KEY,
  repo_id     bigint NOT NULL REFERENCES repos(id) ON DELETE CASCADE,
  pull_id     bigint NOT NULL REFERENCES pull_requests(id) ON DELETE CASCADE,
  author_id   bigint NOT NULL,
  body        text NOT NULL CHECK (length(body) BETWEEN 1 AND 20000),
  oid         text,
  created_at  timestamptz NOT NULL DEFAULT now(),
  updated_at  timestamptz
);

CREATE INDEX pull_comments_pull_idx ON pull_comments (pull_id, id);
CREATE INDEX pull_comments_oid_idx ON pull_comments (repo_id, oid) WHERE oid IS NOT NULL;

-- Theo doi repo. Dong chi ton tai khi nguoi dung chon ro rang (subscribed = true
-- hoac false); khong co dong thi mac dinh theo doi neu co quyen Write tro len.
CREATE TABLE repo_subscriptions (
  account_id  bigint NOT NULL REFERENCES accounts(id) ON DELETE CASCADE,
  repo_id     bigint NOT NULL REFERENCES repos(id) ON DELETE CASCADE,
  subscribed  boolean NOT NULL,
  updated_at  timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (account_id, repo_id)
);

CREATE INDEX repo_subscriptions_repo_idx ON repo_subscriptions (repo_id);

-- Thong bao trong ung dung. `kind` va `data` (jsonb) de mo rong: loai moi
-- (vi du thong bao theo layer, P7-06) chi can ghi `kind` moi, khong doi cau truc.
CREATE TABLE notifications (
  id          bigserial PRIMARY KEY,
  account_id  bigint NOT NULL REFERENCES accounts(id) ON DELETE CASCADE,
  repo_id     bigint NOT NULL REFERENCES repos(id) ON DELETE CASCADE,
  kind        text NOT NULL,
  actor_id    bigint,
  data        jsonb NOT NULL DEFAULT '{}'::jsonb,
  created_at  timestamptz NOT NULL DEFAULT now(),
  read_at     timestamptz
);

CREATE INDEX notifications_account_idx ON notifications (account_id, id DESC);
CREATE INDEX notifications_unread_idx ON notifications (account_id) WHERE read_at IS NULL;

COMMENT ON TABLE notifications IS
  'Thong bao theo nguoi nhan; kind = push|pull_open|pull_merge|pull_comment|..., data la JSON mo rong theo kind.';
