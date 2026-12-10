-- 005_objects.sql — kho object, commit, thay doi, hinh hien thi.

--_than_ la TEXT (chuoi chuan hoa), KHONG phai jsonb: jsonb sap xep lai khoa va
-- lam mat than chuan hoa.
CREATE TABLE objects (
  repo_id    bigint NOT NULL REFERENCES repos(id) ON DELETE CASCADE,
  hash       text NOT NULL,
  kind       text NOT NULL CHECK (kind IN ('blob', 'tree', 'commit')),
  body       text NOT NULL,
  size       integer NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (repo_id, hash)
);

CREATE TABLE commits (
  repo_id      bigint NOT NULL REFERENCES repos(id) ON DELETE CASCADE,
  hash         text NOT NULL,
  tree         text NOT NULL,
  parents      text[] NOT NULL DEFAULT '{}',
  author_id    bigint NOT NULL,
  author_name  text NOT NULL,
  message      text NOT NULL,
  authored_at  timestamptz NOT NULL,
  pushed_by    bigint,
  pushed_at    timestamptz NOT NULL DEFAULT now(),
  generation   integer NOT NULL,
  PRIMARY KEY (repo_id, hash)
);

CREATE INDEX commits_repo_generation_idx ON commits (repo_id, generation);

CREATE TABLE commit_changes (
  repo_id    bigint NOT NULL,
  commit_hash text NOT NULL,
  oid        text NOT NULL,
  change     text NOT NULL CHECK (change IN ('add', 'modify', 'delete', 'move')),
  old_layer  text,
  new_layer  text,
  old_blob   text,
  new_blob   text,
  type       text,
  PRIMARY KEY (repo_id, commit_hash, oid)
);

CREATE INDEX commit_changes_oid_idx ON commit_changes (repo_id, oid);

CREATE TABLE commit_layer_changes (
  repo_id     bigint NOT NULL,
  commit_hash text NOT NULL,
  layer       text NOT NULL,
  change      text NOT NULL CHECK (change IN ('add', 'modify')),
  old_props   jsonb,
  new_props   jsonb,
  PRIMARY KEY (repo_id, commit_hash, layer)
);

-- Hinh hien thi suy ra tu blob (xem core-ts `blobToFeature`).
CREATE TABLE blob_geom (
  repo_id bigint NOT NULL REFERENCES repos(id) ON DELETE CASCADE,
  hash    text NOT NULL,
  geom    geometry(Geometry, 0),
  bbox    geometry(Polygon, 0),
  PRIMARY KEY (repo_id, hash)
);

CREATE INDEX blob_geom_gist_idx ON blob_geom USING GIST (geom);
CREATE INDEX blob_geom_bbox_gist_idx ON blob_geom USING GIST (bbox);
