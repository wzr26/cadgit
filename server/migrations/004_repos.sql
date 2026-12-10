-- 004_repos.sql — repo, cộng tác viên, quyền của team trên repo.

CREATE TABLE repos (
  id              bigserial PRIMARY KEY,
  owner_id        bigint NOT NULL REFERENCES accounts(id) ON DELETE CASCADE,
  owner_kind      text NOT NULL CHECK (owner_kind IN ('user', 'org')),
  name            citext NOT NULL,
  description     text,
  visibility      text NOT NULL DEFAULT 'private' CHECK (visibility IN ('private', 'public')),
  default_branch  text NOT NULL DEFAULT 'main',
  units           text NOT NULL CHECK (units IN ('mm', 'cm', 'm', 'km', 'in', 'ft')),
  org_id          bigint REFERENCES organizations(account_id) ON DELETE CASCADE,
  created_at      timestamptz NOT NULL DEFAULT now()
);

-- Ten repo khong phan biet hoa thuong, nhung van giu cach viet goc.
-- `lower(name)` la bieu thuc nen phai dung unique index, khong phai UNIQUE constraint.
CREATE UNIQUE INDEX repos_owner_name_key ON repos (owner_id, lower(name));

CREATE INDEX repos_org_idx ON repos (org_id);

CREATE TABLE repo_collaborators (
  repo_id               bigint NOT NULL REFERENCES repos(id) ON DELETE CASCADE,
  user_id               bigint NOT NULL REFERENCES users(account_id) ON DELETE CASCADE,
  permission            text NOT NULL CHECK (permission IN ('read', 'triage', 'write', 'maintain', 'admin')),
  outside_collaborator  boolean NOT NULL DEFAULT false,
  created_at            timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (repo_id, user_id)
);

CREATE INDEX repo_collaborators_user_idx ON repo_collaborators (user_id);

CREATE TABLE team_repo_permissions (
  team_id      bigint NOT NULL REFERENCES teams(id) ON DELETE CASCADE,
  repo_id      bigint NOT NULL REFERENCES repos(id) ON DELETE CASCADE,
  permission   text NOT NULL CHECK (permission IN ('read', 'triage', 'write', 'maintain', 'admin')),
  created_at   timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (team_id, repo_id)
);

CREATE INDEX team_repo_permissions_repo_idx ON team_repo_permissions (repo_id);
