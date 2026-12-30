// 選手名單的讀寫（資料表見 migrations/0007_roster.sql）
// 匯入一律「依班級整份取代」，被取代的舊名單存進 roster_imports，可以復原上一次匯入。
import { z } from 'zod';
import { readDataVersion, VersionCache } from './versionCache.ts';
import { compareEntries, ITEM_NAMES, MAX_SLOTS, RELAY_ITEM, type RosterEntry } from '../shared/roster.ts';

interface EntryRow {
  id: string;
  class_code: string;
  grade: number;
  item: string;
  gender: '男' | '女';
  slot: number;
  reserve: number;
  seat: string | null;
  name: string;
  imported_at: number;
}

interface ImportRow {
  id: number;
  created_at: number;
  classes: string;
  entry_count: number;
  previous: string;
}

export interface RosterImportMeta {
  id: number;
  createdAt: number;
  classes: string[];
  entryCount: number;
}

export interface RosterResponse {
  entries: RosterEntry[];
  /** 最近一次匯入的時間（沒有名單 = null） */
  importedAt: number | null;
  /** 最近一次匯入（管理者才有，用來復原） */
  lastImport?: RosterImportMeta | null;
}

const toEntry = (r: EntryRow): RosterEntry => ({
  id: r.id,
  classCode: r.class_code,
  grade: r.grade,
  item: r.item,
  gender: r.gender,
  slot: r.slot,
  reserve: Boolean(r.reserve),
  seat: r.seat,
  name: r.name,
});

const CLASS_RE = /^[1-6]\d{2}$/;

export const rosterEntrySchema = z.object({
  id: z.string().max(80),
  classCode: z.string().regex(CLASS_RE),
  grade: z.number().int().min(1).max(6),
  item: z.enum([...ITEM_NAMES] as [string, ...string[]]),
  gender: z.enum(['男', '女']),
  slot: z.number().int().min(1).max(MAX_SLOTS),
  reserve: z.boolean(),
  seat: z.string().max(4).nullable(),
  name: z.string().max(40),
});

export const rosterPutSchema = z
  .object({
    classes: z.array(z.string().regex(CLASS_RE)).max(200),
    entries: z.array(rosterEntrySchema).max(5000),
  })
  .superRefine((body, ctx) => {
    const classes = new Set(body.classes);
    const ids = new Set<string>();
    for (const [i, e] of body.entries.entries()) {
      const expected = `${e.classCode}-${e.item}-${e.gender}-${e.slot}`;
      if (e.id !== expected) ctx.addIssue({ code: 'custom', path: ['entries', i, 'id'], message: `應為 ${expected}` });
      if (!classes.has(e.classCode)) ctx.addIssue({ code: 'custom', path: ['entries', i, 'classCode'], message: '班級不在 classes 裡' });
      if (Number(e.classCode[0]) !== e.grade) ctx.addIssue({ code: 'custom', path: ['entries', i, 'grade'], message: '年級和班級不符' });
      if (e.reserve && e.item !== RELAY_ITEM) ctx.addIssue({ code: 'custom', path: ['entries', i, 'reserve'], message: '只有接力有候補' });
      if (ids.has(e.id)) ctx.addIssue({ code: 'custom', path: ['entries', i, 'id'], message: '重複' });
      ids.add(e.id);
    }
  });

export async function readRoster(db: D1Database, projectId: string, admin: boolean): Promise<RosterResponse> {
  const [entries, last] = await db.batch([
    db.prepare('SELECT * FROM roster_entries WHERE project_id = ?1').bind(projectId),
    db.prepare('SELECT id, created_at, classes, entry_count FROM roster_imports WHERE project_id = ?1 ORDER BY id DESC LIMIT 1').bind(projectId),
  ]);
  const rows = entries.results as unknown as EntryRow[];
  const lastRow = (last.results as unknown as ImportRow[])[0];
  return {
    entries: rows.map(toEntry).sort(compareEntries),
    importedAt: rows.length ? Math.max(...rows.map((r) => r.imported_at)) : null,
    ...(admin
      ? {
          lastImport: lastRow
            ? { id: lastRow.id, createdAt: lastRow.created_at, classes: JSON.parse(lastRow.classes), entryCount: lastRow.entry_count }
            : null,
        }
      : {}),
  };
}

const rosterCache = new VersionCache<RosterResponse>();

/** 名單（全名、含匯入紀錄）：版本號沒變就用 Worker 暫存。呼叫的人要自己遮名、拿掉 lastImport */
export const readRosterCached = (db: D1Database, projectId: string, version: number): Promise<RosterResponse> =>
  rosterCache.get(projectId, version, () => readRoster(db, projectId, true));

/** 目前的名單版本號 */
export const readRosterVersion = (db: D1Database, projectId: string) => readDataVersion(db, projectId, 'roster');

// D1 每個語句最多 100 個參數：每列 11 個，一次插入 9 列
const COLS = 11;
const ROWS_PER_INSERT = Math.floor(100 / COLS);

function insertStatements(db: D1Database, projectId: string, entries: RosterEntry[], now: number): D1PreparedStatement[] {
  const out: D1PreparedStatement[] = [];
  for (let i = 0; i < entries.length; i += ROWS_PER_INSERT) {
    const chunk = entries.slice(i, i + ROWS_PER_INSERT);
    const values = chunk.map((_, j) => `(${Array.from({ length: COLS }, (__, k) => `?${j * COLS + k + 1}`).join(', ')})`).join(', ');
    const params = chunk.flatMap((e) => [
      projectId, e.id, e.classCode, e.grade, e.item, e.gender, e.slot, e.reserve ? 1 : 0, e.seat, e.name, now,
    ]);
    out.push(
      db
        .prepare(
          `INSERT INTO roster_entries (project_id, id, class_code, grade, item, gender, slot, reserve, seat, name, imported_at) VALUES ${values}`,
        )
        .bind(...params),
    );
  }
  return out;
}

/** 班級清單 → SQL 的 IN (...)（班級已驗證過是三碼數字） */
const classIn = (classes: string[]) => classes.map((c) => `'${c}'`).join(', ');

/** 依班級整份取代；被取代的舊名單存進 roster_imports */
export async function replaceRoster(
  db: D1Database,
  projectId: string,
  classes: string[],
  entries: RosterEntry[],
): Promise<{ importId: number; replaced: number; inserted: number }> {
  const now = Date.now();
  if (classes.length === 0) return { importId: 0, replaced: 0, inserted: 0 };
  const prev = await db
    .prepare(`SELECT * FROM roster_entries WHERE project_id = ?1 AND class_code IN (${classIn(classes)})`)
    .bind(projectId)
    .all<EntryRow>();
  const previous = prev.results.map(toEntry);
  const results = await db.batch([
    db
      .prepare('INSERT INTO roster_imports (project_id, created_at, classes, entry_count, previous) VALUES (?1, ?2, ?3, ?4, ?5) RETURNING id')
      .bind(projectId, now, JSON.stringify(classes), entries.length, JSON.stringify(previous)),
    db.prepare(`DELETE FROM roster_entries WHERE project_id = ?1 AND class_code IN (${classIn(classes)})`).bind(projectId),
    ...insertStatements(db, projectId, entries, now),
  ]);
  const importId = (results[0].results as { id: number }[])[0]?.id ?? 0;
  return { importId, replaced: previous.length, inserted: entries.length };
}

/** 復原最近一次匯入：那幾班換回匯入前的名單 */
export async function undoLastImport(db: D1Database, projectId: string): Promise<{ restored: number; classes: string[] } | null> {
  const last = await db
    .prepare('SELECT * FROM roster_imports WHERE project_id = ?1 ORDER BY id DESC LIMIT 1')
    .bind(projectId)
    .first<ImportRow>();
  if (!last) return null;
  const classes = (JSON.parse(last.classes) as string[]).filter((c) => CLASS_RE.test(c));
  const previous = JSON.parse(last.previous) as RosterEntry[];
  const stmts: D1PreparedStatement[] = [];
  if (classes.length) {
    stmts.push(db.prepare(`DELETE FROM roster_entries WHERE project_id = ?1 AND class_code IN (${classIn(classes)})`).bind(projectId));
  }
  stmts.push(...insertStatements(db, projectId, previous, Date.now()));
  stmts.push(db.prepare('DELETE FROM roster_imports WHERE id = ?1').bind(last.id));
  await db.batch(stmts);
  return { restored: previous.length, classes };
}

/** 專案設定裡的姓名顯示方式（settings_extra.rosterNameMode） */
export async function readNameMode(db: D1Database, projectId: string): Promise<unknown> {
  const row = await db.prepare('SELECT settings_extra FROM projects WHERE id = ?1').bind(projectId).first<{ settings_extra: string | null }>();
  if (!row?.settings_extra) return undefined;
  try {
    return (JSON.parse(row.settings_extra) as { rosterNameMode?: unknown }).rosterNameMode;
  } catch {
    return undefined;
  }
}

// ---- 從 Google 試算表讀 CSV ----

/** 只接受 Google 試算表網址，轉成 CSV 匯出網址（避免伺服器被拿去讀任意網址） */
export function googleSheetCsvUrl(input: string): string | null {
  let url: URL;
  try {
    url = new URL(input.trim());
  } catch {
    return null;
  }
  if (url.protocol !== 'https:' || url.hostname !== 'docs.google.com') return null;
  const m = url.pathname.match(/^\/spreadsheets\/d\/([A-Za-z0-9_-]{20,})/);
  if (!m) return null;
  const gid = (url.hash.match(/gid=(\d+)/) ?? url.search.match(/gid=(\d+)/))?.[1];
  return `https://docs.google.com/spreadsheets/d/${m[1]}/export?format=csv${gid ? `&gid=${gid}` : ''}`;
}
