// 異動紀錄（change_log，migrations/0016_change_log.sql）：算差異摘要、寫入、讀取。
// 每次存檔、公布成績、匯入名單…只寫 1 列（WITHOUT ROWID、沒有另外的索引）；
// 流水號是 CHANGE_LOG_PRUNE_EVERY 的倍數時，同一個交易裡順便刪掉比最新 CHANGE_LOG_KEEP 筆更舊的（平均每次多刪 1 列）。
// 型別與給人看的文字在 src/shared/changeLog.ts。
import {
  ADMIN_CHANGE_ACTOR,
  CHANGE_LOG_KEEP,
  CHANGE_LOG_PAGE,
  CHANGE_LOG_PRUNE_EVERY,
  MAX_CHANGE_ENTRIES,
  MAX_SUMMARY_TEXT,
  clip,
  type ChangeEntry,
  type ChangeKind,
  type ChangeLogItem,
  type ChangeLogPage,
  type ChangeSummary,
} from '../shared/changeLog.ts';
import { normalizeDay, normalizeEvent, normalizeSettings, normalizeVenue, stable, type JsonObject } from './db.ts';

/** 誰改的：身分（admin／record／prep:<組別>）＋裝置名稱（沒取 = null） */
export interface ChangeActor {
  actor: string;
  device: string | null;
}

// ---------- 差異摘要（純函式） ----------

/** 存檔前後的資料（readProject 的結果，或要寫入的 JSON） */
export interface ProjectLike {
  venues?: unknown[];
  dates?: unknown[];
  events?: unknown[];
  settings?: unknown;
}

/** 這些欄位除了「有改」之外，也記下改前、改後的值（時間、名稱；其他欄位可能很長，只記有改） */
const VALUE_FIELDS: Record<ChangeKind, readonly string[]> = {
  event: ['title', 'startMin', 'endMin', 'actualStartMin', 'actualEndMin', 'checkInOffsetMin'],
  venue: ['name'],
  day: ['label'],
  settings: ['contact'],
};
const TITLE_FIELD: Record<Exclude<ChangeKind, 'settings'>, string> = { event: 'title', venue: 'name', day: 'label' };

const asObject = (x: unknown): JsonObject => (x && typeof x === 'object' && !Array.isArray(x) ? (x as JsonObject) : {});
const idOf = (x: unknown) => String(asObject(x).id);
const shortValue = (v: unknown) => (typeof v === 'string' ? clip(v, MAX_SUMMARY_TEXT) : v ?? null);

/** 兩個物件哪些屬性不同（id 不算）；值用 stable 比較，屬性順序不同不算 */
function changedFields(before: JsonObject, after: JsonObject): string[] {
  const keys = new Set([...Object.keys(before), ...Object.keys(after)]);
  keys.delete('id');
  return [...keys].filter((k) => stable(before[k]) !== stable(after[k]));
}

function valuesOf(kind: ChangeKind, fields: string[], before: JsonObject, after: JsonObject): ChangeEntry['values'] {
  const picked = fields.filter((f) => VALUE_FIELDS[kind].includes(f));
  if (!picked.length) return undefined;
  return Object.fromEntries(picked.map((f) => [f, [shortValue(before[f]), shortValue(after[f])]]));
}

/** 一種資料（賽程／場地／比賽日）的明細；順序：照新資料的順序，最後是刪掉的 */
function diffList(
  kind: Exclude<ChangeKind, 'settings'>,
  prevList: unknown[],
  nextList: unknown[],
  normalize: (x: unknown) => unknown,
): { entries: ChangeEntry[]; reordered: number } {
  const titleField = TITLE_FIELD[kind];
  const title = (x: JsonObject) => clip(x[titleField], MAX_SUMMARY_TEXT);
  const prev = new Map(prevList.map((x) => [idOf(x), asObject(normalize(x))]));
  const nextIds = new Set(nextList.map(idOf));
  const entries: ChangeEntry[] = [];
  for (const raw of nextList) {
    const id = idOf(raw);
    const after = asObject(normalize(raw));
    const before = prev.get(id);
    if (!before) {
      entries.push({ kind, id, title: title(after), action: 'add' });
      continue;
    }
    const fields = changedFields(before, after);
    if (!fields.length) continue;
    const values = valuesOf(kind, fields, before, after);
    entries.push({ kind, id, title: title(after) || title(before), action: 'edit', fields, ...(values ? { values } : {}) });
  }
  for (const [id, before] of prev) {
    if (!nextIds.has(id)) entries.push({ kind, id, title: title(before), action: 'delete' });
  }
  // 排列順序：只看前後都有的項目，相對順序變了幾筆（新增、刪除造成的位移不算）
  const prevOrder = prevList.map(idOf).filter((id) => nextIds.has(id));
  const nextOrder = nextList.map(idOf).filter((id) => prev.has(id));
  const reordered = nextOrder.filter((id, i) => prevOrder[i] !== id).length;
  return { entries, reordered };
}

/**
 * 存檔的差異摘要：prev = 存檔前的雲端資料（null = 雲端原本沒有這個專案），next = 這次要寫入的 JSON。
 * next 沒有 settings（舊版裝置）時設定不會被改，不比較。什麼都沒變回傳 null（不寫異動紀錄）。
 */
export function buildSaveSummary(prev: ProjectLike | null, next: ProjectLike, restoredFrom?: string | null): ChangeSummary | null {
  const restore = restoredFrom ? { restoredFrom } : {};
  if (!prev) {
    return {
      type: 'save',
      entries: [],
      created: { events: next.events?.length ?? 0, venues: next.venues?.length ?? 0, dates: next.dates?.length ?? 0 },
      ...restore,
    };
  }
  const parts = [
    diffList('event', prev.events ?? [], next.events ?? [], normalizeEvent),
    diffList('venue', prev.venues ?? [], next.venues ?? [], normalizeVenue),
    diffList('day', prev.dates ?? [], next.dates ?? [], normalizeDay),
  ];
  const entries = parts.flatMap((p) => p.entries);
  const reordered = parts.reduce((n, p) => n + p.reordered, 0);
  if (next.settings !== undefined) {
    const before = asObject(normalizeSettings(prev.settings));
    const after = asObject(normalizeSettings(next.settings));
    const fields = changedFields(before, after);
    if (fields.length) {
      const values = valuesOf('settings', fields, before, after);
      entries.push({ kind: 'settings', id: '', title: '', action: 'edit', fields, ...(values ? { values } : {}) });
    }
  }
  if (!entries.length && !reordered) return null;
  const more = Math.max(0, entries.length - MAX_CHANGE_ENTRIES);
  return {
    type: 'save',
    entries: entries.slice(0, MAX_CHANGE_ENTRIES),
    ...(more ? { more } : {}),
    ...(reordered ? { reordered } : {}),
    ...restore,
  };
}

// ---------- 寫入 ----------

// ?1 = projectId，?2 = 時間，?3 = 身分，?4 = 裝置名稱，?5 = 摘要 JSON；流水號 = 這個專案目前最大的 + 1（用主鍵找，不掃整張表）
const INSERT_SQL = `INSERT INTO change_log (project_id, id, at, actor, device, summary_json)
   SELECT ?1, COALESCE(MAX(id), 0) + 1, ?2, ?3, ?4, ?5 FROM change_log WHERE project_id = ?1`;
// 剛寫入的流水號是 PRUNE_EVERY 的倍數時，刪掉比最新 KEEP 筆更舊的；其他時候範圍是 id <= 0，
// 用主鍵查一下就結束（不掃整個專案的紀錄、什麼都不刪、不佔寫入額度）
const PRUNE_SQL = `DELETE FROM change_log
   WHERE project_id = ?1
     AND id <= (SELECT CASE WHEN MAX(id) % ${CHANGE_LOG_PRUNE_EVERY} = 0 THEN MAX(id) - ${CHANGE_LOG_KEEP} ELSE 0 END
                  FROM change_log WHERE project_id = ?1)`;

/** 寫一筆異動紀錄的 SQL（呼叫端放進自己的 batch；摘要是 null = 沒有變動，回傳空陣列） */
export function changeLogStatements(
  db: D1Database, projectId: string, at: number, who: ChangeActor, summary: ChangeSummary | null,
): D1PreparedStatement[] {
  if (!summary) return [];
  return [
    db.prepare(INSERT_SQL).bind(projectId, at, who.actor, who.device, JSON.stringify(summary)),
    db.prepare(PRUNE_SQL).bind(projectId),
  ];
}

/** 存檔用（writeProject 的 log 回呼）：和存檔前的雲端資料比對，有變動才寫 */
export function saveLogStatements(
  db: D1Database, projectId: string, who: ChangeActor, restoredFrom?: string | null,
): (current: ProjectLike | null, payload: string, updatedAt: number) => D1PreparedStatement[] {
  return (current, payload, updatedAt) =>
    changeLogStatements(db, projectId, updatedAt, who, buildSaveSummary(current, JSON.parse(payload) as ProjectLike, restoredFrom));
}

/**
 * 公布成績、匯入名單…：另外寫一筆（不和原本的動作同一個交易）。
 * 異動紀錄寫不進去不影響原本的動作，只記錄錯誤。
 */
export async function logChange(db: D1Database, projectId: string, who: ChangeActor, summary: ChangeSummary): Promise<void> {
  try {
    await db.batch(changeLogStatements(db, projectId, Date.now(), who, summary));
  } catch (err) {
    console.error('異動紀錄寫入失敗', err);
  }
}

// ---------- 讀取 ----------

interface ChangeRow { id: number; at: number; actor: string; device: string | null; summary_json: string }

/** 最新的異動紀錄（新的在前）；before = 只列流水號比它小的（「載入更多」） */
export async function listChanges(db: D1Database, projectId: string, before: number | null, limit = CHANGE_LOG_PAGE): Promise<ChangeLogPage> {
  const n = Math.max(1, Math.min(CHANGE_LOG_PAGE, Math.floor(limit)));
  // 多讀一筆判斷還有沒有更舊的
  const { results } = await db
    .prepare('SELECT id, at, actor, device, summary_json FROM change_log WHERE project_id = ?1 AND id < ?2 ORDER BY id DESC LIMIT ?3')
    .bind(projectId, before ?? Number.MAX_SAFE_INTEGER, n + 1)
    .all<ChangeRow>();
  const rows = results.slice(0, n);
  const changes: ChangeLogItem[] = [];
  for (const r of rows) {
    try {
      changes.push({ id: r.id, at: r.at, actor: r.actor, device: r.device ?? null, summary: JSON.parse(r.summary_json) as ChangeSummary });
    } catch {
      // 壞掉的一筆跳過，不影響其他
    }
  }
  return { changes, next: results.length > n ? rows[rows.length - 1].id : null };
}

export const adminWho = (device: string | null): ChangeActor => ({ actor: ADMIN_CHANGE_ACTOR, device });
