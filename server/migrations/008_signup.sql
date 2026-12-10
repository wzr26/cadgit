-- 008_signup.sql — đăng ký công khai: email, xác thực, đặt lại mật khẩu (D31, P3-11).

ALTER TABLE users
  ADD COLUMN email citext UNIQUE,
  ADD COLUMN email_verified_at timestamptz,
  ADD COLUMN terms_version text,
  ADD COLUMN terms_accepted_at timestamptz;

-- Tài khoản đã có (site admin tạo, tài khoản cũ) được coi là đã xác thực.
UPDATE users SET email_verified_at = now() WHERE email_verified_at IS NULL;

CREATE TABLE email_tokens (
  id               bigserial PRIMARY KEY,
  account_id       bigint NOT NULL REFERENCES accounts(id) ON DELETE CASCADE,
  kind             text NOT NULL CHECK (kind IN ('verify', 'reset')),
  email            citext NOT NULL,
  token_hash       bytea NOT NULL UNIQUE,
  expires_at       timestamptz NOT NULL,
  used_at          timestamptz,
  created_at       timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX email_tokens_account_idx ON email_tokens (account_id);
CREATE INDEX email_tokens_expires_idx ON email_tokens (expires_at);
