-- 頒獎三區（2026-11-29）：還沒頒（''）→ 待頒（ready，檢錄組點名確定後排隊）→ 頒獎中（calling）→ 已頒（done）。
-- 狀態多一種 ready、加排隊順序 queue_pos（不是待頒 = NULL）。SQLite 不能改 CHECK，所以換一張新表、資料全部搬過去（列數不變）。
CREATE TABLE award_progress_new (
  project_id  TEXT    NOT NULL,
  unit_id     TEXT    NOT NULL,
  status      TEXT    NOT NULL DEFAULT '' CHECK (status IN ('', 'ready', 'calling', 'done')),
  arrived     TEXT    NOT NULL DEFAULT '[]',
  queue_pos   INTEGER,
  updated_at  INTEGER NOT NULL,
  updated_by  TEXT,
  PRIMARY KEY (project_id, unit_id)
) WITHOUT ROWID;

INSERT INTO award_progress_new (project_id, unit_id, status, arrived, queue_pos, updated_at, updated_by)
SELECT project_id, unit_id, status, arrived, NULL, updated_at, updated_by FROM award_progress;

DROP TABLE award_progress;
ALTER TABLE award_progress_new RENAME TO award_progress;
