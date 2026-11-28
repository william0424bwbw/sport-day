-- 預賽抽籤（組道）依年級公布：公布前只有管理者和各組看得到，導師看不到（見 src/worker/draws.ts）。
-- 只新增資料表，不刪改既有資料。已經有抽籤結果的年級先設成已公布（導師看到的和以前一樣）。
CREATE TABLE draw_publish (
  project_id    TEXT    NOT NULL,
  grade         INTEGER NOT NULL,
  published_at  INTEGER NOT NULL,
  PRIMARY KEY (project_id, grade)
) WITHOUT ROWID;

INSERT INTO draw_publish (project_id, grade, published_at)
SELECT project_id, grade, MAX(updated_at) FROM draw_codes GROUP BY project_id, grade;
