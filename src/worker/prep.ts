// 後台「賽前準備」的各組待辦與組別密碼（資料表見 migrations/0015_prep_todos.sql；規則見 src/shared/prepTodos.ts）
// 待辦一項一列，每個動作只改一列（不會蓋掉別組同時打的勾）；權限檢查寫在 SQL 的 WHERE 裡，同一句完成。
// 組別密碼存在 project_secrets（name = prep_group:<組別 id>，值 = SHA-256(`{專案}:prep:{組別}:{密碼}`)），和記錄組密碼同一張表。
// P6：記錄組（id = record）的組別密碼就是記錄組密碼（record_password）：設定時寫記錄組密碼，兩種登入方式都通。
import { isPracticeId, officialIdOf } from '../shared/practice.ts';
import {
  ADMIN_ACTOR,
  NOT_OWN_GROUP,
  NOT_OWN_ITEM,
  PREP_TODOS_MAX,
  prepGroupsFrom,
  RECORD_GROUP_ID,
  type PrepActor,
  type PrepGroup,
  type PrepOp,
  type PrepTodo,
} from '../shared/prepTodos.ts';
import { checkRecordPassword, getRecordPasswordMeta, safeEqual, setRecordPassword } from './results.ts';
import type { StaffConfig } from '../shared/staffJobs.ts';

const SECRET_PREFIX = 'prep_group:';

// ---- 組別 ----

/** 分工用的兩個設定（組別、改過的分工）；只讀設定的兩個欄位，不讀整份賽程 */
export async function readStaffConfig(db: D1Database, projectId: string): Promise<StaffConfig> {
  const row = await db
    .prepare("SELECT json_extract(settings_extra, '$.prepGroups') AS g, json_extract(settings_extra, '$.staffJobs') AS j FROM projects WHERE id = ?1")
    .bind(projectId)
    .first<{ g: string | null; j: string | null }>();
  const parse = (v: string | null | undefined): unknown => {
    if (v === null || v === undefined) return undefined;
    try {
      return typeof v === 'string' ? JSON.parse(v) : v;
    } catch {
      return undefined;
    }
  };
  return { prepGroups: parse(row?.g), staffJobs: parse(row?.j) };
}

/** 專案設定裡的組別（沒設定過 = 預設的組別） */
export async function readPrepGroups(db: D1Database, projectId: string): Promise<PrepGroup[]> {
  return prepGroupsFrom((await readStaffConfig(db, projectId)).prepGroups);
}

// ---- 組別密碼 ----

async function hashPrepPassword(projectId: string, groupId: string, password: string): Promise<string> {
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(`${projectId}:prep:${groupId}:${password}`));
  return [...new Uint8Array(digest)].map((b) => b.toString(16).padStart(2, '0')).join('');
}

/** 每一組是否設定了密碼（管理者看） */
export async function getPrepPasswordMeta(db: D1Database, projectId: string): Promise<Record<string, { set: true; updatedAt: number }>> {
  const rows = await db
    .prepare('SELECT name, updated_at FROM project_secrets WHERE project_id = ?1 AND name LIKE ?2')
    .bind(projectId, `${SECRET_PREFIX}%`)
    .all<{ name: string; updated_at: number }>();
  const out: Record<string, { set: true; updatedAt: number }> = Object.fromEntries(
    rows.results.map((r) => [r.name.slice(SECRET_PREFIX.length), { set: true as const, updatedAt: r.updated_at }]),
  );
  // 記錄組：記錄組密碼
  const record = await getRecordPasswordMeta(db, projectId);
  if (record.set) out[RECORD_GROUP_ID] = { set: true, updatedAt: record.updatedAt ?? 0 };
  return out;
}

/** 設定某一組的密碼；null = 停用 */
export async function setPrepPassword(db: D1Database, projectId: string, groupId: string, password: string | null): Promise<void> {
  const name = SECRET_PREFIX + groupId;
  if (groupId === RECORD_GROUP_ID) {
    // 記錄組：寫記錄組密碼；以前另外設過的組別密碼一起清掉（只留一個）
    await setRecordPassword(db, projectId, password);
    await db.prepare('DELETE FROM project_secrets WHERE project_id = ?1 AND name = ?2').bind(projectId, name).run();
    return;
  }
  if (password === null) {
    await db.prepare('DELETE FROM project_secrets WHERE project_id = ?1 AND name = ?2').bind(projectId, name).run();
    return;
  }
  await db
    .prepare(
      `INSERT INTO project_secrets (project_id, name, value, updated_at) VALUES (?1, ?2, ?3, ?4)
       ON CONFLICT (project_id, name) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at`,
    )
    .bind(projectId, name, await hashPrepPassword(projectId, groupId, password), Date.now())
    .run();
}

/** 某一組的密碼是否正確（沒設定密碼 = 一律不對） */
export async function checkPrepPassword(db: D1Database, projectId: string, groupId: string, given: string): Promise<boolean> {
  if (!given || !groupId) return false;
  if (groupId === RECORD_GROUP_ID && (await checkRecordPassword(db, projectId, given))) return true;
  const row = await db
    .prepare('SELECT value FROM project_secrets WHERE project_id = ?1 AND name = ?2')
    .bind(projectId, SECRET_PREFIX + groupId)
    .first<{ value: string }>();
  if (!row) return false;
  if (safeEqual(await hashPrepPassword(projectId, groupId, given), row.value)) return true;
  // 練習場的密碼是從正式專案複製過去的（用正式專案代碼算的）
  return isPracticeId(projectId) && safeEqual(await hashPrepPassword(officialIdOf(projectId), groupId, given), row.value);
}

// ---- 待辦 ----

interface TodoRow {
  id: string;
  text: string;
  group_id: string | null;
  done: number;
  done_at: number | null;
  done_by: string | null;
  added_by: string;
  created_at: number;
}

export async function readPrepTodos(db: D1Database, projectId: string): Promise<PrepTodo[]> {
  const rows = await db
    .prepare(
      'SELECT id, text, group_id, done, done_at, done_by, added_by, created_at FROM prep_todos WHERE project_id = ?1 ORDER BY created_at, id',
    )
    .bind(projectId)
    .all<TodoRow>();
  return rows.results.map((r) => ({
    id: r.id,
    text: r.text,
    groupId: r.group_id,
    done: Boolean(r.done),
    ...(r.done && r.done_at !== null ? { doneAt: r.done_at } : {}),
    ...(r.done && r.done_by ? { doneBy: r.done_by } : {}),
    addedBy: r.added_by,
    createdAt: r.created_at,
  }));
}

export type PrepOpResult = { ok: true } | { ok: false; status: number; error: string; message: string };

const forbidden = (message: string): PrepOpResult => ({ ok: false, status: 403, error: 'forbidden', message });
const gone: PrepOpResult = { ok: false, status: 404, error: 'not_found', message: '這一項已經被刪掉了，請重新整理' };

async function exists(db: D1Database, projectId: string, id: string): Promise<boolean> {
  return Boolean(await db.prepare('SELECT 1 AS x FROM prep_todos WHERE project_id = ?1 AND id = ?2').bind(projectId, id).first());
}

/**
 * 做一個動作。who = 'admin'（管理者）或組別 id。
 * 管理者什麼都能做；各組只能在自己這一組新增、打勾，只能改、刪自己這一組加的項目。
 */
export async function applyPrepOpToDb(db: D1Database, projectId: string, op: PrepOp, who: PrepActor, now: number): Promise<PrepOpResult> {
  const admin = who === ADMIN_ACTOR;
  const changes = (res: D1Result) => res.meta.changes ?? 0;

  if (op.op === 'add') {
    if (!admin && op.groupId !== who) return forbidden(NOT_OWN_GROUP);
    // 同一句檢查上限（兩台同時新增也不會超過）；同一個編號重送不重複
    const res = await db
      .prepare(
        `INSERT INTO prep_todos (project_id, id, text, group_id, done, added_by, created_at)
         SELECT ?1, ?2, ?3, ?4, 0, ?5, ?6
          WHERE (SELECT COUNT(*) FROM prep_todos WHERE project_id = ?1) < ?7
         ON CONFLICT (project_id, id) DO NOTHING`,
      )
      .bind(projectId, op.id, op.text, op.groupId, who, now, PREP_TODOS_MAX)
      .run();
    if (changes(res) > 0 || (await exists(db, projectId, op.id))) return { ok: true };
    return { ok: false, status: 400, error: 'too_many', message: `待辦最多 ${PREP_TODOS_MAX} 項，請先刪掉做完的` };
  }

  if (op.op === 'toggle') {
    const res = await db
      .prepare(
        `UPDATE prep_todos SET done = ?3, done_at = ?4, done_by = ?5
          WHERE project_id = ?1 AND id = ?2 AND (?6 = 1 OR group_id = ?7)`,
      )
      .bind(projectId, op.id, op.done ? 1 : 0, op.done ? now : null, op.done ? who : null, admin ? 1 : 0, who)
      .run();
    if (changes(res) > 0) return { ok: true };
    return (await exists(db, projectId, op.id)) ? forbidden(NOT_OWN_GROUP) : gone;
  }

  if (op.op === 'edit') {
    if (!admin && op.groupId !== undefined && op.groupId !== who) return forbidden(NOT_OWN_GROUP);
    const res = await db
      .prepare(
        `UPDATE prep_todos SET text = ?3, group_id = CASE WHEN ?4 = 1 THEN ?5 ELSE group_id END
          WHERE project_id = ?1 AND id = ?2 AND (?6 = 1 OR (group_id = ?7 AND added_by = ?7))`,
      )
      .bind(projectId, op.id, op.text, op.groupId !== undefined ? 1 : 0, op.groupId ?? null, admin ? 1 : 0, who)
      .run();
    if (changes(res) > 0) return { ok: true };
    return (await exists(db, projectId, op.id)) ? forbidden(NOT_OWN_ITEM) : gone;
  }

  const res = await db
    .prepare('DELETE FROM prep_todos WHERE project_id = ?1 AND id = ?2 AND (?3 = 1 OR (group_id = ?4 AND added_by = ?4))')
    .bind(projectId, op.id, admin ? 1 : 0, who)
    .run();
  if (changes(res) > 0) return { ok: true };
  // 已經不在了：當作刪好了（重送不報錯）；還在 = 不是自己這一組的
  return (await exists(db, projectId, op.id)) ? forbidden(NOT_OWN_ITEM) : { ok: true };
}
