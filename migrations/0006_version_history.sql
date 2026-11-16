-- 版本紀錄與防覆蓋（資料保護，見 docs/data-safety.md）
--
-- project_snapshots：每次存檔後，把整份賽程 JSON 存一份，可以從「設定 → 版本紀錄」還原
--   reason = 'write'    一般存檔
--            'initial'  啟用版本紀錄後第一次存檔前，先保存原本的資料
--            'conflict' 存檔被拒絕（雲端已被其他裝置更新），把沒存進去的那份另外保留
--   data 裡附件的 dataUrl 換成 dataRef（內容的 SHA-256），內容放在 snapshot_blobs：
--   圖片沒變的版本共用同一份；圖片換了內容不同、雜湊不同，會另存一份新的
--   保留規則見 src/worker/db.ts 的 PRUNE_SQL
CREATE TABLE project_snapshots (
  id           INTEGER PRIMARY KEY AUTOINCREMENT,
  project_id   TEXT    NOT NULL,
  created_at   INTEGER NOT NULL,
  reason       TEXT    NOT NULL CHECK (reason IN ('write', 'initial', 'conflict')),
  base_version INTEGER,
  venue_count  INTEGER NOT NULL DEFAULT 0,
  day_count    INTEGER NOT NULL DEFAULT 0,
  event_count  INTEGER NOT NULL DEFAULT 0,
  data         TEXT    NOT NULL
);
CREATE INDEX idx_project_snapshots_project ON project_snapshots (project_id, id);

-- 附件內容（以內容的 SHA-256 為鍵）與引用關係；沒有任何版本引用的附件在存檔時清掉
CREATE TABLE snapshot_blobs (
  hash TEXT PRIMARY KEY,
  data TEXT NOT NULL
);
CREATE TABLE snapshot_blob_refs (
  snapshot_id INTEGER NOT NULL,
  hash        TEXT    NOT NULL,
  PRIMARY KEY (snapshot_id, hash)
) WITHOUT ROWID;
CREATE INDEX idx_snapshot_blob_refs_hash ON snapshot_blob_refs (hash);

-- write_guard：存檔時的版本檢查。
-- 同一個交易（batch）裡先插入一列「雲端版本是否等於裝置看到的版本」，
-- 不相等時插入 0 違反 CHECK，整批寫入回復，舊資料不會被蓋掉。交易最後會清空這張表。
CREATE TABLE write_guard (
  ok INTEGER NOT NULL CHECK (ok = 1)
);
