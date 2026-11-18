// 抽籤分組的讀寫（資料表見 migrations/0008_draws.sql）
// 儲存一律「依年級整份取代」，被取代的舊結果存進 draw_saves，可以復原上一次儲存。
import { z } from 'zod';
import { DRAW_CODE_RE, gradeOfDrawId, isDrawId } from '../shared/draw.ts';

export interface DrawSaveMeta {
  id: number;
  grade: number;
  createdAt: number;
}

export interface DrawsResponse {
  /** id → 「組-道」 */
  codes: Record<string, string>;
  updatedAt: number | null;
  /** 最近一次儲存（管理者才有，用來復原） */
  lastSave?: DrawSaveMeta | null;
}

export const drawsPutSchema = z
  .object({
    grade: z.number().int().min(1).max(6),
    codes: z.record(z.string().max(40), z.string().regex(DRAW_CODE_RE)),
  })
  .superRefine((body, ctx) => {
    const ids = Object.keys(body.codes);
    if (ids.length > 2000) ctx.addIssue({ code: 'custom', path: ['codes'], message: '太多格' });
    for (const id of ids) {
      if (!isDrawId(id)) ctx.addIssue({ code: 'custom', path: ['codes', id], message: '格子編號不對' });
      else if (gradeOfDrawId(id) !== body.grade) ctx.addIssue({ code: 'custom', path: ['codes', id], message: '不是這個年級' });
    }
  });

interface CodeRow {
  id: string;
  code: string;
  updated_at: number;
}

export async function readDraws(db: D1Database, projectId: string, admin: boolean): Promise<DrawsResponse> {
  const [rows, last] = await db.batch([
    db.prepare('SELECT id, code, updated_at FROM draw_codes WHERE project_id = ?1').bind(projectId),
    db.prepare('SELECT id, grade, created_at FROM draw_saves WHERE project_id = ?1 ORDER BY id DESC LIMIT 1').bind(projectId),
  ]);
  const list = rows.results as unknown as CodeRow[];
  const lastRow = (last.results as unknown as { id: number; grade: number; created_at: number }[])[0];
  return {
    codes: Object.fromEntries(list.map((r) => [r.id, r.code])),
    updatedAt: list.length ? Math.max(...list.map((r) => r.updated_at)) : null,
    ...(admin ? { lastSave: lastRow ? { id: lastRow.id, grade: lastRow.grade, createdAt: lastRow.created_at } : null } : {}),
  };
}

// D1 每個語句最多 100 個參數：每列 5 個，一次插入 20 列
const COLS = 5;
const ROWS_PER_INSERT = Math.floor(100 / COLS);

function insertStatements(db: D1Database, projectId: string, codes: Record<string, string>, now: number): D1PreparedStatement[] {
  const rows = Object.entries(codes);
  const out: D1PreparedStatement[] = [];
  for (let i = 0; i < rows.length; i += ROWS_PER_INSERT) {
    const chunk = rows.slice(i, i + ROWS_PER_INSERT);
    const values = chunk.map((_, j) => `(${Array.from({ length: COLS }, (__, k) => `?${j * COLS + k + 1}`).join(', ')})`).join(', ');
    const params = chunk.flatMap(([id, code]) => [projectId, id, gradeOfDrawId(id), code, now]);
    out.push(db.prepare(`INSERT INTO draw_codes (project_id, id, grade, code, updated_at) VALUES ${values}`).bind(...params));
  }
  return out;
}

/** 一個年級整份取代；舊的存進 draw_saves */
export async function replaceDraws(
  db: D1Database,
  projectId: string,
  grade: number,
  codes: Record<string, string>,
): Promise<{ saved: number; replaced: number }> {
  const now = Date.now();
  const prev = await db.prepare('SELECT id, code FROM draw_codes WHERE project_id = ?1 AND grade = ?2').bind(projectId, grade).all<CodeRow>();
  const previous = Object.fromEntries(prev.results.map((r) => [r.id, r.code]));
  await db.batch([
    db
      .prepare('INSERT INTO draw_saves (project_id, grade, created_at, previous) VALUES (?1, ?2, ?3, ?4)')
      .bind(projectId, grade, now, JSON.stringify(previous)),
    db.prepare('DELETE FROM draw_codes WHERE project_id = ?1 AND grade = ?2').bind(projectId, grade),
    ...insertStatements(db, projectId, codes, now),
  ]);
  return { saved: Object.keys(codes).length, replaced: prev.results.length };
}

/** 復原最近一次儲存：那個年級換回儲存前的結果 */
export async function undoLastDrawSave(db: D1Database, projectId: string): Promise<{ grade: number; restored: number } | null> {
  const last = await db
    .prepare('SELECT id, grade, previous FROM draw_saves WHERE project_id = ?1 ORDER BY id DESC LIMIT 1')
    .bind(projectId)
    .first<{ id: number; grade: number; previous: string }>();
  if (!last) return null;
  const previous = Object.fromEntries(
    Object.entries(JSON.parse(last.previous) as Record<string, string>).filter(
      ([id, code]) => isDrawId(id) && gradeOfDrawId(id) === last.grade && DRAW_CODE_RE.test(code),
    ),
  );
  await db.batch([
    db.prepare('DELETE FROM draw_codes WHERE project_id = ?1 AND grade = ?2').bind(projectId, last.grade),
    ...insertStatements(db, projectId, previous, Date.now()),
    db.prepare('DELETE FROM draw_saves WHERE id = ?1').bind(last.id),
  ]);
  return { grade: last.grade, restored: Object.keys(previous).length };
}
