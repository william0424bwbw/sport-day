// 賽前準備的各組待辦（src/worker/prep.ts）：用 Node 內建的 SQLite 套用全部 migrations 後實際執行 SQL，
// 確認權限寫在 SQL 裡有效（別組不能勾、不能改）、上限、重送不重複、組別密碼。
import { beforeEach, describe, expect, it } from 'vitest';
import {
  applyPrepOpToDb,
  checkPrepPassword,
  getPrepPasswordMeta,
  readPrepGroups,
  readPrepTodos,
  setPrepPassword,
} from './prep.ts';
import { d1, migratedDb, type D1 } from './testDb.ts';

const P = 'prep-test';
let db: D1;

beforeEach(() => {
  db = d1(migratedDb());
});

const add = (id: string, groupId: string | null, who = 'admin') =>
  applyPrepOpToDb(db, P, { op: 'add', id, text: `事情 ${id}`, groupId }, who, 100);

describe('各組待辦的動作', () => {
  it('新增、讀回；同一個編號重送不重複', async () => {
    expect(await add('a', 'competition', 'competition')).toEqual({ ok: true });
    expect(await add('a', 'competition', 'competition')).toEqual({ ok: true });
    expect(await add('b', null)).toEqual({ ok: true });
    const list = await readPrepTodos(db, P);
    expect(list).toEqual([
      { id: 'a', text: '事情 a', groupId: 'competition', done: false, addedBy: 'competition', createdAt: 100 },
      { id: 'b', text: '事情 b', groupId: null, done: false, addedBy: 'admin', createdAt: 100 },
    ]);
  });

  it('各組只能在自己這一組新增、打勾；管理者都可以', async () => {
    await add('rec', 'record');
    await add('mgr', null);
    expect(await add('x', 'record', 'results')).toMatchObject({ ok: false, status: 403, message: '只能勾自己這一組的項目' });
    expect(await applyPrepOpToDb(db, P, { op: 'toggle', id: 'rec', done: true }, 'results', 200)).toMatchObject({ status: 403 });
    expect(await applyPrepOpToDb(db, P, { op: 'toggle', id: 'mgr', done: true }, 'record', 200)).toMatchObject({ status: 403 });
    expect(await applyPrepOpToDb(db, P, { op: 'toggle', id: 'rec', done: true }, 'record', 200)).toEqual({ ok: true });
    expect(await applyPrepOpToDb(db, P, { op: 'toggle', id: 'mgr', done: true }, 'admin', 300)).toEqual({ ok: true });
    const list = await readPrepTodos(db, P);
    expect(list.find((t) => t.id === 'rec')).toMatchObject({ done: true, doneAt: 200, doneBy: 'record' });
    expect(list.find((t) => t.id === 'mgr')).toMatchObject({ done: true, doneAt: 300, doneBy: 'admin' });
    // 取消打勾（自己這一組可以）
    expect(await applyPrepOpToDb(db, P, { op: 'toggle', id: 'rec', done: false }, 'record', 400)).toEqual({ ok: true });
    const rec = (await readPrepTodos(db, P)).find((t) => t.id === 'rec');
    expect(rec).toEqual({ id: 'rec', text: '事情 rec', groupId: 'record', done: false, addedBy: 'admin', createdAt: 100 });
    expect(await applyPrepOpToDb(db, P, { op: 'toggle', id: 'gone', done: true }, 'admin', 1)).toMatchObject({ status: 404 });
  });

  it('兩組各勾各的，互不覆蓋', async () => {
    await add('c1', 'competition');
    await add('r1', 'record');
    await Promise.all([
      applyPrepOpToDb(db, P, { op: 'toggle', id: 'c1', done: true }, 'competition', 10),
      applyPrepOpToDb(db, P, { op: 'toggle', id: 'r1', done: true }, 'record', 11),
    ]);
    expect((await readPrepTodos(db, P)).map((t) => t.done)).toEqual([true, true]);
  });

  it('修改、刪除：各組只能改自己這一組加的；管理者都可以', async () => {
    await add('byAdmin', 'record');
    await add('byRecord', 'record', 'record');
    const edit = (id: string, who: string, groupId?: string | null) =>
      applyPrepOpToDb(db, P, { op: 'edit', id, text: '改過', ...(groupId !== undefined ? { groupId } : {}) }, who, 1);
    expect(await edit('byAdmin', 'record')).toMatchObject({ status: 403, message: '只能修改、刪除自己這一組加的項目' });
    expect(await edit('byRecord', 'record')).toEqual({ ok: true });
    expect(await edit('byRecord', 'record', 'results')).toMatchObject({ status: 403 });
    expect(await edit('byAdmin', 'admin', 'results')).toEqual({ ok: true });
    const list = await readPrepTodos(db, P);
    expect(list.find((t) => t.id === 'byAdmin')).toMatchObject({ text: '改過', groupId: 'results' });
    expect(list.find((t) => t.id === 'byRecord')).toMatchObject({ text: '改過', groupId: 'record' });

    expect(await applyPrepOpToDb(db, P, { op: 'delete', id: 'byAdmin' }, 'results', 1)).toMatchObject({ status: 403 });
    expect(await applyPrepOpToDb(db, P, { op: 'delete', id: 'byRecord' }, 'record', 1)).toEqual({ ok: true });
    expect(await applyPrepOpToDb(db, P, { op: 'delete', id: 'byRecord' }, 'record', 1)).toEqual({ ok: true });
    expect(await applyPrepOpToDb(db, P, { op: 'delete', id: 'byAdmin' }, 'admin', 1)).toEqual({ ok: true });
    expect(await readPrepTodos(db, P)).toEqual([]);
  });

  it('最多 200 項', async () => {
    for (let i = 0; i < 200; i++) await add(`t${i}`, null);
    expect(await add('one-more', null)).toMatchObject({ ok: false, status: 400 });
    expect(await readPrepTodos(db, P)).toHaveLength(200);
  });
});

describe('組別與組別密碼', () => {
  it('沒設定組別用預設；設定了照設定', async () => {
    expect((await readPrepGroups(db, P)).map((g) => g.id)).toEqual(['competition', 'record', 'results', 'announce']);
    await db
      .prepare('INSERT INTO projects (id, updated_at, contact, settings_extra) VALUES (?1, 1, NULL, ?2)')
      .bind(P, JSON.stringify({ prepGroups: [{ id: 'g1', name: '獎狀組', leader: '王老師' }] }))
      .run();
    expect(await readPrepGroups(db, P)).toEqual([{ id: 'g1', name: '獎狀組', leader: '王老師' }]);
  });

  it('設定、檢查、停用密碼；各組分開', async () => {
    expect(await checkPrepPassword(db, P, 'competition', 'race-2026')).toBe(false);
    await setPrepPassword(db, P, 'competition', 'race-2026');
    expect(await checkPrepPassword(db, P, 'competition', 'race-2026')).toBe(true);
    expect(await checkPrepPassword(db, P, 'competition', 'wrong-pass')).toBe(false);
    expect(await checkPrepPassword(db, P, 'results', 'race-2026')).toBe(false);
    expect(Object.keys(await getPrepPasswordMeta(db, P))).toEqual(['competition']);
    await setPrepPassword(db, P, 'competition', null);
    expect(await checkPrepPassword(db, P, 'competition', 'race-2026')).toBe(false);
    expect(await getPrepPasswordMeta(db, P)).toEqual({});
  });
});
