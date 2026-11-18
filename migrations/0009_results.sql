-- 成績登錄（設計見 docs/results.md；共用型別見 src/shared/resultTypes.ts）
-- 正式依據是手寫＋蓋章的紙本；系統存紀錄組照紙本輸入的成績、拍的照片，由管理者公布。

-- 比賽單位：一個年級＋項目＋性別＋輪次一列
--   unit_id = 年級-項目-性別-輪次（例 6-60M-男-heat、3-大隊接力-全-final）
--   rows = 每位選手／每一班的成績（JSON 陣列，見 ResultRow）
CREATE TABLE result_units (
  project_id   TEXT    NOT NULL,
  unit_id      TEXT    NOT NULL,
  status       TEXT    NOT NULL DEFAULT 'draft' CHECK (status IN ('draft', 'published')),
  rule_id      TEXT,                     -- 計分規則；NULL = 依項目預設
  qualify_n    INTEGER,                  -- 預賽晉級人數；NULL = 預設
  "rows"       TEXT    NOT NULL DEFAULT '[]',
  updated_at   INTEGER NOT NULL,
  updated_by   TEXT    NOT NULL CHECK (updated_by IN ('record', 'admin')),
  published_at INTEGER,
  PRIMARY KEY (project_id, unit_id)
);

-- 每次寫入（含公布、取消公布）前的舊內容整份留著，不讓資料無聲消失
CREATE TABLE result_log (
  id          INTEGER PRIMARY KEY AUTOINCREMENT,
  project_id  TEXT    NOT NULL,
  unit_id     TEXT    NOT NULL,
  at          INTEGER NOT NULL,
  "by"        TEXT    NOT NULL,          -- record／admin
  previous    TEXT    NOT NULL           -- 被取代的舊內容（JSON，同 ResultUnit 但沒有 photos）
);
CREATE INDEX idx_result_log_unit ON result_log (project_id, unit_id);

-- 蓋章紙本的照片（前端先縮小再上傳，≤ 1.5 MB）
CREATE TABLE result_photos (
  project_id  TEXT    NOT NULL,
  id          TEXT    NOT NULL,
  unit_id     TEXT    NOT NULL,
  mime        TEXT    NOT NULL,
  data        BLOB    NOT NULL,
  size        INTEGER NOT NULL,
  created_at  INTEGER NOT NULL,
  PRIMARY KEY (project_id, id)
);
CREATE INDEX idx_result_photos_unit ON result_photos (project_id, unit_id);

-- 專案的機密設定（例 record_password = 紀錄組密碼的 SHA-256 雜湊）
-- 不放在 settings：settings 所有人都讀得到
CREATE TABLE project_secrets (
  project_id  TEXT    NOT NULL,
  name        TEXT    NOT NULL,
  value       TEXT    NOT NULL,
  updated_at  INTEGER NOT NULL,
  PRIMARY KEY (project_id, name)
);
