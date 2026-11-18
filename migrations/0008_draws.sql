-- 抽籤分組（見 src/shared/draw.ts）：現場依班級抽組別道次，照紙本輸入。
-- 和選手名單分開存：重新匯入名單不會洗掉抽籤結果。
--   id = 班級-項目-性別-名額（例 601-60M-男-1；接力名額固定 1；大隊接力性別寫「全」）
--   code = 「組-道」（例 1-5）或只有道次（例 5）
CREATE TABLE draw_codes (
  project_id  TEXT    NOT NULL,
  id          TEXT    NOT NULL,
  grade       INTEGER NOT NULL,
  code        TEXT    NOT NULL,
  updated_at  INTEGER NOT NULL,
  PRIMARY KEY (project_id, id)
);

-- 每次儲存一個年級時，把被取代的舊結果留著，存錯了可以復原
CREATE TABLE draw_saves (
  id          INTEGER PRIMARY KEY AUTOINCREMENT,
  project_id  TEXT    NOT NULL,
  grade       INTEGER NOT NULL,
  created_at  INTEGER NOT NULL,
  previous    TEXT    NOT NULL            -- 被取代的舊結果（JSON：{ id: code }）
);
CREATE INDEX idx_draw_saves_project ON draw_saves (project_id, id);
