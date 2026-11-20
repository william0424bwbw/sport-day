-- 清除全部成績（管理者在後台「設定」使用；見 src/worker/resultClear.ts、docs/results.md）
-- 清除前把成績和成績單照片整份搬到這裡封存，可以「復原上一次清除」。只新增資料表，不刪改既有資料。

-- 一次清除（或一次復原時先收起來的成績）一列
--   kind = clear（管理者按「清除全部成績」）／undo（復原時，清除後才輸入、會被蓋掉的成績先收在這裡）
--   restored_at = 已經復原回去的時間；NULL = 還沒復原
CREATE TABLE result_clears (
  id           INTEGER PRIMARY KEY AUTOINCREMENT,
  project_id   TEXT    NOT NULL,
  kind         TEXT    NOT NULL DEFAULT 'clear' CHECK (kind IN ('clear', 'undo')),
  created_at   INTEGER NOT NULL,
  unit_count   INTEGER NOT NULL,
  photo_count  INTEGER NOT NULL,
  restored_at  INTEGER
);
CREATE INDEX idx_result_clears_project ON result_clears (project_id, id);

-- 封存的比賽單位（欄位同 result_units）
CREATE TABLE result_clear_units (
  clear_id     INTEGER NOT NULL,
  project_id   TEXT    NOT NULL,
  unit_id      TEXT    NOT NULL,
  status       TEXT    NOT NULL,
  rule_id      TEXT,
  qualify_n    INTEGER,
  "rows"       TEXT    NOT NULL,
  updated_at   INTEGER NOT NULL,
  updated_by   TEXT    NOT NULL,
  published_at INTEGER,
  PRIMARY KEY (clear_id, unit_id)
);

-- 封存的成績單照片（欄位同 result_photos）
CREATE TABLE result_clear_photos (
  clear_id    INTEGER NOT NULL,
  project_id  TEXT    NOT NULL,
  id          TEXT    NOT NULL,
  unit_id     TEXT    NOT NULL,
  mime        TEXT    NOT NULL,
  data        BLOB    NOT NULL,
  size        INTEGER NOT NULL,
  created_at  INTEGER NOT NULL,
  PRIMARY KEY (clear_id, id)
);
