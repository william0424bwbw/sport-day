-- 選手名單（見 src/shared/roster.ts）：從 Google 表單回覆匯入，一位選手在一個項目的一個名額一列。
-- 和賽程分開存：學生姓名不會跟著賽程進「版本紀錄」，伺服器也能依設定遮名後再給一般使用者。
--   id = 班級-項目-性別-名額（例如 601-60M-男-1），同一個位置重新匯入會取代
--   slot：個人項目 1、2（對到抽籤表的 (1、2組)、(3、4組)）；接力 1～4 選手、5～6 候補
CREATE TABLE roster_entries (
  project_id  TEXT    NOT NULL,
  id          TEXT    NOT NULL,
  class_code  TEXT    NOT NULL,
  grade       INTEGER NOT NULL,
  item        TEXT    NOT NULL,
  gender      TEXT    NOT NULL CHECK (gender IN ('男', '女')),
  slot        INTEGER NOT NULL,
  reserve     INTEGER NOT NULL DEFAULT 0,
  seat        TEXT,
  name        TEXT    NOT NULL,
  imported_at INTEGER NOT NULL,
  PRIMARY KEY (project_id, id)
);
CREATE INDEX idx_roster_entries_class ON roster_entries (project_id, class_code);

-- 每次匯入的紀錄：被取代的舊名單整份留著，匯錯了可以復原（不讓資料無聲消失）
CREATE TABLE roster_imports (
  id          INTEGER PRIMARY KEY AUTOINCREMENT,
  project_id  TEXT    NOT NULL,
  created_at  INTEGER NOT NULL,
  classes     TEXT    NOT NULL,          -- 這次取代的班級（JSON 陣列）
  entry_count INTEGER NOT NULL,          -- 這次匯入的筆數
  previous    TEXT    NOT NULL           -- 被取代的舊名單（JSON 陣列）
);
CREATE INDEX idx_roster_imports_project ON roster_imports (project_id, id);
