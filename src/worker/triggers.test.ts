// 資料庫觸發器（migrations/0014_write_check_triggers.sql）：
// 用 Node 內建的 SQLite 套用全部 migrations，再用 db.ts 的 writeProject 存檔，確認
//   1. 正常存檔（整份重寫、只寫變動、練習場複製）不會被觸發器擋下（寫入順序是父表先）
//   2. Zod 漏掉的錯誤資料會被觸發器擋下，整批回復
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { beforeEach, describe, expect, it } from 'vitest';
import { projectDataSchema } from '../shared/schema.ts';
import { DataCheckError, readProject, writeProject, type ProjectDataParsed } from './db.ts';
import { copyToPractice } from './practice.ts';

type D1 = Parameters<typeof writeProject>[0];
type Param = string | number | null;

/** 最小的 D1 介面（prepare／bind／all／first／run／batch），batch 是單一交易 */
function d1(sqlite: DatabaseSync): D1 {
  // D1 用 ?1、?2…；node:sqlite 依位置綁定時會跳過有編號的參數，改成具名參數 $p1、$p2…
  const run = (sql: string, params: Param[]) => {
    const stmt = sqlite.prepare(sql.replace(/\?(\d+)/g, '$$p$1'));
    const used = new Set([...sql.matchAll(/\?(\d+)/g)].map((m) => `p${m[1]}`));
    const named = Object.fromEntries(params.map((v, i) => [`p${i + 1}`, v]).filter(([k]) => used.has(k as string)));
    if (/^\s*SELECT/i.test(sql)) return { results: stmt.all(named), meta: { changes: 0, rows_written: 0 } };
    const { changes } = stmt.run(named);
    return { results: [], meta: { changes: Number(changes), rows_written: Number(changes) } };
  };
  const statement = (sql: string, params: Param[] = []) => ({
    sql,
    params,
    bind: (...p: Param[]) => statement(sql, p),
    all: async () => run(sql, params),
    first: async () => (run(sql, params).results[0] as unknown) ?? null,
    run: async () => run(sql, params),
  });
  type Statement = ReturnType<typeof statement>;
  return {
    prepare: (sql: string) => statement(sql),
    batch: async (list: Statement[]) => {
      sqlite.exec('BEGIN');
      try {
        const out = list.map((s) => run(s.sql, s.params));
        sqlite.exec('COMMIT');
        return out;
      } catch (err) {
        sqlite.exec('ROLLBACK');
        throw err;
      }
    },
  } as unknown as D1;
}

function migratedDb(): DatabaseSync {
  const sqlite = new DatabaseSync(':memory:');
  const dir = join(process.cwd(), 'migrations');
  for (const f of readdirSync(dir).filter((n) => n.endsWith('.sql')).sort()) sqlite.exec(readFileSync(join(dir, f), 'utf8'));
  return sqlite;
}

const parse = (data: unknown): ProjectDataParsed => projectDataSchema.parse(data);

const base = () => ({
  venues: [{ id: 'v1', name: '操場' }, { id: 'v2', name: '風雨球場' }],
  dates: [
    { id: 'd1', label: '第一天', commandSlots: [{ id: 's1', type: '開幕', startMin: 480, endMin: 500 }] },
    { id: 'd2', label: '第二天' },
  ],
  events: [
    { id: 'e1', dateId: 'd1', venueIds: ['v1', 'v2'], startMin: 540, endMin: 560, checkInOffsetMin: 20, title: '60M', referees: [{ role: '終點', name: '王老師' }], equipment: ['碼錶'] },
    { id: 'e2', dateId: 'd2', venueIds: ['v2'], startMin: 600, endMin: 620, title: '跳遠', actualStartMin: 605, actualEndMin: 1440 },
    { id: 'e3', title: '還沒排的項目' },
  ],
});

describe('資料庫觸發器（migration 0014）', () => {
  let sqlite: DatabaseSync;
  let db: D1;
  beforeEach(() => {
    sqlite = migratedDb();
    db = d1(sqlite);
  });

  it('整份重寫與只寫變動（比賽日、場地先刪再寫、刪除比賽日與場地）都不會被擋', async () => {
    const first = await writeProject(db, 'p', parse(base()), { currentVersion: null });
    const saved = await readProject(db, 'p');
    expect(saved?.events.map((e) => e.dateId)).toEqual(['d1', 'd2', undefined]);

    // 只寫變動：改比賽日 d2（先刪再插入）、改指到 d2 的賽程、新增場地 v3 與比賽日 d3、
    // e1 改到 d3 並拿掉 v1，再刪除比賽日 d1 與場地 v1
    const next = base();
    next.venues = [{ id: 'v2', name: '風雨球場' }, { id: 'v3', name: '跳遠沙坑' }];
    next.dates = [{ id: 'd2', label: '第二天（改）' }, { id: 'd3', label: '第三天', commandSlots: [{ id: 's2', type: '頒獎', startMin: 0, endMin: 1440 }] }];
    next.events[0] = { ...next.events[0], dateId: 'd3', venueIds: ['v3', 'v2'] };
    next.events[1] = { ...next.events[1], startMin: 610, endMin: 610 };
    const second = await writeProject(db, 'p', parse(next), { baseVersion: first.updatedAt, currentVersion: first.updatedAt });
    expect(second.rowsWritten).toBeGreaterThan(0);

    const after = await readProject(db, 'p');
    expect(after?.dates.map((d) => d.id)).toEqual(['d2', 'd3']);
    expect(after?.venues.map((v) => v.id)).toEqual(['v2', 'v3']);
    expect(after?.events.map((e) => [e.id, e.dateId, e.venueIds])).toEqual([
      ['e1', 'd3', ['v3', 'v2']],
      ['e2', 'd2', ['v2']],
      ['e3', undefined, []],
    ]);

    // 練習場複製（projectWriteStatements，整份重寫）
    const practice = await copyToPractice(db, 'p', 'p-practice');
    expect(practice?.counts.events).toBe(3);
    expect((await readProject(db, 'p-practice'))?.events.map((e) => e.dateId)).toEqual(['d3', 'd2', undefined]);
  });

  // 繞過 Zod（模擬 Worker 程式有錯）直接寫入
  const broken: [string, (d: ReturnType<typeof base>) => void, string][] = [
    ['時間超出 24:00', (d) => Object.assign(d.events[0], { endMin: 1500 }), '賽程時間超出 00:00～24:00'],
    ['時間是負數', (d) => Object.assign(d.events[0], { startMin: -10 }), '賽程時間超出 00:00～24:00'],
    ['結束早於開始', (d) => Object.assign(d.events[0], { startMin: 600, endMin: 590 }), '賽程結束時間早於開始時間'],
    ['檢錄提早超過 240 分鐘', (d) => Object.assign(d.events[0], { checkInOffsetMin: 300 }), '檢錄提早要在 0～240 分鐘'],
    ['實際時間超出', (d) => Object.assign(d.events[1], { actualEndMin: 1441 }), '實際開始／結束時間超出 00:00～24:00'],
    ['比賽日不存在', (d) => Object.assign(d.events[0], { dateId: 'd9' }), '賽程的比賽日不存在'],
    ['場地不存在', (d) => Object.assign(d.events[0], { venueIds: ['v1', 'v9'] }), '賽程的場地不存在'],
    ['司令台時段超出', (d) => Object.assign(d.dates[0].commandSlots![0], { endMin: 2000 }), '司令台時段時間超出 00:00～24:00'],
    ['賽程編號空白', (d) => Object.assign(d.events[2], { id: '' }), '賽程編號不能是空白'],
    ['場地編號空白', (d) => Object.assign(d.venues[1], { id: '' }), '場地編號不能是空白'],
    ['比賽日編號空白', (d) => Object.assign(d.dates[1], { id: '' }), '比賽日編號不能是空白'],
  ];

  it.each(broken)('Zod 漏掉時由觸發器擋下：%s（整批回復）', async (_label, mutate, message) => {
    const first = await writeProject(db, 'p', parse(base()), { currentVersion: null });
    const before = await readProject(db, 'p');
    const data = base();
    mutate(data);
    // 只寫變動：被改到的那筆才會重寫，觸發器也要擋得下
    const write = writeProject(db, 'p', data as unknown as ProjectDataParsed, { baseVersion: first.updatedAt, currentVersion: first.updatedAt });
    await expect(write).rejects.toBeInstanceOf(DataCheckError);
    await expect(write).rejects.toThrow(`資料庫檢查：${message}`);
    expect(await readProject(db, 'p')).toEqual(before);
  });
});
