// 版本號＋Worker 暫存（migration 0022、versionCache.ts）：用 Node 內建的 SQLite 套用全部 migrations 後實際執行 SQL，
// 確認任何寫入都會讓版本號變、版本沒變就不重讀、變了一定讀到新資料。
import { beforeEach, describe, expect, it } from 'vitest';
import type { RosterEntry } from '../shared/roster.ts';
import { readProjectCached, writeProject, type ProjectDataParsed } from './db.ts';
import { readDrawsCached, readDrawsVersion, replaceDraws, setDrawPublished, undoLastDrawSave } from './draws.ts';
import { readRosterCached, readRosterVersion, replaceRoster, undoLastImport } from './roster.ts';
import { d1, migratedDb, type D1 } from './testDb.ts';

let db: D1;
let P = '';
let n = 0;
/** 執行過的 SELECT（用來確認有沒有真的去讀大表） */
let reads: string[] = [];

beforeEach(() => {
  const raw = d1(migratedDb());
  reads = [];
  db = { ...raw, prepare: (sql: string) => { if (/^\s*SELECT/i.test(sql)) reads.push(sql); return raw.prepare(sql); } } as D1;
  P = `cache-test-${n++}`; // 暫存是模組共用的，每個測試用不同專案
});
const readsOf = (table: string) => reads.filter((s) => s.includes(`FROM ${table}`)).length;

const entry = (classCode: string, name: string): RosterEntry => ({
  id: `${classCode}-60M-男-1`, classCode, grade: Number(classCode[0]), item: '60M', gender: '男', slot: 1, reserve: false, seat: '1', name,
});

describe('名單', () => {
  const load = async () => readRosterCached(db, P, await readRosterVersion(db, P));

  it('沒變只讀一次；匯入、復原後讀到新的', async () => {
    await replaceRoster(db, P, ['301'], [entry('301', '甲')]);
    reads = [];
    expect((await load()).entries.map((e) => e.name)).toEqual(['甲']);
    await load();
    await load();
    expect(readsOf('roster_entries')).toBe(1);

    await replaceRoster(db, P, ['301'], [entry('301', '乙')]);
    expect((await load()).entries.map((e) => e.name)).toEqual(['乙']);
    await undoLastImport(db, P);
    expect((await load()).entries.map((e) => e.name)).toEqual(['甲']);
  });
});

describe('抽籤', () => {
  const load = async (admin: boolean, full: boolean) => readDrawsCached(db, P, await readDrawsVersion(db, P), admin, full);
  const id = '301-60M-男-1';

  it('沒公布時導師看不到組道，公布、取消公布立刻反映；沒變只讀一次', async () => {
    await replaceDraws(db, P, 3, { [id]: '1-2' });
    expect((await load(false, false)).codes).toEqual({});
    expect((await load(true, true)).codes).toEqual({ [id]: '1-2' });
    expect((await load(false, false)).lastSave).toBeUndefined();
    expect((await load(true, true)).lastSave).toBeTruthy();

    await setDrawPublished(db, P, 3, true);
    reads = [];
    expect((await load(false, false)).codes).toEqual({ [id]: '1-2' });
    await load(false, false);
    expect(readsOf('draw_codes')).toBe(1);

    await setDrawPublished(db, P, 3, false);
    expect((await load(false, false)).codes).toEqual({});
    await replaceDraws(db, P, 3, { [id]: '2-5' });
    expect((await load(true, true)).codes).toEqual({ [id]: '2-5' });
    await undoLastDrawSave(db, P);
    expect((await load(true, true)).codes).toEqual({ [id]: '1-2' });
  });
});

describe('賽程', () => {
  const data = (title: string) => ({
    venues: [{ id: 'v1', name: '操場' }],
    dates: [{ id: 'd1', label: '12/19' }],
    events: [{ id: 'e1', dateId: 'd1', venueIds: ['v1'], startMin: 540, endMin: 600, title }],
  }) as unknown as ProjectDataParsed;

  it('沒變只讀一次；存檔後讀到新的；沒有這個專案回 null', async () => {
    expect(await readProjectCached(db, P)).toBeNull();
    const first = await writeProject(db, P, data('甲'), { currentVersion: null });
    reads = [];
    expect((await readProjectCached(db, P))?.events[0].title).toBe('甲');
    await readProjectCached(db, P);
    expect(readsOf('event_referees')).toBe(1);

    await writeProject(db, P, data('乙'), { baseVersion: first.updatedAt, currentVersion: first.updatedAt });
    expect((await readProjectCached(db, P))?.events[0].title).toBe('乙');
  });
});
