// 道次表／選手名單附件（Cloudflare R2；docs/attachments-r2.md）
//   GET  /api/projects/:id/attachments/:attId   所有人都能看（和賽程一樣不需要登入）
//   PUT  /api/projects/:id/attachments/:attId   上傳（限管理者；內容是檔案本身；?name= 檔名）
//   GET  /api/attachments?minAgeDays=30          R2 裡所有附件，標出有沒有被用到（限管理者；備份、清理用）
//   POST /api/attachments/cleanup                刪除沒有被用到、而且放超過 minAgeDays 天的附件（限管理者）
// 附件從賽程移除時不馬上刪 R2 的檔案：版本紀錄可能還引用它（還原後要看得到），
// 也可能有裝置離線時加了附件還沒存檔。清理由管理者用 scripts/r2-cleanup.sh 執行（預設只列出、不刪）。
import { z } from 'zod';
import {
  attachmentKey,
  attachmentKind,
  attachmentUrl,
  ATTACHMENT_ID_RE,
  MAX_ATTACHMENT_BYTES,
  sniffAttachmentType,
} from '../shared/attachments.ts';
import { BODY_LIMITS, parseJsonBody } from './body.ts';
import { BACKUP_PREFIX } from './fullBackup.ts';

const JSON_HEADERS = { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' };
const json = (body: unknown, status = 200): Response => new Response(JSON.stringify(body), { status, headers: JSON_HEADERS });

/** 檔名上限（存在 R2 的 customMetadata；下載時當預設檔名） */
const NAME_MAX = 200;

const noStorage = () => json({ error: 'no_storage', message: '附件儲存空間（R2）還沒設定，請管理者重新部署' }, 503);

export interface AttachmentDeps {
  /** wrangler.jsonc 的 R2 綁定（ATTACHMENTS）；沒有綁定時是 undefined */
  bucket: R2Bucket | undefined;
  /** 這個請求是不是管理者 */
  admin: boolean;
}

/** 一個附件：GET 讀、PUT 上傳。projectId、attId 由呼叫端先檢查格式 */
export async function handleAttachment(request: Request, deps: AttachmentDeps, projectId: string, attId: string, url: URL): Promise<Response> {
  if (!ATTACHMENT_ID_RE.test(attId)) return json({ error: 'not_found' }, 404);
  const key = attachmentKey(projectId, attId);
  const { bucket } = deps;

  if (request.method === 'GET' || request.method === 'HEAD') {
    if (!bucket) return noStorage();
    const obj = await bucket.get(key);
    if (!obj) return json({ error: 'not_found', message: '找不到這個附件' }, 404);
    const headers = new Headers({
      'Content-Type': obj.httpMetadata?.contentType || 'application/octet-stream',
      'Content-Length': String(obj.size),
      ETag: obj.httpEtag,
      // 同一個附件 id 的內容不會改變（PUT 不能覆蓋），可以長期快取
      'Cache-Control': 'public, max-age=31536000, immutable',
      'X-Content-Type-Options': 'nosniff',
    });
    const name = decodeName(obj.customMetadata?.name);
    if (name) headers.set('Content-Disposition', `inline; filename*=UTF-8''${encodeURIComponent(name)}`);
    if (request.headers.get('If-None-Match') === obj.httpEtag || request.method === 'HEAD') {
      await obj.body.cancel();
      return new Response(null, { status: request.method === 'HEAD' ? 200 : 304, headers });
    }
    return new Response(obj.body, { headers });
  }

  if (request.method !== 'PUT') return json({ error: 'method_not_allowed' }, 405);
  if (!deps.admin) return json({ error: 'unauthorized' }, 401);
  if (!bucket) return noStorage();

  const name = (url.searchParams.get('name') ?? '').trim();
  if (name.length > NAME_MAX) return json({ error: 'invalid_payload', message: `檔名最多 ${NAME_MAX} 個字` }, 400);
  const tooLarge = () => json({ error: 'too_large', message: `檔案太大（上限 ${MAX_ATTACHMENT_BYTES / 1024 / 1024} MB）` }, 413);
  if (Number(request.headers.get('Content-Length') ?? 0) > MAX_ATTACHMENT_BYTES) return tooLarge();
  const data = await request.arrayBuffer();
  if (data.byteLength > MAX_ATTACHMENT_BYTES) return tooLarge();
  if (data.byteLength === 0) return json({ error: 'empty', message: '沒有檔案內容' }, 400);
  // 依內容判斷類型（不相信 Content-Type），只收圖片與 PDF；讀取時用這個類型回應
  const type = sniffAttachmentType(new Uint8Array(data));
  if (!type) return json({ error: 'bad_type', message: '只接受 JPEG、PNG、WebP 圖片或 PDF' }, 415);

  const result = { key, url: attachmentUrl(key), size: data.byteLength, type, kind: attachmentKind(type) };
  // 同一個 id 不能覆蓋（讀取端長期快取）：已經有了就回 409（搬移腳本重跑時當作已上傳）
  const existing = await bucket.head(key);
  if (existing) return json({ error: 'exists', message: '這個附件已經上傳過了', ...result, size: existing.size }, 409);
  await bucket.put(key, data, {
    httpMetadata: { contentType: type },
    customMetadata: { name: encodeURIComponent(name), uploadedAt: String(Date.now()) },
  });
  return json({ ok: true, ...result });
}

/** customMetadata 裡的檔名（存的時候 encodeURIComponent，避免非 ASCII 字元出問題） */
function decodeName(raw: string | undefined): string {
  if (!raw) return '';
  try {
    return decodeURIComponent(raw);
  } catch {
    return '';
  }
}

// ---------- 管理者：列出、清理 ----------

const DAY_MS = 24 * 3_600_000;
/** 預設：沒被用到、而且放超過 30 天才刪（可能有裝置離線加了附件還沒存檔） */
export const DEFAULT_MIN_AGE_DAYS = 30;
export const CLEANUP_CONFIRM_TEXT = '刪除沒有用到的附件';

/**
 * 被用到的 key：目前任何專案的賽程（含練習場），以及任何一筆版本紀錄（含沒有存入的修改）。
 * 版本紀錄裡的附件 key 直接存在 JSON（只有舊版 dataUrl 才拆到 snapshot_blobs）。
 */
const REFERENCED_SQL = `
  SELECT r2_key AS key FROM event_attachments WHERE r2_key IS NOT NULL
  UNION
  SELECT json_extract(a.value, '$.key') AS key
    FROM project_snapshots s, json_each(s.data, '$.events') e, json_each(e.value, '$.attachments') a
   WHERE e.type = 'object' AND a.type = 'object' AND json_extract(a.value, '$.key') IS NOT NULL`;

export async function referencedKeySet(db: D1Database): Promise<Set<string>> {
  const { results } = await db.prepare(REFERENCED_SQL).all<{ key: string }>();
  return new Set(results.map((r) => String(r.key)));
}

export interface StoredAttachment {
  key: string;
  size: number;
  uploaded: number;
  name: string;
  referenced: boolean;
  /** 沒被用到、而且夠舊：清理時會刪除 */
  orphan: boolean;
}

/** R2 裡全部的附件（分頁讀完） */
export async function listStored(bucket: R2Bucket, db: D1Database, minAgeDays: number, now = Date.now()): Promise<StoredAttachment[]> {
  const refs = await referencedKeySet(db);
  const out: StoredAttachment[] = [];
  let cursor: string | undefined;
  for (let page = 0; page < 1000; page++) {
    const res = await bucket.list({ cursor, limit: 1000, include: ['customMetadata'] });
    for (const o of res.objects) {
      // 一鍵備份的檔案（fullBackup.ts）不是附件：不列出、不清理
      if (o.key.startsWith(BACKUP_PREFIX)) continue;
      const uploaded = o.uploaded instanceof Date ? o.uploaded.getTime() : Number(o.uploaded);
      const referenced = refs.has(o.key);
      out.push({
        key: o.key,
        size: o.size,
        uploaded,
        name: decodeName(o.customMetadata?.name),
        referenced,
        orphan: !referenced && now - uploaded >= minAgeDays * DAY_MS,
      });
    }
    if (!res.truncated) break;
    cursor = res.cursor;
  }
  return out;
}

const cleanupSchema = z.object({
  confirm: z.literal(CLEANUP_CONFIRM_TEXT),
  minAgeDays: z.number().int().min(1).max(3650).optional(),
});

function minAgeOf(raw: string | null): number | null {
  if (raw === null || raw === '') return DEFAULT_MIN_AGE_DAYS;
  return /^\d{1,4}$/.test(raw) && Number(raw) >= 1 ? Number(raw) : null;
}

/** /api/attachments（GET 列出）、/api/attachments/cleanup（POST 清理）；限管理者 */
export async function handleAttachmentAdmin(request: Request, deps: AttachmentDeps & { db: D1Database }, cleanup: boolean, url: URL): Promise<Response> {
  if (!deps.admin) return json({ error: 'unauthorized' }, 401);
  if (!deps.bucket) return noStorage();
  if (!cleanup) {
    if (request.method !== 'GET') return json({ error: 'method_not_allowed' }, 405);
    const minAgeDays = minAgeOf(url.searchParams.get('minAgeDays'));
    if (minAgeDays === null) return json({ error: 'invalid_payload', message: 'minAgeDays 要是 1 以上的整數' }, 400);
    const objects = await listStored(deps.bucket, deps.db, minAgeDays);
    return json({ minAgeDays, objects });
  }
  if (request.method !== 'POST') return json({ error: 'method_not_allowed' }, 405);
  const parsed = await parseJsonBody(request, cleanupSchema, BODY_LIMITS.small, `請帶 { confirm: '${CLEANUP_CONFIRM_TEXT}' } 確認`);
  if (parsed instanceof Response) return parsed;
  const minAgeDays = parsed.data.minAgeDays ?? DEFAULT_MIN_AGE_DAYS;
  const orphans = (await listStored(deps.bucket, deps.db, minAgeDays)).filter((o) => o.orphan).map((o) => o.key);
  // R2 一次最多刪 1000 個
  for (let i = 0; i < orphans.length; i += 1000) await deps.bucket.delete(orphans.slice(i, i + 1000));
  return json({ ok: true, minAgeDays, deleted: orphans });
}
