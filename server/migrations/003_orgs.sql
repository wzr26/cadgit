-- 003_orgs.sql — tổ chức, thành viên tổ chức, team, thành viên team.

CREATE TABLE organizations (
  account_id               bigint PRIMARY KEY REFERENCES accounts(id) ON DELETE CASCADE,
  description              text,
  default_repo_permission  text NOT NULL DEFAULT 'read'
    CHECK (default_repo_permission IN ('none', 'read', 'write', 'admin'))
);

CREATE TABLE org_members (
  org_id      bigint NOT NULL REFERENCES organizations(account_id) ON DELETE CASCADE,
  user_id     bigint NOT NULL REFERENCES users(account_id) ON DELETE CASCADE,
  role        text NOT NULL CHECK (role IN ('owner', 'member')),
  created_at  timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (org_id, user_id)
);

CREATE INDEX org_members_user_idx ON org_members (user_id);

CREATE TABLE teams (
  id           bigserial PRIMARY KEY,
  org_id       bigint NOT NULL REFERENCES organizations(account_id) ON DELETE CASCADE,
  slug         citext NOT NULL,
  name         text NOT NULL,
  description  text,
  created_at   timestamptz NOT NULL DEFAULT now(),
  UNIQUE (org_id, slug)
);

CREATE TABLE team_members (
  team_id      bigint NOT NULL REFERENCES teams(id) ON DELETE CASCADE,
  user_id      bigint NOT NULL REFERENCES users(account_id) ON DELETE CASCADE,
  created_at   timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (team_id, user_id)
);

CREATE INDEX team_members_user_idx ON team_members (user_id);
