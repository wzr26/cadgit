-- 016_spatial_impact.sql — cảnh báo ảnh hưởng theo không gian (P7-07, D48).
--
-- `impact_rules`: quy tắc "layer nguồn -> layer phụ thuộc, khoảng cách d". Mẫu
-- layer có ký tự `*` (không phân biệt hoa thường); `distance` tính theo đơn vị
-- bản vẽ (`repos.units`), không phải mét trên bản đồ nền.
-- `impact_flags`: object phụ thuộc cần xem lại vì object nguồn đổi trong
-- khoảng d. `resolved_commit` NULL = đang mở.

CREATE TABLE impact_rules (
  id             bigserial PRIMARY KEY,
  repo_id        bigint NOT NULL REFERENCES repos(id) ON DELETE CASCADE,
  source_pattern text NOT NULL CHECK (char_length(source_pattern) BETWEEN 1 AND 100),
  target_pattern text NOT NULL CHECK (char_length(target_pattern) BETWEEN 1 AND 100),
  distance       double precision NOT NULL CHECK (distance >= 0 AND distance <= 1000000000),
  created_by     bigint,
  created_at     timestamptz NOT NULL DEFAULT now(),
  updated_at     timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT impact_rules_pair_key UNIQUE (repo_id, source_pattern, target_pattern)
);

CREATE TABLE impact_flags (
  id              bigserial PRIMARY KEY,
  repo_id         bigint NOT NULL REFERENCES repos(id) ON DELETE CASCADE,
  rule_id         bigint REFERENCES impact_rules(id) ON DELETE SET NULL,
  target_oid      text NOT NULL,
  target_layer    text,
  source_oid      text NOT NULL,
  source_layer    text,
  source_commit   text NOT NULL,
  distance        double precision NOT NULL,
  created_at      timestamptz NOT NULL DEFAULT now(),
  resolved_commit text,
  resolved_by     bigint,
  resolved_at     timestamptz
);

-- Mỗi cặp (đích, nguồn) chỉ có một cờ đang mở.
CREATE UNIQUE INDEX impact_flags_open_pair_idx
  ON impact_flags (repo_id, target_oid, source_oid)
  WHERE resolved_commit IS NULL;

CREATE INDEX impact_flags_target_idx ON impact_flags (repo_id, target_oid);
CREATE INDEX impact_flags_repo_created_idx ON impact_flags (repo_id, created_at DESC);

COMMENT ON TABLE impact_flags IS
  'Cờ "cần xem lại" của object phụ thuộc; resolved_commit NULL = đang mở.';
