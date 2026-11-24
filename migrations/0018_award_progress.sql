-- P11 頒獎・司令台：每個決賽單位的頒獎進度（見 src/shared/awardProgress.ts、src/worker/awardProgress.ts）。只新增資料表，不刪改既有資料。
-- 一個單位一列；每個動作只寫 1～2 列（開始頒下一項時，原本頒獎中的那一列改成已頒）。WITHOUT ROWID，沒有另外的索引。
--   status：''（待頒）、calling（頒獎中，全場最多一項）、done（已頒）
--   arrived：已經到了（點名）的選手（成績列的 key）的 JSON 陣列
--   updated_by：'admin' 或組別 id
CREATE TABLE award_progress (
  project_id  TEXT    NOT NULL,
  unit_id     TEXT    NOT NULL,
  status      TEXT    NOT NULL DEFAULT '' CHECK (status IN ('', 'calling', 'done')),
  arrived     TEXT    NOT NULL DEFAULT '[]',
  updated_at  INTEGER NOT NULL,
  updated_by  TEXT,
  PRIMARY KEY (project_id, unit_id)
) WITHOUT ROWID;
