-- 018_layer_watch.sql — theo doi layer (P7-06, D48).
--
-- `pattern` la layerKey (chu hoa ASCII, NFC) cua ten layer, hoac tien to ket thuc
-- bang `*`, cung quy uoc voi `layer_owners.pattern` (P7-05). Mot nguoi co the theo
-- doi nhieu mau trong cung mot kho. Thong bao (`notifications`) khong doi cau
-- truc: loai moi chi them `kind` (layer_watch, layer_foreign, impact_review).

CREATE TABLE layer_subscriptions (
  user_id     bigint NOT NULL REFERENCES accounts(id) ON DELETE CASCADE,
  repo_id     bigint NOT NULL REFERENCES repos(id) ON DELETE CASCADE,
  pattern     text NOT NULL,
  created_at  timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (user_id, repo_id, pattern)
);

CREATE INDEX layer_subscriptions_repo_idx ON layer_subscriptions (repo_id);
