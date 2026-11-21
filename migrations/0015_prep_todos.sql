-- 後台「賽前準備」的各組待辦（見 src/shared/prepTodos.ts、src/worker/prep.ts）。只新增資料表，不刪改既有資料。
-- 一項待辦一列：好幾組同時打勾時，各自只改自己那一列，不會互相蓋掉；每個動作只寫 1 列（WITHOUT ROWID，沒有另外的索引）。
--   group_id = 哪一組負責（NULL = 管理組）；組別名稱存在專案設定 settings.prepGroups
--   added_by、done_by = 'admin'（管理者）或組別 id（用該組密碼登入的人；紀錄組密碼 = record）
-- 各組的密碼存在 project_secrets（name = prep_group:<組別 id>），不放在所有人都讀得到的設定裡。
CREATE TABLE prep_todos (
  project_id  TEXT    NOT NULL,
  id          TEXT    NOT NULL,
  text        TEXT    NOT NULL,
  group_id    TEXT,
  done        INTEGER NOT NULL DEFAULT 0,
  done_at     INTEGER,
  done_by     TEXT,
  added_by    TEXT    NOT NULL,
  created_at  INTEGER NOT NULL,
  PRIMARY KEY (project_id, id)
) WITHOUT ROWID;
