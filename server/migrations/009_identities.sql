-- 009_identities.sql — đăng nhập OAuth (D31, P3-12).

CREATE TABLE identities (
  account_id bigint NOT NULL REFERENCES accounts(id) ON DELETE CASCADE,
  provider   text NOT NULL CHECK (provider IN ('google', 'github')),
  subject    text NOT NULL,
  email      citext,
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (provider, subject)
);

CREATE INDEX identities_account_idx ON identities (account_id);

-- Tài khoản chỉ đăng nhập bằng OAuth không có mật khẩu.
ALTER TABLE users ALTER COLUMN password_hash DROP NOT NULL;
