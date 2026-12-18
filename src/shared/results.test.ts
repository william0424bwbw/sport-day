import { describe, expect, it } from 'vitest';
import { DEFAULT_SCORING_RULES, formatPoints } from './competition';
import type { ResultRow, ResultUnit } from './resultTypes';
import {
  capRanks,
  placeLimitOfUnit,
  awards,
  classPoints,
  defaultRows,
  displayMark,
  finalRowsFromHeat,
  formatMark,
  isTeamItem,
  itemKind,
  parseMark,
  qualifiers,
  rankClasses,
  rankRows,
  resultUnits,
  ruleFor,
  type UnitDef,
} from './results';
import type { RosterEntry } from './roster';
import type { ScheduleEvent } from './types';

const entry = (classCode: string, item: string, gender: '男' | '女', slot = 1): RosterEntry => ({
  id: `${classCode}-${item}-${gender}-${slot}`,
  classCode,
  grade: Number(classCode[0]),
  item,
  gender,
  slot,
  reserve: item === '4×100接力' && slot > 4,
  seat: null,
  name: '假名',
});

const ev = (title: string, audienceIds?: string[]): ScheduleEvent =>
  ({ id: title, dateId: 'd1', venueIds: [], startMin: 480, endMin: 540, title, ...(audienceIds ? { audienceIds } : {}) }) as unknown as ScheduleEvent;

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
  status: 'published',
  ruleId: null,
  qualifyN: null,
  rows,
  photos: [],
  updatedAt: 0,
  updatedBy: 'record',
  publishedAt: 1,
  ...extra,
});

const places = (r: ReturnType<typeof rankRows>) => Object.fromEntries(Object.entries(r).map(([k, v]) => [k, v.place]));

describe('itemKind / isTeamItem', () => {
  it('徑賽、田賽、團體', () => {
    for (const it of ['60M', '100M', '4×100接力', '大隊接力']) expect(itemKind(it), it).toBe('track');
    for (const it of ['立定跳遠', '網球擲遠', '壘球擲遠', '跳高', '跳遠']) expect(itemKind(it), it).toBe('field');
    expect(isTeamItem('4×100接力')).toBe(true);
    expect(isTeamItem('大隊接力')).toBe(true);
    expect(isTeamItem('60M')).toBe(false);
  });
});

describe('parseMark / formatMark', () => {
  it('徑賽的各種寫法', () => {
    expect(parseMark('60M', '8.53')).toBe(8.53);
    expect(parseMark('60M', '8"53')).toBe(8.53);
    expect(parseMark('60M', "8''53")).toBe(8.53);
    expect(parseMark('60M', '8秒53')).toBe(8.53);
    expect(parseMark('60M', '８．５３')).toBe(8.53);
    expect(parseMark('60M', ' 9 ')).toBe(9);
    expect(parseMark('大隊接力', '1:05.3')).toBe(65.3);
    expect(parseMark('大隊接力', '1\'05"3')).toBe(65.3);
    expect(parseMark('大隊接力', '1分05秒3')).toBe(65.3);
    expect(parseMark('大隊接力', '２：１０')).toBe(130);
  });

  it('田賽的各種寫法', () => {
    expect(parseMark('跳遠', '3.45')).toBe(3.45);
    expect(parseMark('跳遠', '3m45')).toBe(3.45);
    expect(parseMark('跳遠', '3公尺45')).toBe(3.45);
    expect(parseMark('跳遠', '3m5')).toBe(3.05);
    expect(parseMark('壘球擲遠', '25.6')).toBe(25.6);
    expect(parseMark('跳高', '１.２０')).toBe(1.2);
    expect(parseMark('立定跳遠', '165cm')).toBe(1.65);
    expect(parseMark('立定跳遠', '165公分')).toBe(1.65);
  });

  it('空白 → null；看不懂 → invalid', () => {
    expect(parseMark('60M', '')).toBeNull();
    expect(parseMark('跳遠', '  ')).toBeNull();
    expect(parseMark('60M', 'abc')).toBe('invalid');
    expect(parseMark('60M', '1:75')).toBe('invalid');
    expect(parseMark('60M', '0')).toBe('invalid');
    expect(parseMark('跳遠', '3.4.5')).toBe('invalid');
  });

  it('顯示寫法', () => {
    expect(formatMark('60M', 8.5)).toBe('8.50');
    expect(formatMark('大隊接力', 65.3)).toBe('1:05.30');
    expect(formatMark('大隊接力', 130)).toBe('2:10.00');
    expect(formatMark('跳遠', 3.4)).toBe('3.40');
    expect(formatMark('壘球擲遠', 61.25)).toBe('61.25');
    expect(displayMark('60M', '8"5')).toBe('8.50');
    expect(displayMark('60M', '??')).toBe('??');
  });
});

describe('rankRows', () => {
  it('徑賽時間少的在前；同成績同名次（1、2、2、4）', () => {
    const r = rankRows('60M', [row('a', '9.1'), row('b', '8.5'), row('c', '9.1'), row('d', '9.8')]);
    expect(places(r)).toEqual({ b: 1, a: 2, c: 2, d: 4 });
    expect(r.a.tie && r.c.tie).toBe(true);
    expect(r.b.tie).toBe(false);
    expect(r.b.auto).toBe(true);
  });

  it('田賽距離大的在前；寫法不同但成績一樣也算同分', () => {
    const r = rankRows('跳遠', [row('a', '3.2'), row('b', '3m45'), row('c', '3.45')]);
    expect(places(r)).toEqual({ b: 1, c: 1, a: 3 });
  });

  it('有 status、沒成績、看不懂的不排名', () => {
    const r = rankRows('60M', [row('a', '9.1', { status: 'DQ' }), row('b', ''), row('c', 'xx'), row('d', '9.5')]);
    expect(places(r)).toEqual({ a: null, b: null, c: null, d: 1 });
  });

  it('手填名次為準，自動名次跳過被佔走的', () => {
    const r = rankRows('60M', [row('a', '8.0', { place: 1 }), row('b', '8.0', { place: 2 }), row('c', '8.5'), row('d', '9.0')]);
    expect(r.a).toEqual({ place: 1, tie: false, auto: false });
    expect(r.b).toEqual({ place: 2, tie: false, auto: false });
    expect(places(r)).toMatchObject({ c: 3, d: 4 });
  });

  it('只手填同分中的一位：另一位往後排', () => {
    const r = rankRows('60M', [row('a', '8.0', { place: 1 }), row('b', '8.0'), row('c', '8.5')]);
    expect(places(r)).toEqual({ a: 1, b: 2, c: 3 });
    expect(r.b.tie).toBe(false);
  });

  it('有 status 但手填名次也照手填；兩列手填同名次標同分', () => {
    const r = rankRows('60M', [row('a', '', { status: 'DNF', place: 3 }), row('b', '8.0', { place: 1 }), row('c', '8.1', { place: 1 })]);
    expect(r.a).toEqual({ place: 3, tie: false, auto: false });
    expect(r.b.tie && r.c.tie).toBe(true);
  });
});

describe('qualifiers', () => {
  const heat = [
    row('a', '8.1', { heat: 1 }),
    row('b', '8.4', { heat: 1 }),
    row('c', '8.2', { heat: 2 }),
    row('d', '8.4', { heat: 2 }),
    row('e', '8.9', { heat: 2 }),
    row('f', '', { heat: 1, status: 'DNS' }),
  ];

  it('全部小組合併取前 n 名', () => {
    expect(qualifiers('60M', heat, 2)).toEqual({ qualified: ['a', 'c'], tieAtCutoff: [], tieByHeat: [] });
    expect(qualifiers('60M', heat, 6)).toEqual({ qualified: ['a', 'c', 'b', 'd', 'e'], tieAtCutoff: [], tieByHeat: [] });
  });

  it('第 n 名同分：依分組先後（前面的組先）補滿，tieByHeat 列出同分的人', () => {
    // b（第 1 組）和 d（第 2 組）同為 8.4：第 1 組的 b 晉級
    expect(qualifiers('60M', heat, 3)).toEqual({ qualified: ['a', 'c', 'b'], tieAtCutoff: [], tieByHeat: ['b', 'd'] });
    // 輸入順序不同，結果一樣（看組別，不看順序）
    expect(qualifiers('60M', [...heat].reverse(), 3).qualified).toEqual(['a', 'c', 'b']);
    // 同分剛好都在 n 名內就不算
    expect(qualifiers('60M', heat, 4)).toEqual({ qualified: ['a', 'c', 'b', 'd'], tieAtCutoff: [], tieByHeat: [] });
  });

  it('管理者手填名次後分出晉級', () => {
    const fixed = heat.map((r) => (r.key === 'd' ? { ...r, place: 3 } : r.key === 'b' ? { ...r, place: 4 } : r));
    expect(qualifiers('60M', fixed, 3)).toEqual({ qualified: ['a', 'c', 'd'], tieAtCutoff: [], tieByHeat: [] });
  });
});

describe('resultUnits', () => {
  const entries = [
    entry('601', '60M', '男', 1),
    entry('602', '60M', '男', 2),
    entry('601', '60M', '女'),
    entry('601', '4×100接力', '女', 1),
    entry('601', '4×100接力', '男', 5), // 只有候補：不算
    entry('501', '壘球擲遠', '女'),
    entry('601', '跳遠', '男'),
  ];

  it('沒有預賽：每個項目只有 final，標籤不寫輪次', () => {
    const defs = resultUnits(entries, [], {});
    expect(defs.map((d) => d.label)).toEqual(['五女 壘球擲遠', '六女 60M', '六男 60M', '六男 跳遠', '六女 4×100接力']);
    expect(defs[0]).toEqual({ id: '5-壘球擲遠-女-final', grade: 5, item: '壘球擲遠', gender: '女', round: 'final', label: '五女 壘球擲遠' });
  });

  it('有預賽：heat、final 兩個；田賽仍只有 final；大隊接力看賽程', () => {
    const events = [
      ev('60M 徑賽預賽', ['六年級']),
      ev('五、六年級 400M 接力預賽', ['五年級', '六年級']),
      ev('五、六年級男子組 跳遠預賽', ['五年級', '六年級']),
      ev('三年級 大隊接力決賽', ['三年級']),
    ];
    const defs = resultUnits(entries, events, { 3: ['301', '302'] });
    expect(defs.map((d) => d.label)).toEqual([
      '三年級 大隊接力',
      '五女 壘球擲遠',
      '六女 60M 預賽',
      '六女 60M 決賽',
      '六男 60M 預賽',
      '六男 60M 決賽',
      '六男 跳遠',
      '六女 4×100接力 預賽',
      '六女 4×100接力 決賽',
    ]);
    expect(defs[0].id).toBe('3-大隊接力-全-final');
    expect(defs[2].id).toBe('6-60M-女-heat');
  });

  it('預賽只看標題的性別與年級', () => {
    const defs = resultUnits(entries, [ev('六年級女子組 60M 預賽', ['六年級']), ev('五年級 100M 預賽', ['五年級'])], {});
    expect(defs.filter((d) => d.round === 'heat').map((d) => d.id)).toEqual(['6-60M-女-heat']);
  });

  it('對列接力：看賽程標題的年級，只有決賽、性別「全」、團體項目（積分同大隊接力）、徑賽比時間', () => {
    const defs = resultUnits([], [ev('一年級 對列接力', ['一年級']), ev('二年級 對列接力', ['二年級'])], { 1: ['101', '102'], 2: ['201'] });
    expect(defs.map((d) => [d.id, d.label])).toEqual([
      ['1-對列接力-全-final', '一年級 對列接力'],
      ['2-對列接力-全-final', '二年級 對列接力'],
    ]);
    expect(isTeamItem('對列接力')).toBe(true);
    expect(itemKind('對列接力')).toBe('track');
    expect(parseMark('對列接力', '2:15.3')).toBe(135.3);
  });

  it('沒有班級的年級不列大隊接力', () => {
    expect(resultUnits([], [ev('三年級 大隊接力', ['三年級'])], { 3: [] })).toEqual([]);
  });
});

describe('defaultRows', () => {
  const entries = [
    entry('601', '60M', '男', 1),
    entry('601', '60M', '男', 2),
    entry('602', '60M', '男', 1),
    entry('603', '60M', '男', 1),
    entry('602', '4×100接力', '女', 1),
    entry('602', '4×100接力', '女', 2),
    entry('601', '4×100接力', '女', 1),
    entry('603', '4×100接力', '女', 5),
  ];
  const def = (item: string, gender: '男' | '女' | '全', grade = 6): UnitDef => ({ id: `${grade}-${item}-${gender}-final`, grade, item, gender, round: 'final', label: '' });

  it('個人項目：每位選手，依組、道排序（沒抽籤的放最後）', () => {
    const rows = defaultRows(def('60M', '男'), entries, { '601-60M-男-1': '2-3', '601-60M-男-2': '3-1', '602-60M-男-1': '1-4' }, []);
    expect(rows.map((r) => [r.key, r.heat, r.lane])).toEqual([
      ['602-60M-男-1', 1, 4],
      ['601-60M-男-1', 2, 3],
      ['601-60M-男-2', 3, 1],
      ['603-60M-男-1', null, null],
    ]);
    expect(rows[0]).toMatchObject({ classCode: '602', mark: '', status: '', place: null });
  });

  it('接力：一班一列（不含只有候補的班）', () => {
    const rows = defaultRows(def('4×100接力', '女'), entries, { '602-4×100接力-女-1': '1' }, []);
    expect(rows.map((r) => [r.key, r.heat, r.lane])).toEqual([
      ['602-4×100接力-女', null, 1],
      ['601-4×100接力-女', null, null],
    ]);
  });

  it('對列接力：每一班，不抽籤，道次 = 班級順序', () => {
    const rows = defaultRows(def('對列接力', '全', 1), [], {}, ['101', '102', '103']);
    expect(rows.map((r) => [r.key, r.heat, r.lane])).toEqual([
      ['101-對列接力-全', null, 1],
      ['102-對列接力-全', null, 2],
      ['103-對列接力-全', null, 3],
    ]);
  });

  it('大隊接力：每一班', () => {
    const rows = defaultRows(def('大隊接力', '全', 3), [], { '302-大隊接力-全-1': '1-1', '301-大隊接力-全-1': 'x' }, ['301', '302']);
    expect(rows.map((r) => [r.key, r.heat, r.lane])).toEqual([
      ['302-大隊接力-全', 1, 1],
      ['301-大隊接力-全', null, null],
    ]);
  });

  it('田賽沒有組道，用班級順序編號（601 第 1 位 = 1 號）', () => {
    const rows = defaultRows(def('跳遠', '男'), [entry('601', '跳遠', '男')], {}, []);
    expect(rows).toEqual([{ key: '601-跳遠-男-1', classCode: '601', heat: null, lane: 1, mark: '', status: '', place: null }]);
  });
});

describe('finalRowsFromHeat', () => {
  it('晉級者依預賽名次，組道清空', () => {
    const heat = unit('6-60M-男-heat', [row('601-60M-男-1', '8.4', { heat: 1, lane: 2 }), row('602-60M-男-1', '8.1', { heat: 2, lane: 1 }), row('603-60M-男-1', '9.0', { heat: 1, lane: 3 })], {
      qualifyN: 2,
    });
    expect(finalRowsFromHeat('60M', heat)).toEqual([
      { key: '602-60M-男-1', classCode: '602', heat: null, lane: null, mark: '', status: '', place: null },
      { key: '601-60M-男-1', classCode: '601', heat: null, lane: null, mark: '', status: '', place: null },
    ]);
  });
});

describe('ruleFor / awards / classPoints / rankClasses', () => {
  const rules = DEFAULT_SCORING_RULES;
  const d60: UnitDef = { id: '6-60M-男-final', grade: 6, item: '60M', gender: '男', round: 'final', label: '六男 60M' };
  const relay: UnitDef = { id: '6-4×100接力-女-final', grade: 6, item: '4×100接力', gender: '女', round: 'final', label: '六女 4×100接力' };

  it('計分規則：單位指定 → 團體 team4、個人 individual6 → 第一條', () => {
    expect(ruleFor(d60, null, rules).id).toBe('individual6');
    expect(ruleFor(relay, null, rules).id).toBe('team4');
    expect(ruleFor(d60, { ruleId: 'individual4' }, rules).id).toBe('individual4');
    expect(ruleFor(d60, { ruleId: 'nope' }, rules).id).toBe('individual6');
    expect(ruleFor(d60, null, [{ id: 'x', label: 'x', points: [3] }]).id).toBe('x');
  });

  it('計分規則：跳高、跳遠預設用個人前四名 5-3-2-1（學校規則；12/18 504 總錦標多算）', () => {
    const jump: UnitDef = { id: '5-跳高-女-final', grade: 5, item: '跳高', gender: '女', round: 'final', label: '五女 跳高' };
    expect(ruleFor(jump, null, rules).id).toBe('individual4');
    expect(ruleFor({ item: '跳遠' }, null, rules).points).toEqual([5, 3, 2, 1]);
    expect(ruleFor({ item: '壘球擲遠' }, null, rules).id).toBe('individual6');
    expect(ruleFor(jump, { ruleId: 'individual6' }, rules).id).toBe('individual6');
    // 504 實例：跳高三班並列第 2 → 各得 (3+2+1)/3 = 2
    const u = unit(jump.id, [row('507', '0.95', { place: 1 }), row('502', '0.90', { place: 2 }), row('504', '0.90', { place: 2 }), row('510', '0.90', { place: 2 })]);
    expect(awards(jump, u, rules).map((a) => [a.classCode, a.points])).toEqual([
      ['507', 5],
      ['502', 2],
      ['504', 2],
      ['510', 2],
    ]);
  });

  it('頒獎名單：取規則的名次數，同分都列入、平均分攤佔掉的名次分數', () => {
    const u = unit(relay.id, [row('601', '55.1'), row('602', '53.0'), row('603', '55.1'), row('604', '56'), row('605', '57')]);
    expect(awards(relay, u, rules)).toEqual([
      { place: 1, rowKey: '602', classCode: '602', mark: '53.00', points: 10 },
      { place: 2, rowKey: '601', classCode: '601', mark: '55.10', points: 5 },
      { place: 2, rowKey: '603', classCode: '603', mark: '55.10', points: 5 },
      { place: 4, rowKey: '604', classCode: '604', mark: '56.00', points: 2 },
    ]);
  });

  it('班級積分只算已公布的決賽；總錦標依積分、金銀銅牌排', () => {
    const heatDef: UnitDef = { ...d60, id: '6-60M-男-heat', round: 'heat' };
    const units = [
      unit(d60.id, [row('601-60M-男-1', '8.0'), row('602-60M-男-1', '8.2'), row('603-60M-男-1', '8.3'), row('601-60M-男-2', '8.4')]),
      unit(relay.id, [row('602', '58'), row('603', '59'), row('601', '60')]),
      unit(heatDef.id, [row('604-60M-男-1', '7.0')]),
      unit('5-跳遠-男-final', [row('501-跳遠-男-1', '3.0')], { status: 'draft' }),
    ];
    const defs: UnitDef[] = [d60, relay, heatDef, { ...d60, id: '5-跳遠-男-final', grade: 5, item: '跳遠' }];
    const pts = classPoints(defs, units, rules);
    expect(pts).toEqual({
      '601': { points: 7 + 3 + 4, gold: 1, silver: 0, bronze: 1 },
      '602': { points: 5 + 10, gold: 1, silver: 1, bronze: 0 },
      '603': { points: 4 + 6, gold: 0, silver: 1, bronze: 1 },
    });
    expect(rankClasses(6, pts).map((c) => [c.classCode, c.rank])).toEqual([
      ['602', 1],
      ['601', 2],
      ['603', 3],
    ]);
    expect(rankClasses(5, pts)).toEqual([]);
  });

  it('總錦標同分比金、銀、銅牌；全部一樣同名次', () => {
    const pts = {
      '601': { points: 10, gold: 0, silver: 2, bronze: 0 },
      '602': { points: 10, gold: 1, silver: 0, bronze: 0 },
      '603': { points: 10, gold: 0, silver: 2, bronze: 0 },
      '604': { points: 3, gold: 0, silver: 0, bronze: 1 },
    };
    expect(rankClasses(6, pts).map((c) => [c.classCode, c.rank])).toEqual([
      ['602', 1],
      ['601', 2],
      ['603', 2],
      ['604', 4],
    ]);
  });
});

describe('決賽自動名次（只填成績，不用填名次）', () => {
  const rules = DEFAULT_SCORING_RULES;
  it('徑賽決賽：時間越少越前面；同成績同名次；棄權、未完成、犯規沒有名次', () => {
    const rows = [
      row('601-a', '8.30'),
      row('602-a', '8.10'),
      row('603-a', '8.30'),
      row('604-a', '', { status: 'DNS' }),
      row('605-a', '8.90'),
      row('606-a', '8.20', { status: 'DQ' }),
    ];
    expect(places(rankRows('60M', rows))).toEqual({ '601-a': 2, '602-a': 1, '603-a': 2, '604-a': null, '605-a': 4, '606-a': null });
  });
  it('田賽決賽：越遠越前面，名次不用手填；沒有成績的不排', () => {
    const rows = [row('601-a', '3.10'), row('602-a', '3.55'), row('603-a', ''), row('604-a', '3.55'), row('605-a', '2.9')];
    expect(places(rankRows('跳遠', rows))).toEqual({ '601-a': 3, '602-a': 1, '603-a': null, '604-a': 1, '605-a': 4 });
  });
  it('頒獎、積分用算出來的名次（同名次平均分攤）', () => {
    const u = unit('6-跳遠-女-final', [row('601-a', '3.10'), row('602-a', '3.55'), row('604-a', '3.55')]);
    expect(awards({ item: '跳遠' }, u, rules).map((a) => [a.classCode, a.place, a.points])).toEqual([
      ['602', 1, 4],
      ['604', 1, 4],
      ['601', 3, 2],
    ]);
  });
  it('使用者 12/17 的例子：5-3-2-1 三人並列第 1 各 3.33；三人並列第 2 各 2 分', () => {
    const four = { item: '跳遠' };
    const rule = [{ id: 'individual4', label: '前四名', points: [5, 3, 2, 1] }];
    const first = unit('5-跳遠-男-final', [row('501-a', '3.5'), row('502-a', '3.5'), row('503-a', '3.5'), row('504-a', '3.0')]);
    const a = awards(four, first, rule);
    expect(a.slice(0, 3).every((x) => Math.abs(x.points - 10 / 3) < 1e-9)).toBe(true);
    expect(a[3]).toMatchObject({ place: 4, points: 1 });
    expect(formatPoints(a[0].points)).toBe('3.33');
    const second = unit('5-跳遠-女-final', [row('501-b', '3.6'), row('502-b', '3.5'), row('503-b', '3.5'), row('504-b', '3.5')]);
    expect(awards(four, second, rule).map((x) => x.points)).toEqual([5, 2, 2, 2]);
    // 三班各拿 10/3 三次：總分 10，和拿 10 分的班同分（不會因浮點誤差分出高低）
    const pts = classPoints(
      [0, 1, 2].map((i): UnitDef => ({ id: `5-x${i}-男-final`, grade: 5, item: '跳遠', gender: '男', round: 'final', label: '五男跳遠' })),
      [0, 1, 2].map((i) => unit(`5-x${i}-男-final`, [row('501-' + i, '3.5'), row('502-' + i, '3.5'), row('503-' + i, '3.5')])),
      rule,
    );
    expect(rankClasses(5, { ...pts, '504': { points: 10, gold: 3, silver: 0, bronze: 0 } }).map((c) => c.rank)).toEqual([1, 1, 1, 1]);
  });
});

describe('決賽名次只排到得獎名次（12/14）', () => {
  const r = (key: string, mark: string): ResultRow => ({ key, classCode: '601', heat: 1, lane: 1, mark, status: '', place: null });
  const fin = { item: '60M', round: 'final' as const };
  const places = (rows: ResultRow[], unlocked = false) => {
    const limit = placeLimitOfUnit(fin, null, DEFAULT_SCORING_RULES, { byRule: {}, byItem: {}, ...(unlocked ? { unlocked: true } : {}) });
    const ranks = capRanks(rankRows('60M', rows), limit);
    return rows.map((x) => ranks[x.key].place);
  };
  const marks = (...m: string[]) => m.map((v, i) => r(`k${i}`, v));

  it('前 6 名照排，第 7 名以後不排', () => {
    expect(places(marks('8.1', '8.2', '8.3', '8.4', '8.5', '8.6', '8.7', '8.8'))).toEqual([1, 2, 3, 4, 5, 6, null, null]);
  });
  it('第 5 名兩人並列：沒有第 6 名', () => {
    expect(places(marks('8.1', '8.2', '8.3', '8.4', '8.5', '8.5', '8.7'))).toEqual([1, 2, 3, 4, 5, 5, null]);
  });
  it('第 3 名三人並列：下一位第 6 名照排', () => {
    expect(places(marks('8.1', '8.2', '8.3', '8.3', '8.3', '8.6', '8.7'))).toEqual([1, 2, 3, 3, 3, 6, null]);
  });
  it('第 6 名三人並列：三個都是第 6 名', () => {
    expect(places(marks('8.1', '8.2', '8.3', '8.4', '8.5', '8.6', '8.6', '8.6', '8.9'))).toEqual([1, 2, 3, 4, 5, 6, 6, 6, null]);
  });
  it('打開（不限）、預賽：排到最後', () => {
    expect(places(marks('8.1', '8.2', '8.3', '8.4', '8.5', '8.6', '8.7'), true)).toEqual([1, 2, 3, 4, 5, 6, 7]);
    expect(placeLimitOfUnit({ item: '60M', round: 'heat' }, null, DEFAULT_SCORING_RULES)).toBeNull();
  });
  it('手動填超過的名次也不算', () => {
    const rows = marks('8.1', '8.2');
    rows[1] = { ...rows[1], place: 8 };
    expect(places(rows)).toEqual([1, null]);
  });
});
