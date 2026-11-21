import { describe, expect, it } from 'vitest';
import { classAwardNotice, hiddenFinalIds, withoutEvents, awardItemText, type ClassAwardInput } from './classSchedule';
import { DEFAULT_SCORING_RULES } from './competition';
import type { RosterEntry } from './roster';
import type { ResultRow, ResultUnit } from './resultTypes';
import type { Day, ScheduleEvent } from './types';

// 姓名都是假的
const days: Day[] = [{ id: 'd1', label: '第一天' }];
const ev = (id: string, title: string, startMin = 480, audienceIds: string[] = ['六年級']) =>
  ({ id, title, audienceIds, dateId: 'd1', startMin, endMin: startMin + 20, venueIds: [] }) as unknown as ScheduleEvent;
const entry = (classCode: string, item: string, gender: '男' | '女', slot: number, name: string, extra: Partial<RosterEntry> = {}): RosterEntry =>
  ({
    id: `${classCode}-${item}-${gender}-${slot}`,
    classCode,
    grade: Number(classCode[0]),
    item,
    gender,
    slot,
    reserve: false,
    seat: null,
    name,
    ...extra,
  }) as RosterEntry;
const row = (key: string, classCode: string, mark: string, extra: Partial<ResultRow> = {}): ResultRow => ({
  key,
  classCode,
  heat: null,
  lane: null,
  mark,
  status: '',
  place: null,
  ...extra,
});
const unit = (id: string, status: 'draft' | 'published', rows: ResultRow[], qualifyN: number | null = null): ResultUnit => ({
  id,
  status,
  ruleId: null,
  qualifyN,
  rows,
  photos: [],
  updatedAt: 1,
  updatedBy: 'admin',
  publishedAt: status === 'published' ? 1 : null,
});

const events = [
  ev('h', '六年級 60M 預賽', 480),
  ev('f', '六年級 60M 決賽', 600),
  ev('j', '六年級 跳遠', 500),
  ev('rh', '六年級 400M 接力預賽', 520),
  ev('rf', '六年級 400M 接力決賽', 620),
  ev('a1', '頒獎（一）六年級 60M、跳遠', 700),
  ev('a2', '頒獎（二）六年級', 720),
];
const entries = [
  entry('601', '60M', '男', 1, '王小明', { seat: '3' }),
  entry('602', '60M', '男', 1, '陳快跑'),
  entry('602', '60M', '男', 2, '林阿飛'),
  entry('601', '跳遠', '女', 1, '李小華'),
  entry('602', '跳遠', '女', 1, '黃小花'),
  entry('603', '跳遠', '女', 1, '吳小青'),
  entry('601', '4×100接力', '女', 1, '張小美'),
  entry('602', '4×100接力', '女', 1, '周小雨'),
];

const base = (units: ResultUnit[], extra: Partial<ClassAwardInput> = {}): ClassAwardInput => ({
  event: events.find((e) => e.id === 'a1')!,
  classCode: '601',
  entries,
  events,
  days,
  units: Object.fromEntries(units.map((u) => [u.id, u])),
  rules: DEFAULT_SCORING_RULES,
  ...extra,
});

const final60 = unit('6-60M-男-final', 'published', [row('602-60M-男-1', '602', '8.00'), row('601-60M-男-1', '601', '8.20'), row('602-60M-男-2', '602', '8.40')]);
const jump = unit('6-跳遠-女-final', 'published', [
  row('602-跳遠-女-1', '602', '3.50'),
  row('603-跳遠-女-1', '603', '3.40'),
  row('601-跳遠-女-1', '601', '3.10'),
]);

describe('本班領獎提醒', () => {
  it('不是頒獎梯次 → null', () => {
    expect(classAwardNotice(base([final60], { event: events[1] }))).toBeNull();
  });

  it('依頒獎梯次列出本班得獎（只用已公布的決賽），附名單（遮名後的姓名）', () => {
    const n = classAwardNotice(base([final60, jump]))!;
    expect(n.unpublished).toBe(0);
    expect(n.awards.map((a) => [a.item, a.gender, a.place, a.entry?.name])).toEqual([
      ['60M', '男', 2, '王小明'],
      ['跳遠', '女', 3, '李小華'],
    ]);
    expect(awardItemText(n.awards[0])).toBe('60M 男');
  });

  it('名次範圍用頒獎名單取前幾名（settings.awardPlaces）', () => {
    const n = classAwardNotice(base([final60, jump], { awardPlaces: { byRule: {}, byItem: { 跳遠: 2 } } }))!;
    expect(n.awards.map((a) => a.item)).toEqual(['60M']);
  });

  it('草稿不算；本班有參加、還沒公布的算「未公布」', () => {
    const n = classAwardNotice(base([final60, { ...jump, status: 'draft' }]))!;
    expect(n.awards.map((a) => a.item)).toEqual(['60M']);
    expect(n.unpublished).toBe(1);
  });

  it('預賽已公布、本班沒人晉級的決賽不算未公布', () => {
    const heat = unit('6-60M-男-heat', 'published', [row('601-60M-男-1', '601', '9.90'), row('602-60M-男-1', '602', '8.00'), row('602-60M-男-2', '602', '8.10')], 2);
    const n = classAwardNotice(base([heat, jump]))!;
    expect(n.unpublished).toBe(0);
    expect(n.awards.map((a) => a.item)).toEqual(['跳遠']);
    // 預賽還沒公布 → 算未公布
    expect(classAwardNotice(base([jump]))!.unpublished).toBe(1);
  });

  it('本班沒有得獎 → awards 空陣列（畫面寫「本班這梯次沒有得獎」）', () => {
    const n = classAwardNotice(base([final60, jump], { classCode: '603', event: events.find((e) => e.id === 'a1')! }))!;
    expect(n.awards.map((a) => [a.item, a.place])).toEqual([['跳遠', 2]]);
    const none = classAwardNotice(base([final60, jump], { classCode: '604' }))!;
    expect(none).toEqual({ awards: [], unpublished: 0 });
  });

  it('接力是整隊（team），沒有個人名單；手動指定梯次優先', () => {
    const relay = unit('6-4×100接力-女-final', 'published', [row('602-4×100接力-女', '602', '60.1'), row('601-4×100接力-女', '601', '61.0')]);
    const n = classAwardNotice(base([relay], { event: events.find((e) => e.id === 'a2')! }))!;
    expect(n.awards).toEqual([{ unitId: relay.id, item: '4×100接力', gender: '女', place: 2, team: true, entry: null }]);
    // 60M 決賽手動改到頒獎（二）
    const moved = classAwardNotice(base([final60, relay], { event: events.find((e) => e.id === 'a2')!, awardSlots: { '6-60M-男-final': 'a2' } }))!;
    expect(moved.awards.map((a) => a.item)).toEqual(['60M', '4×100接力']);
    expect(classAwardNotice(base([final60], { awardSlots: { '6-60M-男-final': 'a2' } }))!.awards).toEqual([]);
  });

  it('這個梯次沒有本班年級的項目 → null', () => {
    const other = ev('a5', '頒獎 五年級 60M', 800, ['五年級']);
    expect(classAwardNotice(base([final60], { event: other, events: [...events, other] }))).toBeNull();
  });
});

describe('隱藏本班沒有晉級的決賽', () => {
  const finalBase = (units: ResultUnit[], classCode = '601') => ({
    classCode,
    entries,
    events,
    units: Object.fromEntries(units.map((u) => [u.id, u])),
    finalLanes: {},
    drawCodes: {},
  });
  const heat = (rows: ResultRow[]) => unit('6-60M-男-heat', 'published', rows, 2);

  it('預賽已公布、本班沒人晉級 → 隱藏；預賽還沒公布 → 照常顯示', () => {
    const out = heat([row('601-60M-男-1', '601', '9.90'), row('602-60M-男-1', '602', '8.00'), row('602-60M-男-2', '602', '8.10')]);
    expect([...hiddenFinalIds(events, finalBase([out]))]).toEqual(['f']);
    expect([...hiddenFinalIds(events, finalBase([]))]).toEqual([]);
    expect([...hiddenFinalIds(events, finalBase([{ ...out, status: 'draft' }]))]).toEqual([]);
  });

  it('有人晉級 → 不隱藏；沒有報這一項的班不算「沒晉級」（不隱藏）', () => {
    const inn = heat([row('601-60M-男-1', '601', '7.90'), row('602-60M-男-1', '602', '8.00'), row('602-60M-男-2', '602', '8.10')]);
    expect([...hiddenFinalIds(events, finalBase([inn]))]).toEqual([]);
    expect([...hiddenFinalIds(events, finalBase([inn], '603'))]).toEqual([]);
  });

  it('一筆決賽含男女：只有全部都沒晉級才隱藏', () => {
    const both = [ev('h2', '六年級 60M 預賽'), ev('f2', '六年級 60M 決賽（男女）')];
    const es = [...entries, entry('601', '60M', '女', 1, '張小美'), entry('602', '60M', '女', 1, '黃小花')];
    const boysOut = heat([row('601-60M-男-1', '601', '9.90'), row('602-60M-男-1', '602', '8.00'), row('602-60M-男-2', '602', '8.10')]);
    const girls = (mark601: string) =>
      unit('6-60M-女-heat', 'published', [row('601-60M-女-1', '601', mark601), row('602-60M-女-1', '602', '9.00')], 1);
    const input = (units: ResultUnit[]) => ({ ...finalBase(units), entries: es, events: both });
    // 女生還沒公布 → 顯示
    expect([...hiddenFinalIds(both, input([boysOut]))]).toEqual([]);
    // 女生有晉級 → 顯示
    expect([...hiddenFinalIds(both, input([boysOut, girls('8.50')]))]).toEqual([]);
    // 男女都沒晉級 → 隱藏
    expect([...hiddenFinalIds(both, input([boysOut, girls('9.90')]))]).toEqual(['f2']);
  });

  it('withoutEvents：拿掉隱藏的賽程，整天都隱藏的那天也拿掉', () => {
    const d2: Day = { id: 'd2', label: '第二天' };
    const groups = [
      { day: days[0], events: [events[0], events[1]] },
      { day: d2, events: [events[1]] },
    ];
    expect(withoutEvents(groups, new Set())).toBe(groups);
    const out = withoutEvents(groups, new Set(['f']));
    expect(out.map((g) => [g.day.id, g.events.map((e) => e.id)])).toEqual([['d1', ['h']]]);
  });
});
