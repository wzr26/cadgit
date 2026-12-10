-- 013_pulls.sql — pull request (P7-01).
--
-- `number` tang dan theo repo va duoc cap phat bang mot dong dem (UPSERT co khoa
-- dong), khong dung MAX()+1 vi de bi dua luong.

CREATE TABLE pull_requests (
  id            bigserial PRIMARY KEY,
  repo_id       bigint NOT NULL REFERENCES repos(id) ON DELETE CASCADE,
  number        bigint NOT NULL,
  title         text NOT NULL,
  body          text,
  head_ref      text NOT NULL,
  base_ref      text NOT NULL,
  state         text NOT NULL CHECK (state IN ('open', 'closed', 'merged')),
  author_id     bigint NOT NULL,
  created_at    timestamptz NOT NULL DEFAULT now(),
  updated_at    timestamptz NOT NULL DEFAULT now(),
  merged_commit text,
  merged_by     bigint,
  merged_at     timestamptz,
  CONSTRAINT pull_requests_repo_number_key UNIQUE (repo_id, number)
);

CREATE INDEX pull_requests_repo_state_idx ON pull_requests (repo_id, state, number DESC);

-- Mot cap head/base chi co mot PR dang mo (P7-01 buoc 1).
CREATE UNIQUE INDEX pull_requests_open_pair_idx
  ON pull_requests (repo_id, head_ref, base_ref)
  WHERE state = 'open';

-- Dong dem cap so thu tu. INSERT ... ON CONFLICT DO UPDATE khoa dong nay,
-- nen hai PR mo cung luc van nhan hai so khac nhau.
CREATE TABLE pull_numbers (
  repo_id bigint PRIMARY KEY REFERENCES repos(id) ON DELETE CASCADE,
  next    bigint NOT NULL CHECK (next > 0)
);

COMMENT ON TABLE pull_requests IS
  'Pull request theo repo; state = open|closed|merged, number tang dan va duy nhat theo repo.';
