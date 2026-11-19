// 成績登錄的讀寫（資料表見 migrations/0009_results.sql；設計見 docs/results.md）
// 每次寫入（含公布）前，舊內容整份存進 result_log，不讓資料無聲消失。
import { z } from 'zod';
import { MAX_RESULT_ROWS, parseUnitId, type ResultPhoto, type ResultRow, type ResultUnit } from '../shared/resultTypes.ts';
import { isPracticeId, officialIdOf } from '../shared/practice.ts';

export type ResultWriter = 'record' | 'admin';

/** 一個單位最多幾張照片 */
export const MAX_PHOTOS_PER_UNIT = 20;

/** 紀錄組密碼在 project_secrets 的名稱 */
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

export const recordPasswordPutSchema = z.object({ password: z.string().min(4).max(64).nullable() });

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
});

/** 存進 result_log 的舊內容（不含照片） */
const logJson = (r: UnitRow) => JSON.stringify({ ...toUnit(r, []), photos: undefined });

const UNIT_COLS = 'unit_id, status, rule_id, qualify_n, "rows" AS rows, updated_at, updated_by, published_at';

/** 全部單位；includeDrafts = false 時只有已公布的（照片也只列已公布單位的） */
export async function readResults(db: D1Database, projectId: string, includeDrafts: boolean): Promise<{ units: ResultUnit[] }> {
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
  return {
    units: (units.results as unknown as UnitRow[])
      .filter((u) => includeDrafts || u.status === 'published')
      .map((u) => toUnit(u, byUnit.get(u.unit_id) ?? [])),
  };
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

const logStatement = (db: D1Database, projectId: string, unitId: string, by: ResultWriter, prev: UnitRow, now: number) =>
  db
    .prepare('INSERT INTO result_log (project_id, unit_id, at, "by", previous) VALUES (?1, ?2, ?3, ?4, ?5)')
    .bind(projectId, unitId, now, by, logJson(prev));

/**
 * 寫入一個單位的成績（整份取代 rows）；舊內容先存進 result_log。
 * 公布狀態不變；body 沒帶 qualifyN／ruleId 時保留原值。權限（已公布只有管理者能改）由呼叫端檢查。
 */
export async function writeUnit(db: D1Database, projectId: string, unitId: string, body: ResultPutBody, by: ResultWriter): Promise<ResultUnit> {
  const now = Date.now();
  const prev = await readUnitRow(db, projectId, unitId);
  const qualifyN = body.qualifyN !== undefined ? body.qualifyN : (prev?.qualify_n ?? null);
  const ruleId = body.ruleId !== undefined ? body.ruleId : (prev?.rule_id ?? null);
  const stmts: D1PreparedStatement[] = [];
  if (prev) stmts.push(logStatement(db, projectId, unitId, by, prev, now));
  stmts.push(
    db
      .prepare(
        `INSERT INTO result_units (project_id, unit_id, status, rule_id, qualify_n, "rows", updated_at, updated_by, published_at)
         VALUES (?1, ?2, 'draft', ?3, ?4, ?5, ?6, ?7, NULL)
         ON CONFLICT (project_id, unit_id) DO UPDATE SET
           rule_id = excluded.rule_id, qualify_n = excluded.qualify_n, "rows" = excluded."rows",
           updated_at = excluded.updated_at, updated_by = excluded.updated_by`,
      )
      .bind(projectId, unitId, ruleId, qualifyN, JSON.stringify(body.rows), now, by),
  );
  await db.batch(stmts);
  const row = await readUnitRow(db, projectId, unitId);
  return toUnit(row!, await readUnitPhotos(db, projectId, unitId));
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
): Promise<{ id: string } | { error: 'too_many' }> {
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
  return { id };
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

// ---- 紀錄組密碼（存 SHA-256(`{projectId}:{密碼}`) 的 hex） ----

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

/** 設定紀錄組密碼；null = 停用 */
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

/** 紀錄組密碼是否正確（沒設定密碼 = 一律不對） */
export async function checkRecordPassword(db: D1Database, projectId: string, given: string): Promise<boolean> {
  if (!given) return false;
  const row = await db
    .prepare('SELECT value FROM project_secrets WHERE project_id = ?1 AND name = ?2')
    .bind(projectId, RECORD_PASSWORD)
    .first<{ value: string }>();
  if (!row) return false;
  if (safeEqual(await hashRecordPassword(projectId, given), row.value)) return true;
  // 練習場的密碼是從正式專案複製過去的（用正式專案代碼算的），紀錄組用同一個密碼就能登入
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
