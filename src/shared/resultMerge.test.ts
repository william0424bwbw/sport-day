// 存檔衝突的合併（N3）、預賽更正後的決賽名單（N4）
import { describe, expect, it } from 'vitest';
import type { ResultRow, ResultUnit } from './resultTypes';
import { finalRosterDiff, mergeResultRows, staleFinalNotice, staleFinals, updateFinalRoster, type UnitDef } from './results';

const row = (key: string, mark = '', extra: Partial<ResultRow> = {}): ResultRow => ({
  key,
  classCode: key.slice(0, 3),
  heat: null,
  lane: null,
  mark,
  status: '',
  place: null,
  ...extra,
});

const unit = (id: string, rows: ResultRow[], extra: Partial<ResultUnit> = {}): ResultUnit => ({
  id,
  status: 'draft',
  ruleId: null,
  qualifyN: null,
  rows,
  photos: [],
  updatedAt: 0,
  updatedBy: 'record',
  publishedAt: null,
  ...extra,
});

describe('mergeResultRows', () => {
  it('雲端為底；這台有輸入、雲端空的用這台的', () => {
    const cloud = [row('A', '8.1'), row('B'), row('C')];
    const mine = [row('A'), row('B', '8.5'), row('C', '', { status: 'DNS' })];
    const out = mergeResultRows(cloud, mine);
    expect(out.rows.map((r) => [r.key, r.mark, r.status])).toEqual([
      ['A', '8.1', ''],
      ['B', '8.5', ''],
      ['C', '', 'DNS'],
    ]);
    expect(out.differ).toEqual([]);
  });

  it('兩邊都有而且不同：用這台的，標出來', () => {
    const out = mergeResultRows([row('A', '8.1'), row('B', '8.3')], [row('A', '8.2'), row('B', ' 8.3 ')]);
    expect(out.rows.map((r) => r.mark)).toEqual(['8.2', '8.3']);
    expect(out.differ).toEqual(['A']);
  });

  it('名次不同也算不同；雲端沒排組道時用這台的組道', () => {
    const out = mergeResultRows([row('A', '', { place: 1 }), row('B')], [row('A', '', { place: 2 }), row('B', '', { heat: 1, lane: 3 })]);
    expect(out.rows[0].place).toBe(2);
    expect(out.differ).toEqual(['A']);
    expect(out.rows[1]).toMatchObject({ heat: 1, lane: 3 });
  });

  it('這台多出來的列：有輸入的才加；雲端整份是空的時全部用這台的', () => {
    expect(mergeResultRows([row('A')], [row('A'), row('X', '9.0'), row('Y')]).rows.map((r) => r.key)).toEqual(['A', 'X']);
    const mine = [row('A', '8.0'), row('B')];
    expect(mergeResultRows([], mine).rows).toEqual(mine);
  });
});

describe('finalRosterDiff / updateFinalRoster', () => {
  // 預賽：A 8.0、B 8.1、C 8.2、D 8.3，取前 2 名
  const heat = (marks: Record<string, string>) =>
    unit(
      '6-60M-男-heat',
      Object.entries(marks).map(([k, m]) => row(k, m)),
      { qualifyN: 2 },
    );

  it('一致 → null', () => {
    const h = heat({ A: '8.0', B: '8.1', C: '8.2' });
    expect(finalRosterDiff('60M', h, [row('B', '', { lane: 1 }), row('A', '', { lane: 2 })])).toBeNull();
  });

  it('預賽還沒有成績、決賽名單是空的 → null', () => {
    expect(finalRosterDiff('60M', heat({ A: '', B: '' }), [row('A')])).toBeNull();
    expect(finalRosterDiff('60M', heat({ A: '8.0' }), [])).toBeNull();
    expect(finalRosterDiff('60M', undefined, [row('A')])).toBeNull();
  });

  it('預賽更正：新晉級者、可移除、已有成績的不刪', () => {
    // 更正後 C 擠進前 2，B 掉出去；決賽名單原本是 A、B（B 還沒成績）
    const h = heat({ A: '8.0', B: '8.5', C: '8.1' });
    const final = [row('A', '', { heat: 1, lane: 3 }), row('B', '', { heat: 1, lane: 4 })];
    expect(finalRosterDiff('60M', h, final)).toEqual({ added: ['C'], removable: ['B'], keptWithResults: [] });
    expect(updateFinalRoster('60M', h, final)).toEqual([
      row('A', '', { heat: 1, lane: 3 }),
      { key: 'C', classCode: 'C', heat: null, lane: null, mark: '', status: '', place: null },
    ]);

    // B 已經有決賽成績：不刪
    const withMark = [row('A', '7.9', { heat: 1, lane: 3 }), row('B', '8.0', { heat: 1, lane: 4 })];
    expect(finalRosterDiff('60M', h, withMark)).toEqual({ added: ['C'], removable: [], keptWithResults: ['B'] });
    expect(updateFinalRoster('60M', h, withMark).map((r) => [r.key, r.mark, r.lane])).toEqual([
      ['A', '7.9', 3],
      ['B', '8.0', 4],
      ['C', '', null],
    ]);
  });

  it('最後一個名額同分的人還沒決定：不新增也不移除', () => {
    const h = heat({ A: '8.0', B: '8.1', C: '8.1' });
    expect(finalRosterDiff('60M', h, [row('A'), row('B')])).toBeNull();
  });

  it('staleFinals / staleFinalNotice：只看存過名單、有預賽的決賽', () => {
    const defs: UnitDef[] = [
      { id: '6-60M-男-heat', grade: 6, item: '60M', gender: '男', round: 'heat', label: '六男 60M 預賽' },
      { id: '6-60M-男-final', grade: 6, item: '60M', gender: '男', round: 'final', label: '六男 60M 決賽' },
    ];
    const h = heat({ A: '8.0', B: '8.5', C: '8.1' });
    h.id = '6-60M-男-heat';
    const units = { [h.id]: h, '6-60M-男-final': unit('6-60M-男-final', [row('A'), row('B')]) };
    expect(staleFinals(defs, units).map((s) => s.def.id)).toEqual(['6-60M-男-final']);
    expect(staleFinalNotice(defs, units)).toContain('六男 60M 決賽');
    expect(staleFinalNotice(defs, { [h.id]: h })).toBeNull();
    // 只看指定的單位
    expect(staleFinalNotice(defs, units, ['6-60M-男-heat'])).toBeNull();
    expect(staleFinalNotice(defs, units, ['6-60M-男-final'])).toContain('六男 60M 決賽');
  });
});
