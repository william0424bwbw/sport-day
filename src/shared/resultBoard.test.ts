import { describe, expect, it } from 'vitest';
import { DEFAULT_SCORING_RULES } from './competition';
import { boardDefs, boardTable, championBoard, championTitle, groupByDay, newestUnitId, parseGradeMode, publishedOfGrade, updatedAgo } from './resultBoard';
import type { Day, ScheduleEvent } from './types';
import type { UnitDef } from './results';
import type { ResultRow, ResultUnit } from './resultTypes';

const rules = DEFAULT_SCORING_RULES;
const row = (key: string, classCode: string, mark: string, extra: Partial<ResultRow> = {}): ResultRow => ({
  key, classCode, heat: null, lane: null, mark, status: '', place: null, ...extra,
});
const unit = (id: string, rows: ResultRow[], status: 'draft' | 'published' = 'published', publishedAt = 1, extra: Partial<ResultUnit> = {}): ResultUnit => ({
  id, status, ruleId: null, qualifyN: null, rows, photos: [], updatedAt: 1, updatedBy: 'admin', publishedAt: status === 'published' ? publishedAt : null, ...extra,
});
const def = (id: string, label: string): UnitDef => {
  const [g, item, gender, round] = id.split('-');
  return { id, grade: Number(g), item, gender: gender as UnitDef['gender'], round: round as UnitDef['round'], label };
};

describe('parseGradeMode / updatedAgo / championTitle', () => {
  it('網址參數', () => {
    expect(parseGradeMode('results')).toBe('results');
    expect(parseGradeMode('champion')).toBe('champion');
    expect(parseGradeMode('x')).toBeNull();
    expect(parseGradeMode(null)).toBeNull();
  });
  it('幾分鐘前更新', () => {
    expect(updatedAgo(100_000, null)).toBe('還沒有讀取');
    expect(updatedAgo(100_000, 90_000)).toBe('剛剛更新');
    expect(updatedAgo(10 * 60_000, 60_000)).toBe('9 分鐘前更新');
    expect(updatedAgo(3 * 3_600_000, 0)).toBe('3 小時前更新');
  });
  it('冠亞季殿：有得分才給，同名次同稱號', () => {
    expect(championTitle({ rank: 1, points: 10 })).toBe('冠軍');
    expect(championTitle({ rank: 4, points: 1 })).toBe('殿軍');
    expect(championTitle({ rank: 5, points: 1 })).toBeNull();
    expect(championTitle({ rank: 1, points: 0 })).toBeNull();
  });
});

describe('publishedOfGrade / boardDefs', () => {
  it('只列這個年級已公布的，最新的在前；defs 沒有的單位也補上', () => {
    const defs = [def('6-60M-男-final', '六男 60M')];
    const units = [
      unit('6-60M-男-final', [], 'published', 10),
      unit('6-壘球擲遠-女-final', [], 'published', 30),
      unit('6-100M-女-final', [], 'draft'),
      unit('5-60M-男-final', [], 'published', 50),
    ];
    const list = publishedOfGrade(defs, units, 6);
    expect(list.map((x) => x.def.id)).toEqual(['6-壘球擲遠-女-final', '6-60M-男-final']);
    expect(list[0].def.label).toBe('六女 壘球擲遠');
  });
  it('補上的決賽有預賽時標「決賽」', () => {
    const d = boardDefs([], [unit('6-60M-男-heat', []), unit('6-60M-男-final', [])]);
    expect(d.map((x) => x.label)).toEqual(['六男 60M 預賽', '六男 60M 決賽']);
    expect(boardDefs([], [unit('3-大隊接力-全-final', [])])[0].label).toBe('三年級 大隊接力');
  });
});

describe('boardTable', () => {
  it('決賽：得分名次在前（同分都列），其他和棄權放後面', () => {
    const u = unit('6-60M-男-final', [
      row('a', '601', '8.1'),
      row('b', '602', '8.3'),
      row('c', '603', '8"30'),
      row('d', '604', '8.5'),
      row('e', '605', '8.6'),
      row('f', '606', '8.7'),
      row('g', '607', '8.8'),
      row('h', '608', '', { status: 'DNS' }),
    ]);
    const t = boardTable(def(u.id, '六男 60M 決賽'), u, rules);
    expect(t.main.map((r) => [r.key, r.place, r.points])).toEqual([
      ['a', 1, 7], ['b', 2, 4.5], ['c', 2, 4.5], ['d', 4, 3], ['e', 5, 2], ['f', 6, 1],
    ]);
    expect(t.main[2]).toMatchObject({ tie: true, mark: '8.30' });
    expect(t.rest.map((r) => [r.key, r.place, r.mark])).toEqual([['g', null, '8.80'], ['h', null, '棄權']]); // 第 7 名以後不排名次（12/14）
  });
  it('預賽：晉級者在前', () => {
    const u = unit('6-60M-男-heat', [row('a', '601', '8.1'), row('b', '602', '8.9'), row('c', '603', '8.5')], 'published', 1, { qualifyN: 2 });
    const t = boardTable(def(u.id, '六男 60M 預賽'), u, rules);
    expect(t.main.map((r) => r.key)).toEqual(['a', 'c']);
    expect(t.main.every((r) => r.qualified && r.points === null)).toBe(true);
    expect(t.rest.map((r) => [r.key, r.place])).toEqual([['b', null]]); // 沒晉級的不顯示名次（12/14）
  });
  it('沒得名、沒晉級的照成績記錄表順序（班級、編號），不照成績（12/14）', () => {
    const fin = unit('6-60M-男-final', [
      row('a', '601', '8.1'), row('b', '602', '8.2'), row('c', '603', '8.3'), row('d', '604', '8.4'),
      row('e', '605', '8.5'), row('f', '606', '8.6'),
      row('i', '609', '8.7'), row('h', '608', '9.9'), row('g', '607', '8.8'),
    ]);
    const t = boardTable(def(fin.id, '六男 60M 決賽'), fin, rules);
    // 照記錄表順序（607、608、609），第 7 名以後不排名次（12/14）
    expect(t.rest.map((r) => [r.classCode, r.place])).toEqual([['607', null], ['608', null], ['609', null]]);

    const heat = unit('6-60M-男-heat', [row('a', '601', '9.5'), row('b', '602', '8.1'), row('c', '603', '9.1')], 'published', 1, { qualifyN: 1 });
    expect(boardTable(def(heat.id, '六男 60M 預賽'), heat, rules).rest.map((r) => r.classCode)).toEqual(['601', '603']);
  });
});

describe('championBoard', () => {
  it('只算已公布的決賽；全部班級都列（0 分）；同分比金牌', () => {
    const defs = [def('6-60M-男-heat', '六男 60M 預賽'), def('6-60M-男-final', '六男 60M 決賽'), def('6-4×100接力-女-final', '六女 4×100接力'), def('6-壘球擲遠-男-final', '六男 壘球擲遠')];
    const units = [
      // 預賽不算分
      unit('6-60M-男-heat', [row('x', '603', '7.0')]),
      // 個人 7,5,4…：601 第 1（7）、602 第 2（5）
      unit('6-60M-男-final', [row('a', '601', '8.1'), row('b', '602', '8.3')]),
      // 團體 10,6,4,2：602 第 1（10）、601 第 3（4）、604 第 2（6）
      unit('6-4×100接力-女-final', [row('r2', '602', '60.0'), row('r4', '604', '61.0'), row('r1', '601', '62.0')]),
      // 未公布不算
      unit('6-壘球擲遠-男-final', [row('s', '603', '40')], 'draft'),
    ];
    const b = championBoard(6, defs, units, rules, ['601', '602', '603', '604']);
    // 601：7+4=11（金 1、銅 1）；602：5+10=15（金 1、銀 1）；604：6；603：0
    expect(b.ranking.map((c) => [c.classCode, c.points, c.rank])).toEqual([
      ['602', 15, 1], ['601', 11, 2], ['604', 6, 3], ['603', 0, 4],
    ]);
    expect(b.published).toBe(2);
    expect(b.total).toBe(3);
  });
  it('積分相同時金牌多的在前', () => {
    const defs = [def('6-60M-男-final', ''), def('6-60M-女-final', '')];
    const units = [
      // 601 第 1（7）；602 第 2（5）+ 第 6（1）+ … 讓 602 也是 7 分但沒有金牌
      unit('6-60M-男-final', [row('a', '601', '8.1'), row('b', '602', '8.3'), row('c', '603', '8.4')]),
      unit('6-60M-女-final', [row('d', '603', '8.1'), row('e', '604', '8.2'), row('f', '605', '8.3'), row('g', '606', '8.4'), row('h', '607', '8.5'), row('i', '602', '8.6')]),
    ];
    // 601 = 7（金 1）；602 = 5 + 1 = 6；603 = 4 + 7 = 11
    const b = championBoard(6, defs, units, rules, []);
    expect(b.ranking.slice(0, 2).map((c) => c.classCode)).toEqual(['603', '601']);
    // 改成 602 也拿 7 分：第 2（5）+ 第 5（2）
    units[1].rows[4].classCode = '602';
    units[1].rows[5].classCode = '608';
    const t = championBoard(6, defs, units, rules, []);
    const r601 = t.ranking.find((c) => c.classCode === '601')!;
    const r602 = t.ranking.find((c) => c.classCode === '602')!;
    expect([r601.points, r602.points]).toEqual([7, 7]);
    expect(r601.rank).toBeLessThan(r602.rank);
  });
});

describe('groupByDay / newestUnitId', () => {
  const days: Day[] = [
    { id: 'd1', label: '12/14 (一) 立定跳遠', category: '會前賽' },
    { id: 'd2', label: '12/19 (五) 運動會' },
  ];
  const ev = (id: string, dateId: string, startMin: number, title: string): ScheduleEvent =>
    ({ id, dateId, venueIds: [], startMin, endMin: startMin + 30, title, audienceIds: ['六年級'] }) as unknown as ScheduleEvent;
  const events = [
    ev('a', 'd2', 600, '六年級 60M 決賽'),
    ev('b', 'd2', 480, '六年級 60M 預賽'),
    ev('c', 'd1', 500, '六年級 立定跳遠'),
  ];
  it('同時間或沒有公布時間：依比賽日、開始時間；對不到賽程的放最後「其他」', () => {
    const defs = [def('6-60M-男-heat', '六男 60M 預賽'), def('6-60M-男-final', '六男 60M 決賽'), def('6-立定跳遠-女-final', '六女 立定跳遠'), def('6-跳高-男-final', '六男 跳高')];
    const same = defs.map((d) => unit(d.id, [], 'published', 10));
    const g1 = groupByDay(publishedOfGrade(defs, same, 6), defs, events, days);
    expect(g1.map((g) => [g.day?.id ?? null, g.units.map((x) => x.def.id)])).toEqual([
      ['d1', ['6-立定跳遠-女-final']],
      ['d2', ['6-60M-男-heat', '6-60M-男-final']],
      [null, ['6-跳高-男-final']],
    ]);
    // 沒有公布時間的放在有時間的後面
    const mixed = defs.map((d) => unit(d.id, [], 'published', 10, d.id === '6-60M-男-heat' ? { publishedAt: null } : {}));
    const g2 = groupByDay(publishedOfGrade(defs, mixed, 6), defs, events, days);
    expect(g2.find((g) => g.day?.id === 'd2')!.units.map((x) => x.def.id)).toEqual(['6-60M-男-final', '6-60M-男-heat']);
  });
  it('最新公布的在最上面：比賽日、同一天的項目都依公布時間由新到舊', () => {
    const defs = [def('6-60M-男-heat', '六男 60M 預賽'), def('6-60M-男-final', '六男 60M 決賽'), def('6-立定跳遠-女-final', '六女 立定跳遠'), def('6-跳高-男-final', '六男 跳高')];
    const units = [
      unit('6-60M-男-final', [], 'published', 40),
      unit('6-60M-男-heat', [], 'published', 10),
      unit('6-立定跳遠-女-final', [], 'published', 5),
      unit('6-跳高-男-final', [], 'published', 30),
    ];
    const list = publishedOfGrade(defs, units, 6);
    const groups = groupByDay(list, defs, events, days);
    expect(groups.map((g) => [g.day?.id ?? null, g.units.map((x) => x.def.id)])).toEqual([
      ['d2', ['6-60M-男-final', '6-60M-男-heat']],
      [null, ['6-跳高-男-final']],
      ['d1', ['6-立定跳遠-女-final']],
    ]);
    expect(newestUnitId(list)).toBe('6-60M-男-final');
    expect(newestUnitId([])).toBeNull();
  });
});
