// 附件（R2）：用記憶體裡的假 R2（testR2.ts）＋ Node 內建 SQLite 套用全部 migrations，
// 確認上傳、讀取、權限、類型檢查、不能覆蓋，以及「有沒有被用到」（目前賽程、版本紀錄）的判斷。
import { beforeEach, describe, expect, it } from 'vitest';
import { projectDataSchema } from '../shared/schema.ts';
import { CLEANUP_CONFIRM_TEXT, handleAttachment, handleAttachmentAdmin, listStored } from './attachments.ts';
import { readProject, readSnapshot, listSnapshots, writeProject } from './db.ts';
import { d1, migratedDb, type D1 } from './testDb.ts';
import { fakeR2, type FakeR2 } from './testR2.ts';

const P = 'att-test';
const PNG = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 13]);
const PDF = new TextEncoder().encode('%PDF-1.4\n%âãÏÓ\n1 0 obj\n');
const HTML = new TextEncoder().encode('<html><script>alert(1)</script></html>');

let db: D1;
let r2: FakeR2;
let clock = 0;

beforeEach(() => {
  db = d1(migratedDb());
  clock = Date.now() - 100 * DAY;
  r2 = fakeR2(() => clock);
});

const urlOf = (path: string) => new URL(`https://x${path}`);
function put(attId: string, body: Uint8Array, admin = true, name = '道次表.png', contentType = 'image/png') {
  const path = `/api/projects/${P}/attachments/${attId}?name=${encodeURIComponent(name)}`;
  const req = new Request(urlOf(path), { method: 'PUT', body: body as BodyInit, headers: { 'Content-Type': contentType } });
  return handleAttachment(req, { bucket: r2, admin }, P, attId, urlOf(path));
}
function get(attId: string, headers: Record<string, string> = {}, project = P) {
  const path = `/api/projects/${project}/attachments/${attId}`;
  return handleAttachment(new Request(urlOf(path), { headers }), { bucket: r2, admin: false }, project, attId, urlOf(path));
}

describe('上傳與讀取', () => {
  it('管理者上傳 → 回傳 key 與網址；所有人都讀得到，類型依內容判斷', async () => {
    const res = await put('a1234567', PNG, true, '道次表.png', 'application/octet-stream');
    expect(res.status).toBe(200);
    expect(await res.json()).toMatchObject({ ok: true, key: `${P}/a1234567`, url: `/api/projects/${P}/attachments/a1234567`, type: 'image/png', kind: 'image', size: PNG.length });
    const back = await get('a1234567');
    expect(back.status).toBe(200);
    expect(back.headers.get('Content-Type')).toBe('image/png');
    expect(back.headers.get('Cache-Control')).toContain('immutable');
    expect(back.headers.get('X-Content-Type-Options')).toBe('nosniff');
    expect(back.headers.get('Content-Disposition')).toBe(`inline; filename*=UTF-8''${encodeURIComponent('道次表.png')}`);
    expect(new Uint8Array(await back.arrayBuffer())).toEqual(PNG);
    // 帶 ETag → 304
    const again = await get('a1234567', { 'If-None-Match': back.headers.get('ETag') as string });
    expect(again.status).toBe(304);
  });

  it('PDF 也可以；沒登入不能上傳；不是圖片或 PDF → 415；空的 → 400', async () => {
    expect((await put('pdf00001', PDF, true, 'list.pdf', 'application/pdf')).status).toBe(200);
    expect((await get('pdf00001')).headers.get('Content-Type')).toBe('application/pdf');
    expect((await put('nologin1', PNG, false)).status).toBe(401);
    expect(r2.store.has(`${P}/nologin1`)).toBe(false);
    expect((await put('html0001', HTML, true, 'x.png', 'image/png')).status).toBe(415);
    expect((await put('empty001', new Uint8Array(), true)).status).toBe(400);
  });

  it('同一個 id 不能覆蓋（409，內容不變）；id 格式不對 → 404；找不到 → 404', async () => {
    await put('same0001', PNG);
    const dup = await put('same0001', PDF, true, 'b.pdf', 'application/pdf');
    expect(dup.status).toBe(409);
    expect(await dup.json()).toMatchObject({ error: 'exists', key: `${P}/same0001` });
    expect((await get('same0001')).headers.get('Content-Type')).toBe('image/png');
    expect((await put('short', PNG)).status).toBe(404);
    expect((await get('bad.id!x')).status).toBe(404);
    expect((await get('missing01')).status).toBe(404);
  });

  it('太大 → 413', async () => {
    const big = new Uint8Array(10 * 1024 * 1024 + 1);
    big.set(PNG);
    expect((await put('big00001', big)).status).toBe(413);
  });

  it('沒有綁定 R2 → 503', async () => {
    const path = `/api/projects/${P}/attachments/abcdefgh`;
    const res = await handleAttachment(new Request(urlOf(path)), { bucket: undefined, admin: true }, P, 'abcdefgh', urlOf(path));
    expect(res.status).toBe(503);
  });
});

const DAY = 24 * 3_600_000;
const project = (keys: string[]) =>
  projectDataSchema.parse({ venues: [], dates: [], events: [{ id: 'e1', title: '60M', attachments: keys.map((key) => ({ name: key, type: 'image', key })) }] });

describe('有沒有被用到（清理、備份）', () => {
  it('附件 key 寫進資料表、讀回；版本紀錄也只存 key（不重複存內容）', async () => {
    const { updatedAt } = await writeProject(db, P, project([`${P}/keep0001`]), { currentVersion: null });
    const back = await readProject(db, P);
    expect(back?.events[0].attachments).toEqual([{ name: `${P}/keep0001`, type: 'image', key: `${P}/keep0001` }]);
    const [snap] = await listSnapshots(db, P);
    expect((await readSnapshot(db, P, snap.id))?.data.events).toMatchObject([{ attachments: [{ key: `${P}/keep0001` }] }]);
    // 只改附件的 key 也算有變動（「只寫變動」的比對要包含 key）
    const res = await writeProject(db, P, project([`${P}/keep0002`]), { baseVersion: updatedAt, currentVersion: updatedAt });
    expect(res.rowsWritten).toBeGreaterThan(0);
    expect((await readProject(db, P))?.events[0].attachments).toMatchObject([{ key: `${P}/keep0002` }]);
  });

  it('目前賽程或任何版本紀錄用到的不算沒用到；沒用到的要放超過 minAgeDays 才會被清掉', async () => {
    for (const id of ['now00001', 'old00001', 'orphan01', 'fresh001']) await put(id, PNG);
    // 版本 1 用 old00001，版本 2 換成 now00001（old00001 只剩版本紀錄引用）
    const v1 = await writeProject(db, P, project([`${P}/old00001`]), { currentVersion: null });
    await writeProject(db, P, project([`${P}/now00001`]), { baseVersion: v1.updatedAt, currentVersion: v1.updatedAt });
    clock += 40 * DAY;
    await put('fresh001', PNG); // 已存在 → 409，上傳時間不變
    r2.store.set(`${P}/fresh002`, { ...r2.store.get(`${P}/fresh001`)!, uploaded: new Date(clock) });

    const list = await listStored(r2, db, 30, clock);
    const byKey = Object.fromEntries(list.map((o) => [o.key.split('/')[1], o]));
    expect(byKey.now00001).toMatchObject({ referenced: true, orphan: false, name: '道次表.png' });
    expect(byKey.old00001).toMatchObject({ referenced: true, orphan: false });
    expect(byKey.orphan01).toMatchObject({ referenced: false, orphan: true });
    expect(byKey.fresh002).toMatchObject({ referenced: false, orphan: false });

    const admin = (path: string, init?: RequestInit, isAdmin = true) =>
      handleAttachmentAdmin(new Request(urlOf(path), init), { bucket: r2, db, admin: isAdmin }, path.endsWith('/cleanup'), urlOf(path));
    expect((await admin('/api/attachments', undefined, false)).status).toBe(401);
    expect((await admin('/api/attachments?minAgeDays=0')).status).toBe(400);
    const listed = (await (await admin('/api/attachments')).json()) as { objects: { key: string }[] };
    expect(listed.objects).toHaveLength(5);
    const post = (body: unknown) => admin('/api/attachments/cleanup', { method: 'POST', body: JSON.stringify(body), headers: { 'Content-Type': 'application/json' } });
    expect((await post({ confirm: 'yes' })).status).toBe(400);
    expect(r2.store.size).toBe(5);
    // 清理用真的現在時間：fresh002 是 60 天前上傳的，也算夠舊；minAgeDays 很大時都不刪
    const none = (await (await post({ confirm: CLEANUP_CONFIRM_TEXT, minAgeDays: 3650 })).json()) as { deleted: string[] };
    expect(none.deleted).toEqual([]);
    const done = (await (await post({ confirm: CLEANUP_CONFIRM_TEXT })).json()) as { deleted: string[] };
    expect(done.deleted.sort()).toEqual([`${P}/fresh001`, `${P}/fresh002`, `${P}/orphan01`].sort());
    expect([...r2.store.keys()].sort()).toEqual([`${P}/now00001`, `${P}/old00001`]);
  });
});
