-- 011_commits_hash_idx.sql — chỉ mục tra commit theo mã băm (P6-10a).
--
-- `ANCESTORS_CTE_*` đi ngược cha bằng `JOIN commits c ON c.hash = a.hash`.
-- Khoá chính là (repo_id, hash), nhưng khi repo_id là tham số và hash đến từ
-- worktable đệ quy, planner chọn bitmap scan trên (repo_id) và đọc lại toàn bộ
-- commit của repo mỗi vòng (2.000 commit: ~550 ms thay vì ~5 ms). Chỉ mục theo
-- hash cho phép nested-loop dùng Index Scan đúng.
CREATE INDEX IF NOT EXISTS commits_hash_idx ON commits (hash);
