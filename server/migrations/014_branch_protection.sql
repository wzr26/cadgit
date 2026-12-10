-- 014_branch_protection.sql — quy tắc bảo vệ nhánh (P7-03).
--
-- `pattern` là tên nhánh đầy đủ (ví dụ `main`) hoặc mẫu kết thúc bằng đúng một
-- dấu `*` (ví dụ `release/*`, `*`). Khớp và chọn quy tắc cụ thể nhất nằm ở
-- server/src/protection/rules.ts.

CREATE TABLE branch_protections (
  repo_id              bigint NOT NULL REFERENCES repos(id) ON DELETE CASCADE,
  pattern              text NOT NULL CHECK (char_length(pattern) BETWEEN 1 AND 100),
  require_pull_request boolean NOT NULL DEFAULT false,
  required_approvals   integer NOT NULL DEFAULT 0 CHECK (required_approvals >= 0),
  created_at           timestamptz NOT NULL DEFAULT now(),
  updated_at           timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (repo_id, pattern),
  -- Dấu `*` chỉ được đứng cuối và chỉ một lần.
  CHECK (
    strpos(pattern, '*') = 0
    OR (
      strpos(pattern, '*') = char_length(pattern)
      AND char_length(pattern) - char_length(replace(pattern, '*', '')) = 1
    )
  )
);

COMMENT ON TABLE branch_protections IS
  'Quy tắc bảo vệ nhánh theo repo (P7-03). require_pull_request: chỉ merge PR mới cập nhật được nhánh; required_approvals: số lượt duyệt (chưa có tính năng duyệt, > 0 thì không merge được).';
