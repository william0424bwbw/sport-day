// 清除全部成績（管理者；後台「系統」最下面的卡片）。資料表見 migrations/0011_result_clears.sql；說明見 docs/results.md。
//
// 清除：把這個專案的 result_units、result_photos 整份搬到 result_clear_units、result_clear_photos 封存，再刪掉。
//       封存和刪除在同一個 db.batch（同一個交易）裡，不會只做一半。result_log（修改紀錄）不動。
// 復原：把最近一次還沒復原的封存放回去。清除後才輸入、而且和封存裡同一個單位的成績（和那些單位的照片）
//       會被蓋掉，所以先把它們另外封存成一筆 kind = undo 的紀錄，之後再按一次「復原」就能拿回來。
// 不碰選手名單、抽籤、賽程、設定、地圖。

/** 清除時要輸入的確認文字 */
export const CLEAR_CONFIRM_TEXT = '清除全部成績';

export interface ResultClearRecord {
  id: number;
  /** clear = 清除全部成績；undo = 復原時先收起來的成績 */
  kind: 'clear' | 'undo';
  createdAt: number;
  unitCount: number;
  photoCount: number;
  /** 已經復原的時間；null = 還沒復原（可以復原） */
  restoredAt: number | null;
}

export interface ResultClearStatus {
  /** 目前有幾個比賽單位（會被清掉的） */
  units: number;
  /** 其中已公布的 */
  published: number;
  /** 其中有輸入成績（成績或 DNS／DNF／DQ）的 */
  withMarks: number;
  /** 成績單照片張數 */
  photos: number;
  /** 可以復原的那一筆（最近一次還沒復原的）；都復原過了 = 最近一筆；從來沒清除過 = null */
  lastClear: ResultClearRecord | null;
}

interface ClearRow {
  id: number;
  kind: 'clear' | 'undo';
  created_at: number;
  unit_count: number;
  photo_count: number;
  restored_at: number | null;
}

const toRecord = (r: ClearRow): ResultClearRecord => ({
  id: r.id,
  kind: r.kind,
  createdAt: r.created_at,
  unitCount: r.unit_count,
  photoCount: r.photo_count,
  restoredAt: r.restored_at,
});

// 新增 result_units 欄位時要一起加在這裡（和 result_clear_units；migration 0013 加了 lanes_published_at）
const UNIT_COLS = 'unit_id, status, rule_id, qualify_n, "rows", updated_at, updated_by, published_at, lanes_published_at';
const PHOTO_COLS = 'id, unit_id, mime, data, size, created_at';
/** 同一個交易裡剛新增的封存紀錄（AUTOINCREMENT，只會越來越大） */
const NEWEST_CLEAR = '(SELECT MAX(id) FROM result_clears WHERE project_id = ?1)';

export async function readClearStatus(db: D1Database, projectId: string): Promise<ResultClearStatus> {
  const [units, photos, last] = await db.batch([
    db
      .prepare(
        `SELECT COUNT(*) AS units,
                COALESCE(SUM(status = 'published'), 0) AS published,
                COALESCE(SUM(CASE WHEN json_valid("rows") THEN EXISTS (
                  SELECT 1 FROM json_each("rows")
                  WHERE COALESCE(json_extract(value, '$.mark'), '') <> '' OR COALESCE(json_extract(value, '$.status'), '') <> ''
                ) ELSE 0 END), 0) AS with_marks
         FROM result_units WHERE project_id = ?1`,
      )
      .bind(projectId),
    db.prepare('SELECT COUNT(*) AS photos FROM result_photos WHERE project_id = ?1').bind(projectId),
    db
      .prepare(
        `SELECT id, kind, created_at, unit_count, photo_count, restored_at FROM result_clears
         WHERE project_id = ?1 ORDER BY (restored_at IS NULL) DESC, id DESC LIMIT 1`,
      )
      .bind(projectId),
  ]);
  const u = (units.results[0] ?? {}) as { units?: number; published?: number; with_marks?: number };
  const p = (photos.results[0] ?? {}) as { photos?: number };
  const l = last.results[0] as ClearRow | undefined;
  return {
    units: u.units ?? 0,
    published: u.published ?? 0,
    withMarks: u.with_marks ?? 0,
    photos: p.photos ?? 0,
    lastClear: l ? toRecord(l) : null,
  };
}

export interface ClearResult {
  /** 封存紀錄的 id；沒有東西可以清 = null（也不會新增封存紀錄） */
  clearId: number | null;
  units: number;
  photos: number;
}

/** 封存並刪除這個專案的全部成績和成績單照片 */
export async function clearAllResults(db: D1Database, projectId: string): Promise<ClearResult> {
  const now = Date.now();
  const res = await db.batch([
    // 有東西才新增封存紀錄
    db
      .prepare(
        `INSERT INTO result_clears (project_id, kind, created_at, unit_count, photo_count)
         SELECT ?1, 'clear', ?2,
                (SELECT COUNT(*) FROM result_units WHERE project_id = ?1),
                (SELECT COUNT(*) FROM result_photos WHERE project_id = ?1)
         WHERE EXISTS (SELECT 1 FROM result_units WHERE project_id = ?1) OR EXISTS (SELECT 1 FROM result_photos WHERE project_id = ?1)`,
      )
      .bind(projectId, now),
    db
      .prepare(
        `INSERT INTO result_clear_units (clear_id, project_id, ${UNIT_COLS})
         SELECT ${NEWEST_CLEAR}, project_id, ${UNIT_COLS} FROM result_units WHERE project_id = ?1`,
      )
      .bind(projectId),
    db
      .prepare(
        `INSERT INTO result_clear_photos (clear_id, project_id, ${PHOTO_COLS})
         SELECT ${NEWEST_CLEAR}, project_id, ${PHOTO_COLS} FROM result_photos WHERE project_id = ?1`,
      )
      .bind(projectId),
    db.prepare('DELETE FROM result_photos WHERE project_id = ?1').bind(projectId),
    db.prepare('DELETE FROM result_units WHERE project_id = ?1').bind(projectId),
  ]);
  if (!(res[0].meta.changes ?? 0)) return { clearId: null, units: 0, photos: 0 };
  return { clearId: Number(res[0].meta.last_row_id), units: res[1].meta.changes ?? 0, photos: res[2].meta.changes ?? 0 };
}

export interface UndoResult {
  /** 復原的封存紀錄 */
  restoredId: number;
  units: number;
  photos: number;
  /** 清除後才輸入、被蓋掉的成績另外封存的紀錄（沒有 = null） */
  setAside: { id: number; units: number; photos: number } | null;
}

/** 復原最近一次還沒復原的清除；沒有可以復原的 = null */
export async function undoLastClear(db: D1Database, projectId: string): Promise<UndoResult | null> {
  const target = await db
    .prepare('SELECT id, unit_count, photo_count FROM result_clears WHERE project_id = ?1 AND restored_at IS NULL ORDER BY id DESC LIMIT 1')
    .bind(projectId)
    .first<{ id: number; unit_count: number; photo_count: number }>();
  if (!target) return null;
  const now = Date.now();
  // 封存裡的單位（目前也有同一個單位 = 清除後才輸入的，會被蓋掉）
  const archived = 'SELECT unit_id FROM result_clear_units WHERE clear_id = ?2';
  const liveUnits = `FROM result_units WHERE project_id = ?1 AND unit_id IN (${archived})`;
  const livePhotos = `FROM result_photos WHERE project_id = ?1 AND unit_id IN (${archived})`;
  const res = await db.batch([
    // 1. 會被蓋掉的成績先另外封存（沒有就不新增紀錄；後面的 INSERT … SELECT 也不會選到任何一列）
    db
      .prepare(
        `INSERT INTO result_clears (project_id, kind, created_at, unit_count, photo_count)
         SELECT ?1, 'undo', ?3, (SELECT COUNT(*) ${liveUnits}), (SELECT COUNT(*) ${livePhotos})
         WHERE EXISTS (SELECT 1 ${liveUnits}) OR EXISTS (SELECT 1 ${livePhotos})`,
      )
      .bind(projectId, target.id, now),
    db
      .prepare(`INSERT INTO result_clear_units (clear_id, project_id, ${UNIT_COLS}) SELECT ${NEWEST_CLEAR}, project_id, ${UNIT_COLS} ${liveUnits}`)
      .bind(projectId, target.id),
    db
      .prepare(`INSERT INTO result_clear_photos (clear_id, project_id, ${PHOTO_COLS}) SELECT ${NEWEST_CLEAR}, project_id, ${PHOTO_COLS} ${livePhotos}`)
      .bind(projectId, target.id),
    db.prepare(`DELETE ${livePhotos}`).bind(projectId, target.id),
    db.prepare(`DELETE ${liveUnits}`).bind(projectId, target.id),
    // 2. 放回封存的成績與照片（公布狀態、公布時間照舊）
    db
      .prepare(`INSERT INTO result_units (project_id, ${UNIT_COLS}) SELECT ?1, ${UNIT_COLS} FROM result_clear_units WHERE clear_id = ?2`)
      .bind(projectId, target.id),
    db
      .prepare(`INSERT OR REPLACE INTO result_photos (project_id, ${PHOTO_COLS}) SELECT ?1, ${PHOTO_COLS} FROM result_clear_photos WHERE clear_id = ?2`)
      .bind(projectId, target.id),
    // 3. 標記已復原（封存的內容留著當紀錄）
    db.prepare('UPDATE result_clears SET restored_at = ?3 WHERE project_id = ?1 AND id = ?2').bind(projectId, target.id, now),
  ]);
  const setAside = (res[0].meta.changes ?? 0) > 0
    ? { id: Number(res[0].meta.last_row_id), units: res[1].meta.changes ?? 0, photos: res[2].meta.changes ?? 0 }
    : null;
  // 筆數用封存紀錄的：放回 result_units／result_photos 時 trigger（migration 0021 成績版本號）也會寫，meta.changes 會多算
  return { restoredId: target.id, units: target.unit_count, photos: target.photo_count, setAside };
}
