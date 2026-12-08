// 成績登錄的讀寫（資料表見 migrations/0009_results.sql；設計見 docs/results.md）
// 每次寫入（含公布）前，舊內容整份存進 result_log，不讓資料無聲消失。
import { z } from 'zod';
import { MAX_RESULT_ROWS, parseUnitId, type ResultPhoto, type ResultRow, type ResultUnit } from '../shared/resultTypes.ts';
import { isPracticeId, officialIdOf } from '../shared/practice.ts';
import { publicFinalLanes, type FinalLane } from '../shared/finalAdvance.ts';
import { capPublicUnits, publicPlacesOf } from '../shared/publicResults.ts';
import type { ProjectSettings } from '../shared/types.ts';

export type ResultWriter = 'record' | 'admin';

/** 一個單位最多幾張照片 */
export const MAX_PHOTOS_PER_UNIT = 20;

/** 記錄組密碼在 project_secrets 的名稱 */
const RECORD_PASSWORD = 'record_password';

// 用固定時間比較，避免 timing attack
export function safeEqual(a = '', b = ''): boolean {
  const enc = new TextEncoder();
  const x = enc.encode(a);
  const y = enc.encode(b);
  if (x.length !== y.length) return false;
  let diff = 0;
  for (let i = 0; i < x.length; i++) diff |= x[i] ^ y[i];
  return diff === 0;
}

// ---- 輸入檢查 ----

const CLASS_RE = /^[1-6]\d{2}$/;
const nullableInt = (min: number, max: number) => z.number().int().min(min).max(max).nullable();

export const resultRowSchema = z.object({
  key: z.string().min(1).max(80),
  classCode: z.string().regex(CLASS_RE),
  heat: nullableInt(1, 99),
  lane: nullableInt(1, 99),
  mark: z.string().max(20),
  status: z.enum(['', 'DNS', 'DNF', 'DQ']),
  place: nullableInt(1, 200),
});

/** PUT 的內容；年級要和單位相同，所以依單位產生 */
export function resultPutSchema(grade: number) {
  return z
    .object({
      rows: z.array(resultRowSchema).max(MAX_RESULT_ROWS),
      qualifyN: nullableInt(1, 50).optional(),
      ruleId: z.string().min(1).max(64).nullable().optional(),
    })
    .superRefine((body, ctx) => {
      const keys = new Set<string>();
      for (const [i, r] of body.rows.entries()) {
        if (Number(r.classCode[0]) !== grade) ctx.addIssue({ code: 'custom', path: ['rows', i, 'classCode'], message: '不是這個年級的班級' });
        if (keys.has(r.key)) ctx.addIssue({ code: 'custom', path: ['rows', i, 'key'], message: '重複' });
        keys.add(r.key);
      }
    });
}

export type ResultPutBody = z.infer<ReturnType<typeof resultPutSchema>>;

// 新設定的密碼至少 6 個字（N6）；之前設定的較短密碼照樣能用（檢查時不看長度）
export const recordPasswordPutSchema = z.object({ password: z.string().min(6).max(64).nullable() });

// ---- 成績 ----

interface UnitRow {
  unit_id: string;
  status: 'draft' | 'published';
  rule_id: string | null;
  qualify_n: number | null;
  rows: string;
  updated_at: number;
  updated_by: ResultWriter;
  published_at: number | null;
  lanes_published_at: number | null;
}

interface PhotoMetaRow {
  id: string;
  unit_id: string;
  size: number;
  created_at: number;
}

function parseRows(raw: string): ResultRow[] {
  try {
    const rows = JSON.parse(raw) as unknown;
    return Array.isArray(rows) ? (rows as ResultRow[]) : [];
  } catch {
    return [];
  }
}

const toUnit = (r: UnitRow, photos: ResultPhoto[]): ResultUnit => ({
  id: r.unit_id,
  status: r.status,
  ruleId: r.rule_id,
  qualifyN: r.qualify_n,
  rows: parseRows(r.rows),
  photos,
  updatedAt: r.updated_at,
  updatedBy: r.updated_by,
  publishedAt: r.published_at,
  lanesPublishedAt: r.lanes_published_at ?? null,
});

/** 存進 result_log 的舊內容（不含照片） */
const logJson = (r: UnitRow) => JSON.stringify({ ...toUnit(r, []), photos: undefined });

const UNIT_COLS = 'unit_id, status, rule_id, qualify_n, "rows" AS rows, updated_at, updated_by, published_at, lanes_published_at';

/**
 * 全部單位；includeDrafts = false 時只有已公布的（照片也只列已公布單位的）。
 * finalLanes：預賽已公布、管理者按了「公布決賽道次」的草稿決賽的組道（只有 key、組、道；
 * 導師的年級賽程顯示本班晉級者的決賽道次），所有人都一樣（管理者、記錄組也是；他們在成績登錄看完整的單位）。
 */
export async function readResults(
  db: D1Database,
  projectId: string,
  includeDrafts: boolean,
): Promise<{ units: ResultUnit[]; finalLanes: Record<string, FinalLane[]> }> {
  const [units, photos] = await db.batch([
    db.prepare(`SELECT ${UNIT_COLS} FROM result_units WHERE project_id = ?1 ORDER BY unit_id`).bind(projectId),
    db.prepare('SELECT id, unit_id, size, created_at FROM result_photos WHERE project_id = ?1 ORDER BY created_at, id').bind(projectId),
  ]);
  const byUnit = new Map<string, ResultPhoto[]>();
  for (const p of photos.results as unknown as PhotoMetaRow[]) {
    const list = byUnit.get(p.unit_id) ?? [];
    list.push({ id: p.id, size: p.size, createdAt: p.created_at });
    byUnit.set(p.unit_id, list);
  }
  const all = units.results as unknown as UnitRow[];
  return {
    units: all.filter((u) => includeDrafts || u.status === 'published').map((u) => toUnit(u, byUnit.get(u.unit_id) ?? [])),
    finalLanes: publicFinalLanes(
      all.map((u) => ({ id: u.unit_id, status: u.status, rows: parseRows(u.rows), lanesPublishedAt: u.lanes_published_at })),
    ),
  };
}

/** 專案設定（settings_extra；讀不到 = undefined） */
async function readSettings(db: D1Database, projectId: string): Promise<ProjectSettings | undefined> {
  const row = await db.prepare('SELECT settings_extra FROM projects WHERE id = ?1').bind(projectId).first<{ settings_extra: string | null }>();
  return parseSettings(row?.settings_extra);
}

function parseSettings(text: string | null | undefined): ProjectSettings | undefined {
  if (!text) return undefined;
  try {
    const v = JSON.parse(text) as unknown;
    return v && typeof v === 'object' && !Array.isArray(v) ? (v as ProjectSettings) : undefined;
  } catch {
    return undefined;
  }
}

/**
 * GET /results 的內容：
 *   記錄組、管理者（staff）：全部單位（含草稿），publicPlaces = null。
 *   一般人（導師）：只有已公布的單位，而且依 settings.resultsPublicPlaces 拿掉第 N 名以後的成績（capPublicUnits）；
 *   publicPlaces = 看得到的名次（null = 全部），成績公告用來顯示「只公布前 N 名」或「只公布第 1、2、3 名」。
 * 只讀不寫。
 */
export async function readResultsFor(
  db: D1Database,
  projectId: string,
  staff: boolean,
): Promise<{ units: ResultUnit[]; finalLanes: Record<string, FinalLane[]>; publicPlaces: number[] | null }> {
  if (staff) return { ...(await readResults(db, projectId, true)), publicPlaces: null };
  const [res, settings] = await Promise.all([readResults(db, projectId, false), readSettings(db, projectId)]);
  return { ...res, units: capPublicUnits(res.units, settings), publicPlaces: publicPlacesOf(settings) };
}

/** 成績版本號（migration 0021 的 trigger 在每次成績、照片變動時加 1；沒有 = 0）。讀 1 列。 */
export async function readResultsVersion(db: D1Database, projectId: string): Promise<number> {
  const row = await db.prepare('SELECT version FROM results_versions WHERE project_id = ?1').bind(projectId).first<{ version: number }>();
  return row?.version ?? 0;
}

type AllResults = Awaited<ReturnType<typeof readResults>>;

/**
 * Worker 記憶體裡的暫存：版本號一樣就不重讀 D1（全部成績約 150 列 → 只讀版本號 1 列）。
 * 每個 Worker 執行個體各一份；版本號由 trigger 在同一次寫入裡加好，讀到新版本號就一定讀得到新資料。
 * 暫存的是含草稿的全部成績，一般人再過濾成已公布的（和 readResults(false) 結果相同）。
 * （workers.dev 網址不能用 Cache API，所以放記憶體）
 */
const resultsCache = new Map<string, { version: number; data: AllResults }>();
const RESULTS_CACHE_MAX = 20;

/** 回應帶的版本標記：版本號＋身分（記錄組看得到草稿，內容不同） */
export const resultsTag = (version: number, staff: boolean) => `${version}${staff ? 's' : 'p'}`;

export type ResultsGetResponse =
  | { units: ResultUnit[]; finalLanes: Record<string, FinalLane[]>; publicPlaces: number[] | null; version: string }
  | { unchanged: true; version: string };

/**
 * GET /results（有暫存的版本）：since = 這台上次拿到的 version；一樣就只回 { unchanged: true }（只讀 1 列）。
 * 內容和 readResultsFor 相同，另外帶 version。只讀不寫。
 */
export async function readResultsCached(db: D1Database, projectId: string, staff: boolean, since: string | null): Promise<ResultsGetResponse> {
  // 一般人還要設定（看得到的名次）：版本號和設定合成一次查詢（2 列）
  let version: number;
  let settings: ProjectSettings | undefined;
  if (staff) version = await readResultsVersion(db, projectId);
  else {
    const row = await db
      .prepare('SELECT settings_extra, (SELECT version FROM results_versions WHERE project_id = ?1) AS version FROM projects WHERE id = ?1')
      .bind(projectId)
      .first<{ settings_extra: string | null; version: number | null }>();
    version = row?.version ?? 0;
    settings = parseSettings(row?.settings_extra);
  }
  const tag = resultsTag(version, staff);
  if (since !== null && since === tag) return { unchanged: true, version: tag };
  let hit = resultsCache.get(projectId);
  if (!hit || hit.version !== version) {
    const data = await readResults(db, projectId, true);
    // 同時有兩個請求在讀：只留版本比較新的
    const now = resultsCache.get(projectId);
    if (!now || now.version <= version) {
      if (!now && resultsCache.size >= RESULTS_CACHE_MAX) {
        const oldest = resultsCache.keys().next().value;
        if (oldest !== undefined) resultsCache.delete(oldest);
      }
      resultsCache.set(projectId, { version, data });
    }
    hit = { version, data };
  }
  if (staff) return { ...hit.data, publicPlaces: null, version: tag };
  const units = hit.data.units.filter((u) => u.status === 'published');
  return { units: capPublicUnits(units, settings), finalLanes: hit.data.finalLanes, publicPlaces: publicPlacesOf(settings), version: tag };
}

async function readUnitRow(db: D1Database, projectId: string, unitId: string): Promise<UnitRow | null> {
  return db.prepare(`SELECT ${UNIT_COLS} FROM result_units WHERE project_id = ?1 AND unit_id = ?2`).bind(projectId, unitId).first<UnitRow>();
}

async function readUnitPhotos(db: D1Database, projectId: string, unitId: string): Promise<ResultPhoto[]> {
  const res = await db
    .prepare('SELECT id, unit_id, size, created_at FROM result_photos WHERE project_id = ?1 AND unit_id = ?2 ORDER BY created_at, id')
    .bind(projectId, unitId)
    .all<PhotoMetaRow>();
  return res.results.map((p) => ({ id: p.id, size: p.size, createdAt: p.created_at }));
}

/** 單位目前的狀態（沒有這個單位 = null） */
export async function unitStatus(db: D1Database, projectId: string, unitId: string): Promise<'draft' | 'published' | null> {
  const row = await db
    .prepare('SELECT status FROM result_units WHERE project_id = ?1 AND unit_id = ?2')
    .bind(projectId, unitId)
    .first<{ status: 'draft' | 'published' }>();
  return row?.status ?? null;
}

/** 決賽單位對應的預賽已公布（不是決賽、沒有預賽 = false） */
async function heatPublishedFor(db: D1Database, projectId: string, unitId: string): Promise<boolean> {
  const p = parseUnitId(unitId);
  if (!p || p.round !== 'final') return false;
  return (await unitStatus(db, projectId, `${p.grade}-${p.item}-${p.gender}-heat`)) === 'published';
}

/**
 * 這個草稿單位的變動一般人也要知道（推送時不標 draft）：
 * 預賽已公布、道次也已公布的決賽，組道會出現在 finalLanes（道次還沒公布時改道次、抽籤，一般人看不到，不必通知）。
 */
export async function draftAffectsPublic(db: D1Database, projectId: string, unitId: string): Promise<boolean> {
  const row = await db
    .prepare('SELECT lanes_published_at FROM result_units WHERE project_id = ?1 AND unit_id = ?2')
    .bind(projectId, unitId)
    .first<{ lanes_published_at: number | null }>();
  if (!row?.lanes_published_at) return false;
  return heatPublishedFor(db, projectId, unitId);
}

export type PublishFinalLanesResult =
  | { ok: true; unit: ResultUnit; affectsPublic: boolean }
  /** 不是決賽單位 */
  | { ok: false; error: 'not_final' }
  /** 雲端還沒有這個決賽單位（先抽籤、儲存，才能公布道次） */
  | { ok: false; error: 'not_found' };

/**
 * 公布／取消公布決賽道次（管理者）：只改這個決賽單位的 lanes_published_at（成績、版本 updatedAt 都不動），
 * 舊內容存進 result_log。已經是這個狀態就不寫入（公布時間不變）。
 * D1 寫入：result_units 1 列 + result_log 1 列（含索引 idx_result_log_unit 約 2 列），共約 3 列；已是這個狀態 = 0 列。
 * affectsPublic：決賽成績還沒公布、預賽已公布（finalLanes 會因此改變，一般人要重新讀取）。
 */
export async function publishFinalLanes(
  db: D1Database,
  projectId: string,
  unitId: string,
  published: boolean,
): Promise<PublishFinalLanesResult> {
  if (parseUnitId(unitId)?.round !== 'final') return { ok: false, error: 'not_final' };
  const prev = await readUnitRow(db, projectId, unitId);
  if (!prev) return { ok: false, error: 'not_found' };
  if (Boolean(prev.lanes_published_at) !== published) {
    const now = Date.now();
    await db.batch([
      logStatement(db, projectId, unitId, 'admin', prev, now),
      db
        .prepare('UPDATE result_units SET lanes_published_at = ?3 WHERE project_id = ?1 AND unit_id = ?2')
        .bind(projectId, unitId, published ? now : null),
    ]);
  }
  const row = await readUnitRow(db, projectId, unitId);
  return {
    ok: true,
    unit: toUnit(row!, await readUnitPhotos(db, projectId, unitId)),
    affectsPublic: row!.status !== 'published' && (await heatPublishedFor(db, projectId, unitId)),
  };
}

const logStatement = (db: D1Database, projectId: string, unitId: string, by: ResultWriter, prev: UnitRow, now: number) =>
  db
    .prepare('INSERT INTO result_log (project_id, unit_id, at, "by", previous) VALUES (?1, ?2, ?3, ?4, ?5)')
    .bind(projectId, unitId, now, by, logJson(prev));

/**
 * 存檔時裝置看到的版本（X-Base-Version 標頭）：
 *   undefined = 沒帶（舊版前端，不檢查）；'none' = 裝置看到的是「還沒有這個單位」；數字 = 單位的 updatedAt。
 */
export type UnitBaseVersion = number | 'none' | undefined;

/** 解析 X-Base-Version；格式不對 = 'invalid' */
export function parseUnitBaseVersion(raw: string | null): UnitBaseVersion | 'invalid' {
  if (raw === null || raw.trim() === '') return undefined;
  const s = raw.trim();
  if (s === 'none') return 'none';
  return /^\d{1,16}$/.test(s) ? Number(s) : 'invalid';
}

export type WriteUnitResult =
  | { ok: true; unit: ResultUnit }
  /** 版本不同（別人剛存過）；unit = 雲端目前的單位（null = 雲端沒有這個單位） */
  | { ok: false; error: 'conflict'; unit: ResultUnit | null }
  /** 已公布，只有管理者能改 */
  | { ok: false; error: 'published' };

/**
 * 寫入一個單位的成績（整份取代 rows）；舊內容先存進 result_log。
 * 公布狀態不變；body 沒帶 qualifyN／ruleId 時保留原值。
 * 版本檢查（base）與「已公布只有管理者能改」都寫在同一個 SQL 的條件裡（原子），
 * 不會發生「剛檢查完、別人就存檔／公布」的空檔；條件不符時 changes = 0，什麼都不寫（log 也不寫）。
 * 新的 updatedAt 一定比舊的大（同一毫秒存兩次也分得出版本）。
 */
export async function writeUnit(
  db: D1Database,
  projectId: string,
  unitId: string,
  body: ResultPutBody,
  by: ResultWriter,
  base?: UnitBaseVersion,
): Promise<WriteUnitResult> {
  const now = Date.now();
  const prev = await readUnitRow(db, projectId, unitId);
  const current = async (): Promise<ResultUnit | null> => {
    const row = await readUnitRow(db, projectId, unitId);
    return row ? toUnit(row, await readUnitPhotos(db, projectId, unitId)) : null;
  };
  // 先用剛讀到的內容快速判斷（省一次寫入）；真正的保證在下面 SQL 的條件
  if (base !== undefined && (base === 'none' ? prev !== null : prev?.updated_at !== base)) {
    return { ok: false, error: 'conflict', unit: await current() };
  }
  if (prev && prev.status === 'published' && by !== 'admin') return { ok: false, error: 'published' };

  const qualifyN = body.qualifyN !== undefined ? body.qualifyN : (prev?.qualify_n ?? null);
  const ruleId = body.ruleId !== undefined ? body.ruleId : (prev?.rule_id ?? null);
  // ?8 = 版本（數字；沒帶或 'none' = NULL）；?9 = 1 表示裝置看到的是「還沒有這個單位」
  const baseNum = typeof base === 'number' ? base : null;
  const expectAbsent = base === 'none' ? 1 : 0;
  // 已存在的單位可以寫入的條件：版本相同（有帶的話）、未公布或管理者
  const canUpdate = `?9 = 0 AND (?8 IS NULL OR u.updated_at = ?8) AND (u.status = 'draft' OR ?7 = 'admin')`;
  const stmts: D1PreparedStatement[] = [];
  if (prev) {
    stmts.push(
      db
        .prepare(
          `INSERT INTO result_log (project_id, unit_id, at, "by", previous)
           SELECT ?1, ?2, ?6, ?7, ?5 FROM result_units u
           WHERE u.project_id = ?1 AND u.unit_id = ?2 AND ${canUpdate}`,
        )
        .bind(projectId, unitId, null, null, logJson(prev), now, by, baseNum, expectAbsent),
    );
  }
  stmts.push(
    db
      .prepare(
        // 帶了數字版本、但雲端沒有這個單位（例如被清除了）→ SELECT 沒有列 → 不新增（衝突）
        `INSERT INTO result_units (project_id, unit_id, status, rule_id, qualify_n, "rows", updated_at, updated_by, published_at)
         SELECT ?1, ?2, 'draft', ?3, ?4, ?5, ?6, ?7, NULL
         WHERE ?8 IS NULL OR EXISTS (SELECT 1 FROM result_units WHERE project_id = ?1 AND unit_id = ?2)
         ON CONFLICT (project_id, unit_id) DO UPDATE SET
           rule_id = excluded.rule_id, qualify_n = excluded.qualify_n, "rows" = excluded."rows",
           updated_at = MAX(excluded.updated_at, result_units.updated_at + 1), updated_by = excluded.updated_by
         WHERE ${canUpdate.replace(/u\./g, 'result_units.')}`,
      )
      .bind(projectId, unitId, ruleId, qualifyN, JSON.stringify(body.rows), now, by, baseNum, expectAbsent),
  );
  const res = await db.batch(stmts);
  const changes = res[res.length - 1].meta.changes ?? 0;
  const unit = await current();
  if (changes > 0) return { ok: true, unit: unit! };
  // 沒寫進去：看是被公布了，還是版本不同
  if (unit && unit.status === 'published' && by !== 'admin') return { ok: false, error: 'published' };
  return { ok: false, error: 'conflict', unit };
}

/** 公布／取消公布（管理者）；還沒有這個單位時建立空的單位，舊內容存進 result_log */
export async function publishUnit(db: D1Database, projectId: string, unitId: string, published: boolean): Promise<ResultUnit> {
  const now = Date.now();
  const prev = await readUnitRow(db, projectId, unitId);
  const status = published ? 'published' : 'draft';
  const stmts: D1PreparedStatement[] = [];
  if (prev) {
    stmts.push(logStatement(db, projectId, unitId, 'admin', prev, now));
    // 已經是這個狀態就不改公布時間
    if (prev.status !== status) {
      stmts.push(
        db
          .prepare('UPDATE result_units SET status = ?3, published_at = ?4 WHERE project_id = ?1 AND unit_id = ?2')
          .bind(projectId, unitId, status, published ? now : null),
      );
    }
  } else {
    stmts.push(
      db
        .prepare(
          `INSERT INTO result_units (project_id, unit_id, status, rule_id, qualify_n, "rows", updated_at, updated_by, published_at)
           VALUES (?1, ?2, ?3, NULL, NULL, '[]', ?4, 'admin', ?5)`,
        )
        .bind(projectId, unitId, status, now, published ? now : null),
    );
  }
  await db.batch(stmts);
  const row = await readUnitRow(db, projectId, unitId);
  return toUnit(row!, await readUnitPhotos(db, projectId, unitId));
}

// ---- 照片 ----

/** 新增照片；還沒有這個單位時先建立空的草稿單位（照片才看得到） */
export async function addPhoto(
  db: D1Database,
  projectId: string,
  unitId: string,
  mime: string,
  data: ArrayBuffer,
  by: ResultWriter,
): Promise<{ id: string; unitUpdatedAt: number } | { error: 'too_many' }> {
  const count = await db
    .prepare('SELECT COUNT(*) AS n FROM result_photos WHERE project_id = ?1 AND unit_id = ?2')
    .bind(projectId, unitId)
    .first<{ n: number }>();
  if ((count?.n ?? 0) >= MAX_PHOTOS_PER_UNIT) return { error: 'too_many' };
  const id = crypto.randomUUID();
  const now = Date.now();
  await db.batch([
    db
      .prepare(
        `INSERT OR IGNORE INTO result_units (project_id, unit_id, status, rule_id, qualify_n, "rows", updated_at, updated_by, published_at)
         VALUES (?1, ?2, 'draft', NULL, NULL, '[]', ?3, ?4, NULL)`,
      )
      .bind(projectId, unitId, now, by),
    db
      .prepare('INSERT INTO result_photos (project_id, id, unit_id, mime, data, size, created_at) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7)')
      .bind(projectId, id, unitId, mime, data, data.byteLength, now),
  ]);
  // 單位的版本（剛建立的空單位也有版本；前端存成績時要帶這個版本）
  const row = await db
    .prepare('SELECT updated_at FROM result_units WHERE project_id = ?1 AND unit_id = ?2')
    .bind(projectId, unitId)
    .first<{ updated_at: number }>();
  return { id, unitUpdatedAt: row?.updated_at ?? now };
}

export interface PhotoInfo {
  unitId: string;
  mime: string;
  /** 單位的公布狀態（單位不存在 = draft） */
  status: 'draft' | 'published';
}

/** 照片的資訊（不含內容），給權限檢查用 */
export async function readPhotoInfo(db: D1Database, projectId: string, photoId: string): Promise<PhotoInfo | null> {
  const row = await db
    .prepare(
      `SELECT p.unit_id, p.mime, u.status FROM result_photos p
       LEFT JOIN result_units u ON u.project_id = p.project_id AND u.unit_id = p.unit_id
       WHERE p.project_id = ?1 AND p.id = ?2`,
    )
    .bind(projectId, photoId)
    .first<{ unit_id: string; mime: string; status: 'draft' | 'published' | null }>();
  return row ? { unitId: row.unit_id, mime: row.mime, status: row.status ?? 'draft' } : null;
}

/** 照片內容與公布狀態 */
export async function readPhoto(db: D1Database, projectId: string, photoId: string): Promise<(PhotoInfo & { data: Uint8Array }) | null> {
  const row = await db
    .prepare(
      `SELECT p.unit_id, p.mime, p.data, u.status FROM result_photos p
       LEFT JOIN result_units u ON u.project_id = p.project_id AND u.unit_id = p.unit_id
       WHERE p.project_id = ?1 AND p.id = ?2`,
    )
    .bind(projectId, photoId)
    .first<{ unit_id: string; mime: string; data: ArrayBuffer | number[]; status: 'draft' | 'published' | null }>();
  if (!row) return null;
  // D1 的 BLOB 依版本可能是 ArrayBuffer 或數字陣列
  const data = row.data instanceof ArrayBuffer ? new Uint8Array(row.data) : Uint8Array.from(row.data);
  return { unitId: row.unit_id, mime: row.mime, status: row.status ?? 'draft', data };
}

export async function deletePhoto(db: D1Database, projectId: string, photoId: string): Promise<boolean> {
  const res = await db.prepare('DELETE FROM result_photos WHERE project_id = ?1 AND id = ?2').bind(projectId, photoId).run();
  return (res.meta.changes ?? 0) > 0;
}

// ---- 記錄組密碼（存 SHA-256(`{projectId}:{密碼}`) 的 hex） ----

export async function hashRecordPassword(projectId: string, password: string): Promise<string> {
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(`${projectId}:${password}`));
  return [...new Uint8Array(digest)].map((b) => b.toString(16).padStart(2, '0')).join('');
}

export async function getRecordPasswordMeta(db: D1Database, projectId: string): Promise<{ set: boolean; updatedAt: number | null }> {
  const row = await db
    .prepare('SELECT updated_at FROM project_secrets WHERE project_id = ?1 AND name = ?2')
    .bind(projectId, RECORD_PASSWORD)
    .first<{ updated_at: number }>();
  return { set: Boolean(row), updatedAt: row?.updated_at ?? null };
}

/** 設定記錄組密碼；null = 停用 */
export async function setRecordPassword(db: D1Database, projectId: string, password: string | null): Promise<void> {
  if (password === null) {
    await db.prepare('DELETE FROM project_secrets WHERE project_id = ?1 AND name = ?2').bind(projectId, RECORD_PASSWORD).run();
    return;
  }
  await db
    .prepare(
      `INSERT INTO project_secrets (project_id, name, value, updated_at) VALUES (?1, ?2, ?3, ?4)
       ON CONFLICT (project_id, name) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at`,
    )
    .bind(projectId, RECORD_PASSWORD, await hashRecordPassword(projectId, password), Date.now())
    .run();
}

/** 記錄組密碼是否正確（沒設定密碼 = 一律不對） */
export async function checkRecordPassword(db: D1Database, projectId: string, given: string): Promise<boolean> {
  if (!given) return false;
  const row = await db
    .prepare('SELECT value FROM project_secrets WHERE project_id = ?1 AND name = ?2')
    .bind(projectId, RECORD_PASSWORD)
    .first<{ value: string }>();
  if (!row) return false;
  if (safeEqual(await hashRecordPassword(projectId, given), row.value)) return true;
  // 練習場的密碼是從正式專案複製過去的（用正式專案代碼算的），記錄組用同一個密碼就能登入
  return isPracticeId(projectId) && safeEqual(await hashRecordPassword(officialIdOf(projectId), given), row.value);
}

/** 網址裡的單位編號（已解碼並檢查格式）；不合法 = null */
export function unitIdFromPath(raw: string): { unitId: string; grade: number } | null {
  let unitId: string;
  try {
    unitId = decodeURIComponent(raw);
  } catch {
    return null;
  }
  const parsed = parseUnitId(unitId);
  return parsed ? { unitId, grade: parsed.grade } : null;
}
