-- 010_account_lifecycle.sql — xoá tài khoản (bia mộ) và hạn mức repo (D31, P3-13).

-- Bia mộ: giữ hàng accounts để commit cũ vẫn trỏ được tác giả.
ALTER TABLE accounts ADD COLUMN deleted_at timestamptz;

-- Hạn mức repo cá nhân (NULL = dùng mặc định NEW_ACCOUNT_REPO_LIMIT).
ALTER TABLE users ADD COLUMN repo_limit integer;
