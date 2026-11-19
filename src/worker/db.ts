// 賽程資料 <-> D1 資料表
// 對外（API / 前端）仍是同一份 JSON：{ venues, dates, events }
// 寫入時用 SQLite 的 json_each 在資料庫內拆解，每張表只需 1 條 SQL，
// 不受「每條 SQL 最多 100 個參數」與「每次請求最多 50 條查詢」限制。
// 欄位對應需與 migrations/0003_copy_json_to_tables.sql 一致。
// 輸入檢查由共用的 Zod schema（src/shared/schema.ts）在 index.ts 處理，這裡只負責讀寫。
import type { z } from 'zod';
import type { projectDataSchema } from '../shared/schema.ts';

/** 通過 projectDataSchema 檢查後的資料（id 已統一轉成字串） */
export type ProjectDataParsed = z.output<typeof projectDataSchema>;

/** GET /api/projects/:id 回傳的 JSON（由資料表組回，保留 extra 欄位） */
export type JsonObject = Record<string, unknown>;
export interface ProjectRecord {
  venues: JsonObject[];
  dates: JsonObject[];
  events: JsonObject[];
  settings?: JsonObject;
  updatedAt: number;
}

// ---------- 寫入 ----------
// ?1 = projectId，?2 = 整份 JSON 字串，?3 = 新版本號，?4 = 裝置看到的版本號（null = 雲端還沒有這個專案），
// ?5 = 1 時檢查版本（0 = 不檢查，例如舊版前端或匯入腳本）
// 版本檢查放在同一個 batch（交易）的第一條：版本不符時違反 write_guard 的 CHECK，整批回復
const GUARD_SQL = `INSERT INTO write_guard (ok)
   SELECT CASE WHEN ?5 = 0 OR (SELECT updated_at FROM projects WHERE id = ?1) IS ?4 THEN 1 ELSE 0 END`;
const GUARD_CLEAR_SQL = `DELETE FROM write_guard`;

const WRITE_SQL = [
  // settings（聯絡窗口等）：PUT 內容沒有 settings 時保留原值，
  // 避免還在用舊版快取的裝置存檔時把管理者設定清空
  `INSERT INTO projects (id, updated_at, contact, settings_extra)
   VALUES (?1, ?3, json_extract(?2, '$.settings.contact'),
           NULLIF(json_remove(json_extract(?2, '$.settings'), '$.contact'), '{}'))
   ON CONFLICT(id) DO UPDATE SET
     updated_at = excluded.updated_at,
     contact = CASE WHEN json_type(?2, '$.settings') = 'object' THEN excluded.contact ELSE projects.contact END,
     settings_extra = CASE WHEN json_type(?2, '$.settings') = 'object' THEN excluded.settings_extra ELSE projects.settings_extra END`,

  // 先清掉這個專案的舊資料（子表先刪，不依賴外鍵 CASCADE）
  `DELETE FROM event_venues      WHERE project_id = ?1`,
  `DELETE FROM event_referees    WHERE project_id = ?1`,
  `DELETE FROM event_equipment   WHERE project_id = ?1`,
  `DELETE FROM event_attachments WHERE project_id = ?1`,
  `DELETE FROM events            WHERE project_id = ?1`,
  `DELETE FROM command_slots     WHERE project_id = ?1`,
  `DELETE FROM days              WHERE project_id = ?1`,
  `DELETE FROM venues            WHERE project_id = ?1`,

  // mapMarker、checkInMarker 是物件：json_extract 取出 JSON 文字，讀取時再 JSON.parse
  `INSERT INTO venues (project_id, id, sort_order, name, subtitle, check_in_place, map_marker, check_in_marker, extra)
   SELECT ?1, json_extract(v.value, '$.id'), v.key,
          json_extract(v.value, '$.name'), json_extract(v.value, '$.subtitle'),
          json_extract(v.value, '$.checkInPlace'),
          json_extract(v.value, '$.mapMarker'), json_extract(v.value, '$.checkInMarker'),
          NULLIF(json_remove(v.value, '$.id', '$.name', '$.subtitle', '$.checkInPlace', '$.mapMarker', '$.checkInMarker'), '{}')
     FROM json_each(?2, '$.venues') v WHERE v.type = 'object'`,

  `INSERT INTO days (project_id, id, sort_order, label, category, command_deck_enabled,
                     staff_hosts, staff_recorders, staff_stage_control, extra)
   SELECT ?1, json_extract(d.value, '$.id'), d.key,
          json_extract(d.value, '$.label'), json_extract(d.value, '$.category'),
          json_extract(d.value, '$.commandDeckEnabled'),
          json_extract(d.value, '$.generalStaff.hosts'),
          json_extract(d.value, '$.generalStaff.recorders'),
          json_extract(d.value, '$.generalStaff.stageControl'),
          NULLIF(json_remove(d.value, '$.id', '$.label', '$.category', '$.commandDeckEnabled',
                             '$.generalStaff', '$.commandSlots'), '{}')
     FROM json_each(?2, '$.dates') d WHERE d.type = 'object'`,

  `INSERT INTO command_slots (project_id, id, day_id, sort_order, type, start_min, end_min, staff, content, extra)
   SELECT ?1, json_extract(s.value, '$.id'), json_extract(d.value, '$.id'), s.key,
          json_extract(s.value, '$.type'), json_extract(s.value, '$.startMin'),
          json_extract(s.value, '$.endMin'), json_extract(s.value, '$.staff'),
          json_extract(s.value, '$.content'),
          NULLIF(json_remove(s.value, '$.id', '$.type', '$.startMin', '$.endMin', '$.staff', '$.content'), '{}')
     FROM json_each(?2, '$.dates') d, json_each(d.value, '$.commandSlots') s
    WHERE d.type = 'object' AND s.type = 'object'`,

  `INSERT INTO events (project_id, id, sort_order, day_id, title, color, start_min, end_min,
                       check_in_offset_min, link_prev, volunteer_count, volunteer_task,
                       student_count, student_task, lane_note, actual_start_min, actual_end_min,
                       check_in_place, check_in_marker, extra)
   SELECT ?1, json_extract(e.value, '$.id'), e.key,
          json_extract(e.value, '$.dateId'), json_extract(e.value, '$.title'),
          json_extract(e.value, '$.color'), json_extract(e.value, '$.startMin'),
          json_extract(e.value, '$.endMin'), json_extract(e.value, '$.checkInOffsetMin'),
          json_extract(e.value, '$.linkPrev'), json_extract(e.value, '$.volunteerCount'),
          json_extract(e.value, '$.volunteerTask'), json_extract(e.value, '$.studentCount'),
          json_extract(e.value, '$.studentTask'), json_extract(e.value, '$.laneNote'),
          json_extract(e.value, '$.actualStartMin'), json_extract(e.value, '$.actualEndMin'),
          json_extract(e.value, '$.checkInPlace'), json_extract(e.value, '$.checkInMarker'),
          NULLIF(json_remove(e.value, '$.id', '$.dateId', '$.title', '$.color', '$.startMin', '$.endMin',
                             '$.checkInOffsetMin', '$.linkPrev', '$.volunteerCount', '$.volunteerTask',
                             '$.studentCount', '$.studentTask', '$.laneNote', '$.actualStartMin',
                             '$.actualEndMin', '$.checkInPlace', '$.checkInMarker', '$.venueIds', '$.referees', '$.equipment', '$.attachments'), '{}')
     FROM json_each(?2, '$.events') e WHERE e.type = 'object'`,

  `INSERT INTO event_venues (project_id, event_id, sort_order, venue_id)
   SELECT ?1, json_extract(e.value, '$.id'), v.key, v.value
     FROM json_each(?2, '$.events') e, json_each(e.value, '$.venueIds') v
    WHERE e.type = 'object'`,

  `INSERT INTO event_referees (project_id, event_id, sort_order, role, name, extra)
   SELECT ?1, json_extract(e.value, '$.id'), r.key,
          json_extract(r.value, '$.role'), json_extract(r.value, '$.name'),
          NULLIF(json_remove(r.value, '$.role', '$.name'), '{}')
     FROM json_each(?2, '$.events') e, json_each(e.value, '$.referees') r
    WHERE e.type = 'object' AND r.type = 'object'`,

  `INSERT INTO event_equipment (project_id, event_id, sort_order, item)
   SELECT ?1, json_extract(e.value, '$.id'), q.key, q.value
     FROM json_each(?2, '$.events') e, json_each(e.value, '$.equipment') q
    WHERE e.type = 'object'`,

  `INSERT INTO event_attachments (project_id, event_id, sort_order, name, type, data_url, extra)
   SELECT ?1, json_extract(e.value, '$.id'), a.key,
          json_extract(a.value, '$.name'), json_extract(a.value, '$.type'),
          json_extract(a.value, '$.dataUrl'),
          NULLIF(json_remove(a.value, '$.name', '$.type', '$.dataUrl'), '{}')
     FROM json_each(?2, '$.events') e, json_each(e.value, '$.attachments') a
    WHERE e.type = 'object' AND a.type = 'object'`,
];

/** 存檔被拒絕：雲端版本和裝置看到的不一樣（其他裝置剛存過） */
export class VersionConflictError extends Error {
  constructor() {
    super('version_conflict');
    this.name = 'VersionConflictError';
  }
}

/** 整份賽程 JSON（寫入資料表與版本紀錄用的格式） */
function toPayload(body: ProjectDataParsed): string {
  // 其他頂層屬性（例如 currentDateId）屬於裝置畫面狀態，不寫入資料庫（與原本行為相同）
  return JSON.stringify({
    venues: body.venues ?? [],
    dates: body.dates ?? [],
    events: body.events,
    ...(body.settings ? { settings: body.settings } : {}),
  });
}

// ---------- 版本紀錄 ----------
// 附件（base64 圖片）佔資料的絕大部分，而且很少改變：
// 版本紀錄裡的附件只存 dataRef（SHA-256），內容放在 snapshot_blobs，同一張圖片所有版本共用一份。

/** D1 單一欄位上限約 2 MB；版本紀錄（不含附件內容）超過時這次不保存 */
export const SNAPSHOT_MAX_BYTES = 1_900_000;

const byteLength = (s: string) => new TextEncoder().encode(s).length;

async function sha256(text: string): Promise<string> {
  const buf = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text));
  return [...new Uint8Array(buf)].map((b) => b.toString(16).padStart(2, '0')).join('');
}

/** 把附件的 dataUrl 換成 dataRef，回傳精簡後的 JSON 與附件內容 */
export async function splitAttachments(payload: string): Promise<{ data: string; blobs: Map<string, string> }> {
  const obj = JSON.parse(payload) as { events?: JsonObject[] };
  const blobs = new Map<string, string>();
  for (const ev of obj.events ?? []) {
    if (!Array.isArray(ev.attachments)) continue;
    ev.attachments = await Promise.all((ev.attachments as JsonObject[]).map(async (a) => {
      if (typeof a?.dataUrl !== 'string' || !a.dataUrl) return a;
      const { dataUrl, ...rest } = a;
      const hash = await sha256(dataUrl);
      blobs.set(hash, dataUrl);
      return { ...rest, dataRef: hash };
    }));
  }
  return { data: JSON.stringify(obj), blobs };
}

// ?1 = projectId，?2 = 版本紀錄 JSON，?3 = 時間，?4 = reason，?5 = base_version
const SNAPSHOT_SQL = `INSERT INTO project_snapshots
   (project_id, data, created_at, reason, base_version, venue_count, day_count, event_count)
   VALUES (?1, ?2, ?3, ?4, ?5,
           COALESCE(json_array_length(?2, '$.venues'), 0),
           COALESCE(json_array_length(?2, '$.dates'), 0),
           COALESCE(json_array_length(?2, '$.events'), 0))`;
// 剛插入的版本引用的附件（同一個交易內，這個專案 AUTOINCREMENT 的最大值就是它）；?1 = projectId，?2 = hash 陣列 JSON
const SNAPSHOT_REFS_SQL = `INSERT OR IGNORE INTO snapshot_blob_refs (snapshot_id, hash)
   SELECT (SELECT MAX(id) FROM project_snapshots WHERE project_id = ?1), value FROM json_each(?2)`;
const BLOB_SQL = `INSERT OR IGNORE INTO snapshot_blobs (hash, data) VALUES (?1, ?2)`;

const HOUR = 3_600_000;
const DAY = 24 * HOUR;
/**
 * 版本紀錄保留規則（每次存檔時執行，?1 = projectId，?2 = 現在時間）：
 *   - 一般存檔：保留最近 100 筆；14 天內每小時保留最後一筆；更早的每天保留最後一筆
 *   - 被拒絕的存檔（conflict）：保留 180 天
 *   - 啟用前的原始資料（initial）：永久保留
 * 之後清掉沒有任何版本引用的附件（BLOB_GC_SQL）。
 */
const PRUNE_SQL = [
  `DELETE FROM project_snapshots
    WHERE project_id = ?1 AND reason = 'write'
      AND id NOT IN (SELECT id FROM project_snapshots WHERE project_id = ?1 AND reason = 'write' ORDER BY id DESC LIMIT 100)
      AND id NOT IN (SELECT MAX(id) FROM project_snapshots
                      WHERE project_id = ?1 AND reason = 'write' AND created_at >= ?2 - ${14 * DAY}
                      GROUP BY created_at / ${HOUR})
      AND id NOT IN (SELECT MAX(id) FROM project_snapshots
                      WHERE project_id = ?1 AND reason = 'write'
                      GROUP BY created_at / ${DAY})`,
  `DELETE FROM project_snapshots WHERE project_id = ?1 AND reason = 'conflict' AND created_at < ?2 - ${180 * DAY}`,
];
const BLOB_GC_SQL = [
  `DELETE FROM snapshot_blob_refs WHERE snapshot_id NOT IN (SELECT id FROM project_snapshots)`,
  `DELETE FROM snapshot_blobs WHERE hash NOT IN (SELECT hash FROM snapshot_blob_refs)`,
];

/**
 * 產生「存一份版本紀錄」的 SQL（已經存過的附件不重複上傳）。
 * 太大時回傳空陣列（只是少一筆版本紀錄，不影響存檔）。
 */
export async function snapshotStatements(
  db: D1Database, projectId: string, payload: string, createdAt: number,
  reason: 'write' | 'initial' | 'conflict', baseVersion: number | null,
): Promise<D1PreparedStatement[]> {
  const { data, blobs } = await splitAttachments(payload);
  if (byteLength(data) > SNAPSHOT_MAX_BYTES) {
    console.warn('版本紀錄太大，這次沒有保存', projectId);
    return [];
  }
  const hashes = [...blobs.keys()];
  const existing = new Set<string>();
  if (hashes.length) {
    const { results } = await db.prepare('SELECT hash FROM snapshot_blobs WHERE hash IN (SELECT value FROM json_each(?1))')
      .bind(JSON.stringify(hashes)).all<{ hash: string }>();
    for (const r of results) existing.add(r.hash);
  }
  return [
    ...hashes.filter((h) => !existing.has(h)).map((h) => db.prepare(BLOB_SQL).bind(h, blobs.get(h) as string)),
    db.prepare(SNAPSHOT_SQL).bind(projectId, data, createdAt, reason, baseVersion),
    ...(hashes.length ? [db.prepare(SNAPSHOT_REFS_SQL).bind(projectId, JSON.stringify(hashes))] : []),
  ];
}

export interface WriteOptions {
  /** 裝置看到的雲端版本號；undefined = 不檢查（舊版前端、匯入腳本），null = 裝置認為雲端還沒有這個專案 */
  baseVersion?: number | null;
  /** 目前的雲端版本號（新版本號一定比它大） */
  currentVersion: number | null;
}

/**
 * 整份寫入（單一交易）＋存一份版本紀錄。
 * 版本不符時丟出 VersionConflictError，資料完全不變。
 */
export async function writeProject(db: D1Database, projectId: string, body: ProjectDataParsed, opts: WriteOptions): Promise<number> {
  const updatedAt = Math.max(Date.now(), (opts.currentVersion ?? 0) + 1);
  const payload = toPayload(body);
  const check = opts.baseVersion === undefined ? 0 : 1;
  const base = opts.baseVersion ?? null;
  const args: (string | number | null)[] = [projectId, payload, updatedAt, base, check];
  const bind = (sql: string) => db.prepare(sql).bind(...args.slice(0, maxParam(sql)));

  const snapshot = await snapshotStatements(db, projectId, payload, updatedAt, 'write', base);
  const statements = [
    bind(GUARD_SQL),
    ...WRITE_SQL.map(bind),
    db.prepare(GUARD_CLEAR_SQL),
    ...snapshot,
    ...(snapshot.length ? PRUNE_SQL.map((sql) => db.prepare(sql).bind(projectId, updatedAt)) : []),
    ...(snapshot.length ? BLOB_GC_SQL.map((sql) => db.prepare(sql)) : []),
  ];

  // batch = 單一交易：任何一條失敗就整批回復
  try {
    await db.batch(statements);
  } catch (err) {
    // 這批 SQL 裡只有 write_guard 的 CHECK 可能失敗（其他 CHECK 的值都由程式固定）
    const message = String(err instanceof Error ? err.message : err);
    if (/CHECK constraint failed/i.test(message)) throw new VersionConflictError();
    throw err;
  }
  return updatedAt;
}

/**
 * 不檢查版本、不存版本紀錄，直接把整份賽程寫入的 SQL（練習場複製用；呼叫端自己放進同一個 batch）。
 * payload 是整份賽程的 JSON 字串（{ venues, dates, events, settings }）。
 */
export function projectWriteStatements(db: D1Database, projectId: string, payload: string, updatedAt: number): D1PreparedStatement[] {
  const args: (string | number)[] = [projectId, payload, updatedAt];
  return WRITE_SQL.map((sql) => db.prepare(sql).bind(...args.slice(0, maxParam(sql))));
}

/** 版本紀錄保留規則與附件清理（練習場複製後也要執行） */
export function pruneStatements(db: D1Database, projectId: string, now: number): D1PreparedStatement[] {
  return [...PRUNE_SQL.map((sql) => db.prepare(sql).bind(projectId, now)), ...BLOB_GC_SQL.map((sql) => db.prepare(sql))];
}

/** 保存一份沒有寫入的資料（版本衝突時），讓管理者之後可以查看或還原 */
export async function saveRejected(db: D1Database, projectId: string, body: ProjectDataParsed, baseVersion: number | null): Promise<number | null> {
  const statements = await snapshotStatements(db, projectId, toPayload(body), Date.now(), 'conflict', baseVersion);
  if (!statements.length) return null;
  await db.batch(statements);
  const row = await db.prepare(`SELECT MAX(id) AS id FROM project_snapshots WHERE project_id = ?1 AND reason = 'conflict'`)
    .bind(projectId).first<{ id: number }>();
  return row?.id ?? null;
}

/** 第一次存檔前，先把目前的雲端資料存成 initial 版本（啟用版本紀錄之前的資料也能還原） */
export async function ensureInitialSnapshot(db: D1Database, projectId: string): Promise<void> {
  const has = await db.prepare('SELECT 1 FROM project_snapshots WHERE project_id = ?1 LIMIT 1').bind(projectId).first();
  if (has) return;
  const current = await readProject(db, projectId);
  if (!current) return;
  const { updatedAt, ...data } = current;
  const statements = await snapshotStatements(db, projectId, JSON.stringify(data), updatedAt, 'initial', null);
  if (statements.length) await db.batch(statements);
}

export interface SnapshotMeta {
  id: number;
  createdAt: number;
  reason: 'write' | 'initial' | 'conflict';
  baseVersion: number | null;
  venues: number;
  dates: number;
  events: number;
}

interface SnapshotRow {
  id: number; created_at: number; reason: SnapshotMeta['reason']; base_version: number | null;
  venue_count: number; day_count: number; event_count: number;
  data?: string;
}

const toMeta = (r: SnapshotRow): SnapshotMeta => ({
  id: r.id, createdAt: r.created_at, reason: r.reason, baseVersion: r.base_version,
  venues: r.venue_count, dates: r.day_count, events: r.event_count,
});

const SNAPSHOT_COLUMNS = 'id, created_at, reason, base_version, venue_count, day_count, event_count';

/** 版本紀錄列表（新的在前；只讀摘要欄位，不讀內容） */
export async function listSnapshots(db: D1Database, projectId: string, limit = 300): Promise<SnapshotMeta[]> {
  const { results } = await db.prepare(
    `SELECT ${SNAPSHOT_COLUMNS} FROM project_snapshots WHERE project_id = ?1 ORDER BY id DESC LIMIT ?2`,
  ).bind(projectId, limit).all<SnapshotRow>();
  return results.map(toMeta);
}

/** 單一版本的完整資料（附件內容從 snapshot_blobs 補回） */
export async function readSnapshot(db: D1Database, projectId: string, id: number): Promise<(SnapshotMeta & { data: JsonObject }) | null> {
  const row = await db.prepare(
    `SELECT ${SNAPSHOT_COLUMNS}, data FROM project_snapshots WHERE project_id = ?1 AND id = ?2`,
  ).bind(projectId, id).first<SnapshotRow>();
  if (!row?.data) return null;
  const data = JSON.parse(row.data) as { events?: JsonObject[] } & JsonObject;
  const refs = new Set<string>();
  for (const ev of data.events ?? []) {
    for (const a of (ev.attachments as JsonObject[] | undefined) ?? []) if (typeof a.dataRef === 'string') refs.add(a.dataRef);
  }
  if (refs.size) {
    const { results } = await db.prepare('SELECT hash, data FROM snapshot_blobs WHERE hash IN (SELECT value FROM json_each(?1))')
      .bind(JSON.stringify([...refs])).all<{ hash: string; data: string }>();
    const blobs = new Map(results.map((r) => [r.hash, r.data]));
    for (const ev of data.events ?? []) {
      if (!Array.isArray(ev.attachments)) continue;
      ev.attachments = (ev.attachments as JsonObject[]).map(({ dataRef, ...rest }) => {
        const dataUrl = typeof dataRef === 'string' ? blobs.get(dataRef) : undefined;
        return dataUrl ? { ...rest, dataUrl } : rest;
      });
    }
  }
  return { ...toMeta(row), data };
}

// 每條 SQL 只綁定用到的參數（?1..?N），多綁會被 D1 視為錯誤
function maxParam(sql: string): number {
  return Math.max(...[...sql.matchAll(/\?(\d+)/g)].map((m) => Number(m[1])));
}

// ---------- 讀取 ----------
type Cell = string | number | null;

interface ProjectRow { updated_at: number; contact: Cell; settings_extra: string | null }
interface VenueRow {
  id: string; name: Cell; subtitle: Cell; check_in_place: Cell; map_marker: string | null; check_in_marker: string | null; extra: string | null;
}
interface DayRow {
  id: string; label: Cell; category: Cell; command_deck_enabled: Cell;
  staff_hosts: Cell; staff_recorders: Cell; staff_stage_control: Cell; extra: string | null;
}
interface CommandSlotRow {
  id: string; day_id: string; type: Cell; start_min: Cell; end_min: Cell;
  staff: Cell; content: Cell; extra: string | null;
}
interface EventRow {
  id: string; day_id: Cell; title: Cell; color: Cell; start_min: Cell; end_min: Cell;
  check_in_offset_min: Cell; link_prev: Cell; volunteer_count: Cell; volunteer_task: Cell;
  student_count: Cell; student_task: Cell; lane_note: Cell; actual_start_min: Cell;
  actual_end_min: Cell; check_in_place: Cell; check_in_marker: string | null; extra: string | null;
}
interface EventVenueRow { event_id: string; venue_id: string }
interface RefereeRow { event_id: string; role: Cell; name: Cell; extra: string | null }
interface EquipmentRow { event_id: string; item: Cell }
interface AttachmentRow { event_id: string; name: Cell; type: Cell; data_url: Cell; extra: string | null }

const READ_SQL = [
  `SELECT updated_at, contact, settings_extra FROM projects WHERE id = ?1`,
  `SELECT * FROM venues            WHERE project_id = ?1 ORDER BY sort_order`,
  `SELECT * FROM days              WHERE project_id = ?1 ORDER BY sort_order`,
  `SELECT * FROM command_slots     WHERE project_id = ?1 ORDER BY sort_order`,
  `SELECT * FROM events            WHERE project_id = ?1 ORDER BY sort_order`,
  `SELECT * FROM event_venues      WHERE project_id = ?1 ORDER BY sort_order`,
  `SELECT * FROM event_referees    WHERE project_id = ?1 ORDER BY sort_order`,
  `SELECT * FROM event_equipment   WHERE project_id = ?1 ORDER BY sort_order`,
  `SELECT * FROM event_attachments WHERE project_id = ?1 ORDER BY sort_order`,
];

// 組物件：NULL 欄位不輸出（與原本 JSON「沒有這個屬性」一致），再併入 extra
function build(fields: Record<string, unknown>, extra?: string | null): JsonObject {
  const obj: JsonObject = {};
  for (const [key, value] of Object.entries(fields)) {
    if (value !== null && value !== undefined) obj[key] = value;
  }
  return extra ? { ...obj, ...(JSON.parse(extra) as JsonObject) } : obj;
}
/** JSON 文字欄位（地圖上的圈）；NULL = 沒有 */
const jsonCell = (v: string | null | undefined): unknown => (typeof v === 'string' ? JSON.parse(v) : null);
const bool = (v: Cell | undefined): boolean | null => (v === null || v === undefined ? null : Boolean(v));

function groupBy<T, K extends keyof T>(rows: T[], key: K): Map<T[K], T[]> {
  const map = new Map<T[K], T[]>();
  for (const row of rows) {
    const list = map.get(row[key]);
    if (list) list.push(row);
    else map.set(row[key], [row]);
  }
  return map;
}

export async function readProject(db: D1Database, projectId: string): Promise<ProjectRecord | null> {
  const results = await db.batch(READ_SQL.map((sql) => db.prepare(sql).bind(projectId)));
  const rows = <T>(i: number): T[] => results[i].results as T[];
  const project = rows<ProjectRow>(0);
  if (!project.length) return null;
  const venues = rows<VenueRow>(1);
  const days = rows<DayRow>(2);
  const slots = rows<CommandSlotRow>(3);
  const events = rows<EventRow>(4);

  const slotsByDay = groupBy(slots, 'day_id');
  const venuesByEvent = groupBy(rows<EventVenueRow>(5), 'event_id');
  const refsByEvent = groupBy(rows<RefereeRow>(6), 'event_id');
  const equipByEvent = groupBy(rows<EquipmentRow>(7), 'event_id');
  const attsByEvent = groupBy(rows<AttachmentRow>(8), 'event_id');

  return {
    venues: venues.map((v) => build({
      id: v.id, name: v.name, subtitle: v.subtitle, checkInPlace: v.check_in_place,
      mapMarker: jsonCell(v.map_marker), checkInMarker: jsonCell(v.check_in_marker),
    }, v.extra)),

    dates: days.map((d) => {
      const staff = build({ hosts: d.staff_hosts, recorders: d.staff_recorders, stageControl: d.staff_stage_control });
      return build({
        id: d.id,
        label: d.label,
        category: d.category,
        commandDeckEnabled: bool(d.command_deck_enabled),
        generalStaff: Object.keys(staff).length ? staff : null,
        commandSlots: (slotsByDay.get(d.id) ?? []).map((s) => build({
          id: s.id, type: s.type, startMin: s.start_min, endMin: s.end_min, staff: s.staff, content: s.content,
        }, s.extra)),
      }, d.extra);
    }),

    events: events.map((e) => build({
      id: e.id,
      dateId: e.day_id,
      venueIds: (venuesByEvent.get(e.id) ?? []).map((v) => v.venue_id),
      startMin: e.start_min,
      endMin: e.end_min,
      checkInOffsetMin: e.check_in_offset_min,
      checkInPlace: e.check_in_place,
      checkInMarker: jsonCell(e.check_in_marker),
      linkPrev: bool(e.link_prev),
      title: e.title,
      color: e.color,
      referees: (refsByEvent.get(e.id) ?? []).map((r) => build({ role: r.role, name: r.name }, r.extra)),
      volunteerCount: e.volunteer_count,
      volunteerTask: e.volunteer_task,
      studentCount: e.student_count,
      studentTask: e.student_task,
      equipment: (equipByEvent.get(e.id) ?? []).map((q) => q.item),
      laneNote: e.lane_note,
      attachments: (attsByEvent.get(e.id) ?? []).map((a) => build({ name: a.name, type: a.type, dataUrl: a.data_url }, a.extra)),
      actualStartMin: e.actual_start_min,
      actualEndMin: e.actual_end_min,
    }, e.extra)),

    // 沒有任何設定時不輸出 settings（與原本 JSON「沒有這個屬性」一致）
    ...(() => {
      const settings = build({ contact: project[0].contact }, project[0].settings_extra);
      return Object.keys(settings).length ? { settings } : {};
    })(),

    updatedAt: project[0].updated_at,
  };
}

export async function readVersion(db: D1Database, projectId: string): Promise<number | null> {
  const row = await db.prepare('SELECT updated_at FROM projects WHERE id = ?1').bind(projectId).first<ProjectRow>();
  return row?.updated_at ?? null;
}
