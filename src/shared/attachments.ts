// 道次表／選手名單附件存在 Cloudflare R2（docs/attachments-r2.md）：
// 賽程 JSON 裡只存 { name, type, key }；檔案內容在 R2 的 <專案>/<附件 id>。
// 舊資料的 { name, type, dataUrl }（base64 內容直接放在 D1）照常能讀，可以用 scripts/migrate-attachments-r2.sh 搬到 R2。
// 前端與 Worker 共用（純函式）。

/** 可以上傳的檔案類型 */
export const ATTACHMENT_TYPES = ['image/jpeg', 'image/png', 'image/webp', 'application/pdf'] as const;
export type AttachmentMime = (typeof ATTACHMENT_TYPES)[number];

/** Worker 接受的單一附件大小上限（bytes） */
export const MAX_ATTACHMENT_BYTES = 10 * 1024 * 1024;
/** 前端 PDF 的上限（比 Worker 的上限小一點，留給圖片壓縮後還是很大的情況） */
export const PDF_UPLOAD_MAX_BYTES = 8 * 1024 * 1024;

/** 附件 id：8～64 個英數字、底線、減號（前端用隨機 UUID；搬移腳本用內容雜湊，重跑不會重複上傳） */
export const ATTACHMENT_ID_RE = /^[A-Za-z0-9_-]{8,64}$/;
/** R2 的 key：<專案代碼>/<附件 id>（專案代碼規則同 API 的 ID_RE） */
export const ATTACHMENT_KEY_RE = /^[A-Za-z0-9_-]{1,64}\/[A-Za-z0-9_-]{8,64}$/;

export const attachmentKey = (projectId: string, attId: string) => `${projectId}/${attId}`;

/** 拆開 key；格式不對 = null */
export function parseAttachmentKey(key: unknown): { projectId: string; attId: string } | null {
  if (typeof key !== 'string' || !ATTACHMENT_KEY_RE.test(key)) return null;
  const [projectId, attId] = key.split('/');
  return { projectId, attId };
}

/**
 * 讀取附件的網址（同網域、不需要登入）。
 * 用 key 裡的專案代碼組網址，不用目前的專案：練習場、匯入到別的專案的資料引用的還是原本那一份檔案。
 */
export function attachmentUrl(key: string): string | null {
  const k = parseAttachmentKey(key);
  return k ? `/api/projects/${k.projectId}/attachments/${k.attId}` : null;
}

/** 新的附件 id（隨機；不靠時間，同一秒上傳好幾個也不會重複） */
export function newAttachmentId(): string {
  const c = (globalThis as { crypto?: Crypto }).crypto;
  if (c && typeof c.randomUUID === 'function') return c.randomUUID();
  return `a-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 12)}`;
}

/** 依檔案開頭的位元組判斷實際類型（不相信瀏覽器給的 Content-Type）；不是允許的類型 = null */
export function sniffAttachmentType(bytes: Uint8Array): AttachmentMime | null {
  const at = (i: number) => bytes[i];
  const ascii = (from: number, text: string) => [...text].every((ch, i) => at(from + i) === ch.charCodeAt(0));
  if (bytes.length >= 3 && at(0) === 0xff && at(1) === 0xd8 && at(2) === 0xff) return 'image/jpeg';
  if (bytes.length >= 8 && at(0) === 0x89 && ascii(1, 'PNG') && at(4) === 0x0d && at(5) === 0x0a && at(6) === 0x1a && at(7) === 0x0a) {
    return 'image/png';
  }
  if (bytes.length >= 12 && ascii(0, 'RIFF') && ascii(8, 'WEBP')) return 'image/webp';
  // PDF 規格允許 %PDF- 前面有少量其他位元組（前 1024 bytes 內）
  const head = bytes.subarray(0, 1024);
  for (let i = 0; i + 5 <= head.length; i++) {
    if (head[i] === 0x25 && ascii(i, '%PDF-')) return 'application/pdf';
  }
  return null;
}

/** 附件的種類（清單圖示、預覽方式）：pdf 或 image */
export const attachmentKind = (mime: string): 'pdf' | 'image' => (mime === 'application/pdf' ? 'pdf' : 'image');

/** data URL 拆成 MIME 與內容（搬移腳本用）；格式不對 = null */
export function decodeDataUrl(dataUrl: string): { mime: string; bytes: Uint8Array } | null {
  const m = /^data:([^;,]*)((?:;[^;,]*)*),(.*)$/s.exec(dataUrl);
  if (!m) return null;
  const mime = m[1] || 'application/octet-stream';
  const body = m[3];
  try {
    if (/;base64/i.test(m[2])) {
      const bin = atob(body.replace(/\s/g, ''));
      const bytes = new Uint8Array(bin.length);
      for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
      return { mime, bytes };
    }
    return { mime, bytes: new TextEncoder().encode(decodeURIComponent(body)) };
  } catch {
    return null;
  }
}

/** 一份賽程 JSON 引用了哪些 R2 key（清理、備份用） */
export function referencedKeys(project: unknown): string[] {
  const keys = new Set<string>();
  const events = (project as { events?: unknown } | null)?.events;
  if (!Array.isArray(events)) return [];
  for (const ev of events) {
    const list = (ev as { attachments?: unknown } | null)?.attachments;
    if (!Array.isArray(list)) continue;
    for (const a of list) {
      const key = (a as { key?: unknown } | null)?.key;
      if (parseAttachmentKey(key)) keys.add(key as string);
    }
  }
  return [...keys];
}
