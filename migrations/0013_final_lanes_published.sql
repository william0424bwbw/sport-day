-- 決賽抽籤與公布道次（見 docs/results.md「決賽抽籤與公布道次」、src/worker/results.ts 的 publishFinalLanes）
-- lanes_published_at = 管理者按「公布決賽道次」的時間；NULL = 還沒公布（導師只看到晉級名單，看不到組道）。
-- 只新增欄位，不刪改既有資料；既有的決賽都是 NULL（升級後要重新按「公布決賽道次」導師才看得到組道）。
ALTER TABLE result_units ADD COLUMN lanes_published_at INTEGER;
-- 清除全部成績的封存也要有同一個欄位（封存、復原時整列搬移）
ALTER TABLE result_clear_units ADD COLUMN lanes_published_at INTEGER;
