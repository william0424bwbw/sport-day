// 異動紀錄（src/worker/changeLog.ts）：
//   1. 差異摘要（純函式）：新增、修改哪些欄位、刪除、排列順序、設定、上限
//   2. 用 Node 內建的 SQLite 套用全部 migrations 後實際存檔：有變動寫 1 列、沒變動不寫、保留規則、列表分頁
import { beforeEach, describe, expect, it } from 'vitest';
import { projectDataSchema } from '../shared/schema.ts';
import { CHANGE_LOG_KEEP, CHANGE_LOG_PRUNE_EVERY, MAX_CHANGE_ENTRIES, type ChangeSummary } from '../shared/changeLog.ts';
import { buildSaveSummary, changeLogStatements, listChanges, logChange, saveLogStatements } from './changeLog.ts';
import { readProject, writeProject, type ProjectDataParsed } from './db.ts';
import { d1, migratedDb, type D1 } from './testDb.ts';

const parse = (data: unknown): ProjectDataParsed => projectDataSchema.parse(data);

const base = () => ({
  venues: [{ id: 'v1', name: '操場' }, { id: 'v2', name: '風雨球場' }],
  dates: [{ id: 'd1', label: '第一天', commandSlots: [{ id: 's1', type: '開幕', startMin: 480, endMin: 500 }] }],
  events: [
    { id: 'e1', dateId: 'd1', venueIds: ['v1'], startMin: 540, endMin: 560, title: '六年級 60M 決賽', referees: [{ role: '終點', name: '王老師' }], equipment: ['碼錶'] },
    { id: 'e2', dateId: 'd1', venueIds: ['v2'], startMin: 600, endMin: 620, title: '跳遠' },
    { id: 'e3', dateId: 'd1', venueIds: ['v2'], startMin: 630, endMin: 650, title: '拔河' },
  ],
  settings: { contact: '體育組' },
});

type Save = Extract<ChangeSummary, { type: 'save' }>;
const summary = (prev: unknown, next: unknown, restored?: string) =>
  buildSaveSummary(prev as Parameters<typeof buildSaveSummary>[0], next as Parameters<typeof buildSaveSummary>[1], restored) as Save | null;

describe('存檔的差異摘要', () => {
  it('什麼都沒改 → null（不寫紀錄）；只是欄位 null 和沒有欄位的差別也不算', () => {
    expect(summary(base(), base())).toBeNull();
    const next = base();
    (next.events[1] as Record<string, unknown>).laneNote = null;
    expect(summary(base(), next)).toBeNull();
  });

  it('修改：列出改了哪些欄位，時間與名稱記下改前改後', () => {
    const next = base();
    next.events[0] = { ...next.events[0], startMin: 560, endMin: 580, venueIds: ['v2'], referees: [] };
    const s = summary(base(), next)!;
    expect(s.entries).toEqual([
      {
        kind: 'event', id: 'e1', title: '六年級 60M 決賽', action: 'edit',
        fields: expect.arrayContaining(['startMin', 'endMin', 'venueIds', 'referees']),
        values: { startMin: [540, 560], endMin: [560, 580] },
      },
    ]);
    expect(s.entries[0].fields).toHaveLength(4);
    expect(s.reordered).toBeUndefined();
  });

  it('新增、刪除；場地、比賽日、司令台時段、設定', () => {
    const next = base();
    next.events = [next.events[0], next.events[2], { id: 'e4', dateId: 'd1', venueIds: ['v1'], startMin: 700, endMin: 720, title: '大隊接力' }];
    next.venues[1] = { ...next.venues[1], name: '新球場' };
    next.dates[0] = { ...next.dates[0], commandSlots: [] };
    next.settings = { contact: '學務處' };
    const s = summary(base(), next)!;
    expect(s.entries.map((e) => `${e.kind}:${e.id}:${e.action}`)).toEqual([
      'event:e4:add', 'event:e2:delete', 'venue:v2:edit', 'day:d1:edit', 'settings::edit',
    ]);
    expect(s.entries.find((e) => e.kind === 'venue')).toMatchObject({ title: '新球場', fields: ['name'], values: { name: ['風雨球場', '新球場'] } });
    expect(s.entries.find((e) => e.kind === 'day')).toMatchObject({ fields: ['commandSlots'] });
    expect(s.entries.find((e) => e.kind === 'settings')).toMatchObject({ fields: ['contact'], values: { contact: ['體育組', '學務處'] } });
    // 刪掉 e2 讓 e3 往前移一格，不算調整順序
    expect(s.reordered).toBeUndefined();
  });

  it('沒帶設定（舊版裝置）時不比較設定', () => {
    const next: Record<string, unknown> = base();
    delete next.settings;
    expect(summary(base(), next)).toBeNull();
  });

  it('只換順序：記筆數', () => {
    const next = base();
    next.events = [next.events[2], next.events[0], next.events[1]];
    const s = summary(base(), next)!;
    expect(s.entries).toEqual([]);
    expect(s.reordered).toBe(3);
  });

  it('第一次存檔：記筆數；還原版本：記版本說明', () => {
    expect(summary(null, base())).toMatchObject({ created: { events: 3, venues: 2, dates: 1 } });
    const next = base();
    next.events[1].title = '跳遠（改）';
    expect(summary(base(), next, '11/20 賽程定稿')).toMatchObject({ restoredFrom: '11/20 賽程定稿', entries: [{ id: 'e2' }] });
  });

  it(`超過 ${MAX_CHANGE_ENTRIES} 筆只記前面的，其餘記筆數；長標題截短`, () => {
    const many = Array.from({ length: 70 }, (_, i) => ({ id: `n${i}`, title: `${'長'.repeat(60)}${i}` }));
    const s = summary(base(), { ...base(), events: [...base().events, ...many] })!;
    expect(s.entries).toHaveLength(MAX_CHANGE_ENTRIES);
    expect(s.more).toBe(20);
    expect([...s.entries[0].title].length).toBeLessThanOrEqual(41);
  });
});

describe('異動紀錄寫進資料庫', () => {
  let db: D1;
  const P = 'log-test';
  const who = { actor: 'admin', device: '體育組長的手機' };
  const count = async () => ((await db.prepare('SELECT COUNT(*) AS n FROM change_log WHERE project_id = ?1').bind(P).first()) as { n: number }).n;
  const save = async (data: unknown) => {
    const cur = await readProject(db, P);
    return writeProject(db, P, parse(data), { baseVersion: cur?.updatedAt ?? null, currentVersion: cur?.updatedAt ?? null, log: saveLogStatements(db, P, who) });
  };

  beforeEach(() => {
    db = d1(migratedDb());
  });

  it('有變動的存檔寫 1 列；沒有變動的存檔不寫', async () => {
    await save(base());
    expect(await count()).toBe(1);
    const next = base();
    next.events[0].startMin = 545;
    await save(next);
    expect(await count()).toBe(2);
    await save(next);
    expect(await count()).toBe(2);

    const page = await listChanges(db, P, null);
    expect(page.next).toBeNull();
    expect(page.changes.map((c) => c.id)).toEqual([2, 1]);
    expect(page.changes[0]).toMatchObject({ actor: 'admin', device: '體育組長的手機' });
    expect(page.changes[0].summary).toMatchObject({ type: 'save', entries: [{ id: 'e1', fields: ['startMin'], values: { startMin: [540, 545] } }] });
    expect(page.changes[1].summary).toMatchObject({ type: 'save', created: { events: 3 } });
  });

  it('異動紀錄和存檔同一個交易：存檔失敗（版本不符）就不寫', async () => {
    await save(base());
    const next = base();
    next.events[0].title = '改過';
    const cur = await readProject(db, P);
    await expect(
      writeProject(db, P, parse(next), { baseVersion: cur!.updatedAt - 1, currentVersion: cur!.updatedAt, log: saveLogStatements(db, P, who) }),
    ).rejects.toThrow();
    expect(await count()).toBe(1);
  });

  it('其他動作（公布成績等）各寫 1 列；分頁用 before', async () => {
    for (let i = 0; i < 5; i++) await logChange(db, P, who, { type: 'results-publish', unitId: '6-60M-男-final', published: i % 2 === 0 });
    const first = await listChanges(db, P, null, 3);
    expect(first.changes.map((c) => c.id)).toEqual([5, 4, 3]);
    expect(first.next).toBe(3);
    const second = await listChanges(db, P, first.next, 3);
    expect(second.changes.map((c) => c.id)).toEqual([2, 1]);
    expect(second.next).toBeNull();
    // 別的專案看不到
    expect((await listChanges(db, 'other', null)).changes).toEqual([]);
  });

  it(`保留最新 ${CHANGE_LOG_KEEP} 筆：流水號是 ${CHANGE_LOG_PRUNE_EVERY} 的倍數時才刪`, async () => {
    const s: ChangeSummary = { type: 'draws-save', grade: 3, count: 1 };
    const total = CHANGE_LOG_KEEP + CHANGE_LOG_PRUNE_EVERY - 1;
    for (let i = 0; i < total; i++) await db.batch(changeLogStatements(db, P, i, who, s));
    expect(await count()).toBe(total); // 還沒到下一個倍數：不刪
    await db.batch(changeLogStatements(db, P, total, who, s));
    expect(await count()).toBe(CHANGE_LOG_KEEP);
    const ids = (await listChanges(db, P, null, 1)).changes.map((c) => c.id);
    expect(ids).toEqual([CHANGE_LOG_KEEP + CHANGE_LOG_PRUNE_EVERY]);
  });

  it('沒有變動 = 不產生任何 SQL', () => {
    expect(changeLogStatements(db, P, 1, who, null)).toEqual([]);
  });
});
