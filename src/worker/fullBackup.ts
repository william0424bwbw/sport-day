// 一鍵備份（使用者 11/29：備份不用再回來找 Claude，系統裡按一下就好）：
//   POST /api/projects/:id/backups            { reason? } → 把賽程（含設定）、名單、抽籤、成績整份存一個 JSON 到 R2，回傳這一份的資訊
//   GET  /api/projects/:id/backups            最近的備份（新的在前）
//   GET  /api/projects/:id/backups/:name      下載某一份
// 全部限管理者。R2 key = backup~/<專案>/<名稱>.json（「~」不會出現在專案代碼，不會和附件 <專案>/<附件> 撞到；附件清理會跳過）。
// 只寫 R2、不寫 D1（不吃每天 10 萬列的額度）。每個專案最多留 MAX_KEEP 份，超過刪最舊的。
// 還原不做成按鈕（會整份取代，太容易誤按）：檔案裡的 roster／draws／results 和 API 回傳的格式一樣，
// 可以用 scripts/import-competition.sh、scripts/import-json.sh 匯回（docs/data-safety.md）。
import { z } from 'zod';
import { BODY_LIMITS, parseJsonBody } from './body.ts';
import { readProject } from './db.ts';
import { readDraws } from './draws.ts';
import { readResultsFor } from './results.ts';
import { readRoster } from './roster.ts';
import { BACKUP_REASONS, type BackupMeta, type BackupReason, type BackupSummary } from '../shared/fullBackup.ts';

const JSON_HEADERS = { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' };
const json = (body: unknown, status = 200): Response => new Response(JSON.stringify(body), { status, headers: JSON_HEADERS });

export const BACKUP_PREFIX = 'backup~/';
const MAX_KEEP = 60;
const NAME_RE = /^[0-9]{8}-[0-9]{6}-[0-9]{3}(?:-[a-z-]{1,20})?$/;

export const backupPostSchema = z.object({ reason: z.enum(BACKUP_REASONS).optional() });

const pad = (n: number, w = 2) => String(n).padStart(w, '0');
/** 台灣時間的檔名：20261202-093015-123-clear-all */
function backupName(now: number, reason: BackupReason): string {
  const d = new Date(now + 8 * 3600_000);
  const stamp = `${d.getUTCFullYear()}${pad(d.getUTCMonth() + 1)}${pad(d.getUTCDate())}-${pad(d.getUTCHours())}${pad(d.getUTCMinutes())}${pad(d.getUTCSeconds())}-${pad(d.getUTCMilliseconds(), 3)}`;
  return reason === 'manual' ? stamp : `${stamp}-${reason}`;
}

const keyOf = (projectId: string, name: string) => `${BACKUP_PREFIX}${projectId}/${name}.json`;

function parseSummary(raw: string | undefined): BackupSummary | null {
  if (!raw) return null;
  try {
    return JSON.parse(raw) as BackupSummary;
  } catch {
    return null;
  }
}

function metaOf(o: R2Object, projectId: string): BackupMeta {
  const name = o.key.slice(`${BACKUP_PREFIX}${projectId}/`.length).replace(/\.json$/, '');
  const m = o.customMetadata ?? {};
  const summary = parseSummary(m.summary);
  return {
    name,
    createdAt: Number(m.createdAt) || (o.uploaded instanceof Date ? o.uploaded.getTime() : 0),
    size: o.size,
    reason: (BACKUP_REASONS as readonly string[]).includes(m.reason ?? '') ? (m.reason as BackupReason) : 'manual',
    summary,
  };
}

async function listBackups(bucket: R2Bucket, projectId: string): Promise<BackupMeta[]> {
  const out: BackupMeta[] = [];
  let cursor: string | undefined;
  for (let page = 0; page < 20; page++) {
    const res = await bucket.list({ prefix: `${BACKUP_PREFIX}${projectId}/`, cursor, limit: 1000, include: ['customMetadata'] });
    for (const o of res.objects) out.push(metaOf(o, projectId));
    if (!res.truncated) break;
    cursor = res.cursor;
  }
  return out.sort((a, b) => b.createdAt - a.createdAt || b.name.localeCompare(a.name));
}

/** 整份資料（管理者看得到的全部：含沒公布的抽籤、成績草稿、全名） */
export async function buildBackup(db: D1Database, projectId: string, now: number) {
  const [project, roster, draws, results] = await Promise.all([
    readProject(db, projectId),
    readRoster(db, projectId, true),
    readDraws(db, projectId, true, true),
    readResultsFor(db, projectId, true),
  ]);
  const summary: BackupSummary = {
    events: project?.events.length ?? 0,
    roster: roster.entries.length,
    draws: Object.keys(draws.codes ?? {}).length,
    results: results.units.length,
  };
  return { body: { format: 'sport-day-full-backup', version: 1, projectId, createdAt: now, summary, project, roster, draws, results }, summary };
}

export async function handleBackups(
  request: Request,
  deps: { db: D1Database; bucket?: R2Bucket; admin: boolean },
  projectId: string,
  name: string | undefined,
): Promise<Response> {
  if (!deps.admin) return json({ error: 'unauthorized' }, 401);
  if (!deps.bucket) return json({ error: 'no_storage', message: '沒有設定檔案儲存空間（R2）' }, 503);
  const bucket = deps.bucket;

  if (name !== undefined) {
    if (request.method !== 'GET') return json({ error: 'method_not_allowed' }, 405);
    if (!NAME_RE.test(name)) return json({ error: 'not_found' }, 404);
    const obj = await bucket.get(keyOf(projectId, name));
    if (!obj) return json({ error: 'not_found' }, 404);
    return new Response(obj.body, {
      headers: {
        'Content-Type': 'application/json; charset=utf-8',
        'Content-Disposition': `attachment; filename="sport-day-${projectId}-${name}.json"`,
        'Cache-Control': 'no-store',
      },
    });
  }

  if (request.method === 'GET') return json({ backups: await listBackups(bucket, projectId) });
  if (request.method !== 'POST') return json({ error: 'method_not_allowed' }, 405);

  const parsed = await parseJsonBody(request, backupPostSchema, BODY_LIMITS.small);
  if (parsed instanceof Response) return parsed;
  const reason = parsed.data.reason ?? 'manual';
  const now = Date.now();
  const { body, summary } = await buildBackup(deps.db, projectId, now);
  if (!body.project) return json({ error: 'not_found' }, 404);
  const text = JSON.stringify(body);
  const fileName = backupName(now, reason);
  await bucket.put(keyOf(projectId, fileName), text, {
    httpMetadata: { contentType: 'application/json; charset=utf-8' },
    customMetadata: { createdAt: String(now), reason, summary: JSON.stringify(summary) },
  });

  // 超過上限刪最舊的
  const all = await listBackups(bucket, projectId);
  const extra = all.slice(MAX_KEEP).map((b) => keyOf(projectId, b.name));
  if (extra.length) await bucket.delete(extra);

  const meta: BackupMeta = { name: fileName, createdAt: now, size: new TextEncoder().encode(text).length, reason, summary };
  return json({ ok: true, backup: meta });
}
