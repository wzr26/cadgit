-- 012_repo_georef.sql — vị trí địa lý tùy chọn của bản vẽ (P3-14, D45).
--
-- Chỉ là siêu dữ liệu của repo: KHÔNG nằm trong blob/tree/commit và không
-- ảnh hưởng mã băm. Dạng JSON:
--   {"epsg": 32648, "originX": 580000, "originY": 2320000,
--    "rotationDeg": 0, "scale": 1}
-- NULL = bản vẽ không có vị trí thật (cách dùng cũ).
ALTER TABLE repos ADD COLUMN IF NOT EXISTS georef jsonb;

COMMENT ON COLUMN repos.georef IS
  'Vị trí địa lý tùy chọn: EPSG phẳng, gốc, xoay, tỉ lệ; NULL = không có.';
