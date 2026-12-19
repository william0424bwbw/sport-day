import { describe, expect, it } from 'vitest';
import { eventRosterMatch } from './eventRoster';
import { classFinalAdvance, finalAdvanceSummary, publicFinalLanes, type FinalAdvanceInput } from './finalAdvance';
import type { RosterEntry } from './roster';
import type { ResultRow, ResultUnit } from './resultTypes';
import type { ScheduleEvent } from './types';

// 姓名都是假的
const ev = (id: string, title: string, audienceIds: string[] = []) => ({ id, title, audienceIds }) as ScheduleEvent;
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

const events = [ev('h', '六年級 60M 預賽', ['六年級']), ev('f', '六年級 60M 決賽', ['六年級']), ev('r', '六年級 400M 接力預賽', ['六年級']), ev('rf', '六年級 400M 接力決賽', ['六年級'])];
const entries = [
  entry('601', '60M', '男', 1, '王小明', { seat: '3' }),
  entry('601', '60M', '男', 2, '李大同'),
  entry('602', '60M', '男', 1, '陳快跑'),
  entry('602', '60M', '男', 2, '林阿飛'),
  entry('601', '60M', '女', 1, '張小美'),
  entry('602', '60M', '女', 1, '黃小花'),
];
// 預賽：取 2 名
const heatRows = [
  row('601-60M-男-1', '601', '8.10'),
  row('601-60M-男-2', '601', '9.50'),
  row('602-60M-男-1', '602', '8.30'),
  row('602-60M-男-2', '602', '8.90'),
];

const input = (over: Partial<FinalAdvanceInput> = {}): FinalAdvanceInput => ({
  match: eventRosterMatch(events[1], events)!,
  classCode: '601',
  entries,
  events,
  units: {},
  finalLanes: {},
  drawCodes: {},
  ...over,
});

describe('publicFinalLanes', () => {
  // 管理者按了「公布決賽道次」的決賽
  const lanesOut = (u: ResultUnit): ResultUnit => ({ ...u, lanesPublishedAt: 5 });

  it('只公開預賽已公布、道次已公布的草稿決賽，而且只有 key、組、道', () => {
    const units = [
      unit('6-60M-男-heat', 'published', heatRows),
      lanesOut(
        unit('6-60M-男-final', 'draft', [
          row('601-60M-男-1', '601', '7.99', { heat: 1, lane: 3, place: 1 }),
          row('602-60M-男-1', '602', '', { lane: null }),
        ]),
      ),
      // 預賽還沒公布：道次公布了也不公開
      unit('6-60M-女-heat', 'draft', []),
      lanesOut(unit('6-60M-女-final', 'draft', [row('601-60M-女-1', '601', '', { heat: 1, lane: 2 })])),
      // 決賽已公布：本來就讀得到，不放這裡
      unit('5-60M-男-heat', 'published', []),
      lanesOut(unit('5-60M-男-final', 'published', [row('501-60M-男-1', '501', '8.0', { heat: 1, lane: 1 })])),
    ];
    const out = publicFinalLanes(units);
    expect(out).toEqual({ '6-60M-男-final': [{ key: '601-60M-男-1', heat: 1, lane: 3 }] });
    // 不帶成績、名次
    expect(JSON.stringify(out)).not.toContain('7.99');
  });

  it('道次還沒公布（抽籤中）：預賽已公布也不公開組道', () => {
    const heat = unit('6-60M-男-heat', 'published', heatRows);
    const final = unit('6-60M-男-final', 'draft', [row('601-60M-男-1', '601', '', { heat: 1, lane: 3 })]);
    expect(publicFinalLanes([heat, final])).toEqual({});
    // 取消公布道次（null）也一樣不公開
    expect(publicFinalLanes([heat, { ...final, lanesPublishedAt: null }])).toEqual({});
    // 按了「公布決賽道次」才公開
    expect(publicFinalLanes([heat, lanesOut(final)])).toEqual({ '6-60M-男-final': [{ key: '601-60M-男-1', heat: 1, lane: 3 }] });
  });

  it('沒有預賽單位（田賽）的決賽草稿不公開', () => {
    expect(publicFinalLanes([lanesOut(unit('6-跳遠-男-final', 'draft', [row('601-跳遠-男-1', '601', '', { lane: 1 })]))])).toEqual({});
  });
});

describe('classFinalAdvance', () => {
  it('預賽還沒公布（草稿也不看）→ pending', () => {
    const groups = classFinalAdvance(input({ units: { '6-60M-男-heat': unit('6-60M-男-heat', 'draft', heatRows, 2) } }));
    expect(groups.map((g) => [g.unitId, g.state])).toEqual([
      ['6-60M-男-final', 'pending'],
      ['6-60M-女-final', 'pending'],
    ]);
    expect(finalAdvanceSummary(groups)).toBe('pending');
  });

  it('預賽公布：列本班晉級者；決賽道次還沒排 → laneText null', () => {
    const groups = classFinalAdvance(input({ units: { '6-60M-男-heat': unit('6-60M-男-heat', 'published', heatRows, 2) } }));
    const men = groups.find((g) => g.gender === '男')!;
    expect(men.state).toBe('list');
    expect(men.people.map((p) => [p.key, p.entry?.name, p.laneText])).toEqual([['601-60M-男-1', '王小明', null]]);
    expect(groups.find((g) => g.gender === '女')!.state).toBe('pending');
    expect(finalAdvanceSummary(groups)).toBe('mixed');
  });

  it('決賽道次來自公開的 finalLanes', () => {
    const groups = classFinalAdvance(
      input({
        units: { '6-60M-男-heat': unit('6-60M-男-heat', 'published', heatRows, 2) },
        finalLanes: { '6-60M-男-final': [{ key: '601-60M-男-1', heat: 1, lane: 4 }, { key: '602-60M-男-1', heat: null, lane: 2 }] },
      }),
    );
    expect(groups[0].people[0].laneText).toBe('第1組第4道');
    const other = classFinalAdvance(
      input({
        classCode: '602',
        units: { '6-60M-男-heat': unit('6-60M-男-heat', 'published', heatRows, 2) },
        finalLanes: { '6-60M-男-final': [{ key: '602-60M-男-1', heat: null, lane: 2 }] },
      }),
    );
    expect(other[0].people.map((p) => p.laneText)).toEqual(['第2道']);
  });

  it('本班有報名但沒有人晉級 → none', () => {
    const rows = heatRows.map((r) => (r.classCode === '601' ? { ...r, mark: '10.0' } : r));
    const groups = classFinalAdvance(
      input({ match: { ...eventRosterMatch(events[1], events)!, gender: '男' }, units: { '6-60M-男-heat': unit('6-60M-男-heat', 'published', rows, 2) } }),
    );
    expect(groups.map((g) => g.state)).toEqual(['none']);
    expect(finalAdvanceSummary(groups)).toBe('none');
  });

  it('最後一個名額同分：依分組先後，前面組別的晉級（競賽規則）', () => {
    const rows = [
      row('601-60M-男-1', '601', '8.10', { heat: 1 }),
      row('602-60M-男-1', '602', '8.20', { heat: 2 }),
      row('601-60M-男-2', '601', '8.20', { heat: 1 }),
    ];
    const groups = classFinalAdvance(input({ units: { '6-60M-男-heat': unit('6-60M-男-heat', 'published', rows, 2) } }));
    const men = groups.find((g) => g.gender === '男')!;
    expect(men.people.map((p) => [p.key, p.tie])).toEqual([
      ['601-60M-男-1', false],
      ['601-60M-男-2', false],
    ]);
  });

  it('決賽已公布：用決賽名單與組道', () => {
    const groups = classFinalAdvance(
      input({
        units: {
          '6-60M-男-heat': unit('6-60M-男-heat', 'published', heatRows, 2),
          '6-60M-男-final': unit('6-60M-男-final', 'published', [
            row('602-60M-男-1', '602', '8.0', { heat: 1, lane: 2 }),
            row('601-60M-男-1', '601', '8.1', { heat: 1, lane: 3 }),
          ]),
        },
      }),
    );
    expect(groups[0].people.map((p) => [p.key, p.laneText])).toEqual([['601-60M-男-1', '第1組第3道']]);
  });

  it('本班沒報的性別不列；沒報任何一組 → 空陣列', () => {
    const only = entries.filter((e) => e.gender === '男');
    expect(classFinalAdvance(input({ entries: only })).map((g) => g.gender)).toEqual(['男']);
    expect(classFinalAdvance(input({ classCode: '603' }))).toEqual([]);
    expect(finalAdvanceSummary([])).toBe('empty');
  });

  it('接力：一隊一列，key = 班級-項目-性別', () => {
    const relay = [entry('601', '4×100接力', '女', 1, '甲'), entry('601', '4×100接力', '女', 2, '乙'), entry('602', '4×100接力', '女', 1, '丙')];
    const rows = [row('601-4×100接力-女', '601', '60.1'), row('602-4×100接力-女', '602', '62.0')];
    const groups = classFinalAdvance(
      input({
        match: eventRosterMatch(events[3], events)!,
        entries: relay,
        units: { '6-4×100接力-女-heat': unit('6-4×100接力-女-heat', 'published', rows, 1) },
        finalLanes: { '6-4×100接力-女-final': [{ key: '601-4×100接力-女', heat: null, lane: 3 }] },
      }),
    );
    expect(groups).toHaveLength(1);
    expect(groups[0].people).toEqual([{ key: '601-4×100接力-女', entry: null, team: true, laneText: '第3道', tie: false }]);
  });

  it('沒有預賽單位（田賽）：直接列名單，用編號當試跳順序', () => {
    const fieldEvents = [ev('h', '六年級 60M 預賽', ['六年級']), ev('f', '六年級 60M、跳遠決賽', ['六年級'])];
    const match = eventRosterMatch(fieldEvents[1], fieldEvents)!;
    expect(match.waitsForHeats).toBe(true);
    const groups = classFinalAdvance(
      input({ match, events: fieldEvents, classCode: '604', entries: [entry('604', '跳遠', '男', 2, '周跳跳')] }),
    );
    expect(groups.map((g) => [g.item, g.hasHeat, g.state, g.people[0].laneText])).toEqual([['跳遠', false, 'list', '編號 8']]);
  });

  it('不是這個年級的賽程 → 空陣列', () => {
    const fifth = [ev('h', '五年級 60M 預賽', ['五年級']), ev('f', '五年級 60M 決賽', ['五年級'])];
    expect(classFinalAdvance(input({ match: eventRosterMatch(fifth[1], fifth)!, events: fifth }))).toEqual([]);
  });

  it('候補不算報名', () => {
    const reserveOnly = [entry('601', '60M', '男', 5, '候補生', { reserve: true })];
    expect(classFinalAdvance(input({ entries: reserveOnly }))).toEqual([]);
  });
});

describe('withPublicFinalLanes', () => {
  it('讀不到草稿決賽：用公開的組道補一個沒有成績的決賽單位', async () => {
    const { withPublicFinalLanes } = await import('./finalAdvance');
    const units = { '3-60M-男-heat': unit('3-60M-男-heat', 'published', [row('301-60M-男-1', '301', '9.8')]) };
    const out = withPublicFinalLanes(units, { '3-60M-男-final': [{ key: '301-60M-男-1', heat: null, lane: 3 }] });
    expect(out['3-60M-男-final'].rows).toEqual([row('301-60M-男-1', '301', '', { lane: 3 })]);
    expect(out['3-60M-男-final'].status).toBe('draft');
    expect(out['3-60M-男-heat']).toBe(units['3-60M-男-heat']);
  });
  it('已經有決賽單位（管理者讀得到草稿）就不動', async () => {
    const { withPublicFinalLanes } = await import('./finalAdvance');
    const units = { '3-60M-男-final': unit('3-60M-男-final', 'draft', [row('301-60M-男-1', '301', '', { lane: 5 })]) };
    expect(withPublicFinalLanes(units, { '3-60M-男-final': [{ key: '301-60M-男-1', heat: null, lane: 3 }] })).toBe(units);
  });
});
