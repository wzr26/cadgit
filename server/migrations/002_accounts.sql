-- 002_accounts.sql — tài khoản, người dùng, phiên, access token.

CREATE TABLE accounts (
  id            bigserial PRIMARY KEY,
  kind          text NOT NULL CHECK (kind IN ('user', 'org')),
  login         citext NOT NULL UNIQUE,
  display_name  text,
  created_at    timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE users (
  account_id    bigint PRIMARY KEY REFERENCES accounts(id) ON DELETE CASCADE,
  password_hash text NOT NULL,
  is_site_admin boolean NOT NULL DEFAULT false,
  disabled_at   timestamptz
);

-- Chi luu BAM hash cua phien, khong luu gia tri phien.
CREATE TABLE sessions (
  id            bigserial PRIMARY KEY,
  account_id    bigint NOT NULL REFERENCES accounts(id) ON DELETE CASCADE,
  token_hash    bytea NOT NULL UNIQUE,
  created_at    timestamptz NOT NULL DEFAULT now(),
  last_used_at  timestamptz NOT NULL DEFAULT now(),
  expires_at    timestamptz NOT NULL
);

CREATE INDEX sessions_account_idx ON sessions (account_id);

-- Chi luu BAM hash cua access token, khong luu gia tri token.
CREATE TABLE access_tokens (
  id            bigserial PRIMARY KEY,
  account_id    bigint NOT NULL REFERENCES accounts(id) ON DELETE CASCADE,
  name          text NOT NULL,
  token_hash    bytea NOT NULL UNIQUE,
  prefix        text NOT NULL,
  created_at    timestamptz NOT NULL DEFAULT now(),
  last_used_at  timestamptz
);

CREATE INDEX access_tokens_account_idx ON access_tokens (account_id);
