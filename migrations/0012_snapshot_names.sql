-- 命名版本：版本紀錄可以取名（例如「11/20 賽程定稿」），有名字的版本永久保留、不被自動清掉
-- name = NULL 是一般的自動存檔；named_at = 取名的時間
ALTER TABLE project_snapshots ADD COLUMN name TEXT;
ALTER TABLE project_snapshots ADD COLUMN named_at INTEGER;
