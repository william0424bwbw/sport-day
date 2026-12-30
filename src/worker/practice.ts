// 練習場：把正式專案複製到 <正式代碼>-practice（取代練習場原本的所有資料）
// 只會「讀」正式專案；所有寫入、刪除都限定在練習場的 project_id。沒有反方向（練習場 → 正式）的功能。
//
// 複製：賽程（場地、日期、賽程、司令台、設定）、選手名單、抽籤結果（含公布狀態）、校園地圖、場地／賽程地圖、記錄組密碼
// 不複製：成績、成績照片、成績修改紀錄、清除成績的封存、名單匯入紀錄、抽籤儲存紀錄、版本紀錄、異動紀錄、賽前準備的待辦（組別密碼跟著 project_secrets 複製）、頒獎進度、
// 獎狀名單連結（練習場要用的話另外產生；代碼的雜湊含專案代碼，複製過去也不能用）
// 異動紀錄（change_log）重設時也不清：練習場自己的紀錄留著（清掉要多寫最多 500 列），重設後的存檔照常往後記。
// 圖片在資料庫內用 INSERT … SELECT 複製（不經過 Worker 記憶體）。
import { AWARD_LINK_SECRET } from './awardLink.ts';
import { projectWriteStatements, pruneStatements, readProject, readVersion, snapshotStatements } from './db.ts';

/** 練習場要整個清掉的資料表（賽程本身的表由 projectWriteStatements 清掉再寫入） */
const CLEAR_TABLES = [
  'roster_entries',
  'roster_imports',
  'draw_codes',
  'draw_saves',
  'draw_publish',
  'result_units',
  'result_log',
  'result_photos',
  'result_clears',
  'result_clear_units',
  'result_clear_photos',
  'project_secrets',
  'venue_images',
  'event_images',
  'base_maps',
  'prep_todos',
  // 頒獎進度（現在頒到哪、點名）：重設時清掉，不複製正式版的
  'award_progress',
] as const;

/**
 * 從正式專案複製過去的資料表與欄位（project_id 以外）。
 * 新增欄位時要一起加在這裡，否則練習場會少那個欄位。
 */
const COPY_TABLES = {
  rosterEntries: ['roster_entries', 'id, class_code, grade, item, gender, slot, reserve, seat, name, imported_at'],
  drawCodes: ['draw_codes', 'id, grade, code, updated_at'],
  drawPublish: ['draw_publish', 'grade, published_at'],
  baseMaps: ['base_maps', 'id, name, mime, data, size, updated_at'],
  venueImages: ['venue_images', 'venue_id, kind, mime, data, size, updated_at'],
  eventImages: ['event_images', 'event_id, kind, mime, data, size, updated_at'],
  secrets: ['project_secrets', 'name, value, updated_at'],
} as const;

export type PracticeCounts = { venues: number; dates: number; events: number } & Record<keyof typeof COPY_TABLES, number>;

export interface PracticeResult {
  practiceId: string;
  updatedAt: number;
  copiedAt: number;
  counts: PracticeCounts;
}

/** 建立或重設練習場；正式專案不存在時回傳 null */
export async function copyToPractice(db: D1Database, officialId: string, practiceId: string): Promise<PracticeResult | null> {
  const official = await readProject(db, officialId);
  if (!official) return null;

  const copiedAt = Date.now();
  const updatedAt = Math.max(copiedAt, ((await readVersion(db, practiceId)) ?? 0) + 1);
  const { venues, dates, events, settings } = official;
  const payload = JSON.stringify({ venues, dates, events, settings: { ...(settings ?? {}), practiceCopiedAt: copiedAt } });

  const clear = CLEAR_TABLES.map((t) => db.prepare(`DELETE FROM ${t} WHERE project_id = ?1`).bind(practiceId));
  const copyKeys = Object.keys(COPY_TABLES) as (keyof typeof COPY_TABLES)[];
  const copy = copyKeys.map((k) => {
    const [table, cols] = COPY_TABLES[k];
    const skip = k === 'secrets' ? ` AND name <> '${AWARD_LINK_SECRET}'` : '';
    return db.prepare(`INSERT INTO ${table} (project_id, ${cols}) SELECT ?1, ${cols} FROM ${table} WHERE project_id = ?2${skip}`)
      .bind(practiceId, officialId);
  });
  // 練習場的版本紀錄也記一筆（之後在練習場改錯可以還原到剛複製好的狀態）
  const snapshot = await snapshotStatements(db, practiceId, payload, updatedAt, 'write', null);

  // batch = 單一交易：任何一條失敗就整批回復，練習場不會只複製一半
  const write = projectWriteStatements(db, practiceId, payload, updatedAt);
  // 筆數另外數：D1 的 meta.changes 會把 trigger（版本號）的寫入也算進去
  const count = copyKeys.map((k) => db.prepare(`SELECT COUNT(*) AS n FROM ${COPY_TABLES[k][0]} WHERE project_id = ?1`).bind(practiceId));
  const results = await db.batch([
    ...clear,
    ...write,
    ...copy,
    ...count,
    ...snapshot,
    ...(snapshot.length ? pruneStatements(db, practiceId, updatedAt) : []),
  ]);
  const countStart = clear.length + write.length + copy.length;
  const counts = {
    venues: official.venues.length,
    dates: official.dates.length,
    events: official.events.length,
  } as PracticeCounts;
  copyKeys.forEach((k, i) => {
    counts[k] = (results[countStart + i]?.results?.[0] as { n: number } | undefined)?.n ?? 0;
  });
  return { practiceId, updatedAt, copiedAt, counts };
}

/** 練習場是否已建立、上次建立／重設的時間（settings.practiceCopiedAt） */
export async function readPracticeInfo(db: D1Database, practiceId: string): Promise<{ exists: boolean; copiedAt: number | null }> {
  const row = await db.prepare(`SELECT json_extract(settings_extra, '$.practiceCopiedAt') AS copied_at FROM projects WHERE id = ?1`)
    .bind(practiceId).first<{ copied_at: number | null }>();
  return { exists: Boolean(row), copiedAt: typeof row?.copied_at === 'number' ? row.copied_at : null };
}
