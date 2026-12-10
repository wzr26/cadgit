-- 017_layer_owners.sql — chu so huu layer (P7-05, D48: chi canh bao, khong chan).
--
-- `pattern` la layerKey (chu hoa ASCII, NFC) cua ten layer, hoac tien to ket thuc
-- bang `*` (vi du `HIEN_TRANG_*`). Mot mau co the co nhieu chu (nguoi hoac team).
-- `owner_id` tro toi accounts (user) hoac teams (team); khong co khoa ngoai vi
-- tro toi hai bang, nen truy van luon JOIN va bo qua chu da bi xoa.

CREATE TABLE layer_owners (
  repo_id     bigint NOT NULL REFERENCES repos(id) ON DELETE CASCADE,
  pattern     text NOT NULL,
  owner_kind  text NOT NULL CHECK (owner_kind IN ('user', 'team')),
  owner_id    bigint NOT NULL,
  created_at  timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (repo_id, pattern, owner_kind, owner_id)
);

-- Co phan anh quy tac LUC NAP commit; doi quy tac sau nay khong sua co cu.
CREATE TABLE commit_layer_flags (
  repo_id        bigint NOT NULL REFERENCES repos(id) ON DELETE CASCADE,
  commit_hash    text NOT NULL,
  layer          text NOT NULL,
  owner_summary  text NOT NULL,
  PRIMARY KEY (repo_id, commit_hash, layer)
);
