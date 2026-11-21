-- 異動紀錄：「誰、什麼時候、改了什麼」（設定 → 異動紀錄；見 src/worker/changeLog.ts、docs/data-safety.md）。只新增資料表，不刪改既有資料。
-- 一次存檔（或公布成績、匯入名單…）只寫 1 列：summary_json 是精簡的差異摘要（最多 50 筆，其餘只記筆數），不是整份資料。
--   id     = 這個專案的流水號（1、2、3…），寫入時用 MAX(id) + 1；主鍵 (project_id, id) 直接用來列出「最新的幾筆」，不另外建索引
--   at     = 時間（毫秒）
--   actor  = 'admin'（管理者）、'record'（紀錄組密碼）或 'prep:<組別 id>'（賽前準備的組別密碼）
--   device = 裝置名稱（使用者在設定頁自己取的，例如「體育組長的手機」；沒取 = NULL，畫面顯示「未命名裝置」）
-- WITHOUT ROWID：資料就放在主鍵的 B-tree 裡，每次新增只寫 1 列、沒有第二份索引要更新。
-- 保留：每個專案最新約 500 筆；只有流水號是 50 的倍數時才順便刪掉更舊的（平均每次存檔多刪 1 列）。
CREATE TABLE change_log (
  project_id   TEXT    NOT NULL,
  id           INTEGER NOT NULL,
  at           INTEGER NOT NULL,
  actor        TEXT    NOT NULL,
  device       TEXT,
  summary_json TEXT    NOT NULL,
  PRIMARY KEY (project_id, id)
) WITHOUT ROWID;
