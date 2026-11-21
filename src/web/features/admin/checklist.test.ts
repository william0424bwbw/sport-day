import { describe, expect, it } from 'vitest';
import type { ResultUnit } from '@shared/resultTypes';
import type { RosterEntry } from '@shared/roster';
import type { Day, ScheduleEvent, Venue } from '@shared/types';
import { buildChecklist, isCompetitionEvent, todoCount, venueConflicts, type ChecklistInput, type CheckId } from './checklist';

const NOW = new Date(2026, 10, 20, 10, 0); // 2026/11/20，運動會 12/14 還沒到

const venues: Venue[] = [
  { id: 'track', name: '操場跑道' },
  { id: 'pit', name: '沙坑' },
];
const days: Day[] = [{ id: '12-14', label: '12/14 (一) 田徑' }];

function ev(id: string, title: string, start: number, end: number, extra: Partial<ScheduleEvent> = {}): ScheduleEvent {
  return {
    id,
    dateId: '12-14',
    venueIds: ['track'],
    startMin: start,
    endMin: end,
    checkInOffsetMin: 10,
    linkPrev: false,
    title,
    color: 'blue',
    referees: [{ role: '裁判長', name: '王小明' }],
    equipment: [],
    attachments: [],
    ...extra,
  };
}

function entry(classCode: string, item: string, gender: '男' | '女', slot: number, name: string): RosterEntry {
  return { id: `${classCode}-${item}-${gender}-${slot}`, classCode, grade: Number(classCode[0]), item, gender, slot, reserve: false, seat: null, name };
}

function unit(id: string, patch: Partial<ResultUnit> = {}): ResultUnit {
  return { id, status: 'draft', ruleId: null, qualifyN: null, rows: [], photos: [], updatedAt: 1, updatedBy: 'record', publishedAt: null, ...patch };
}

/** 全部都準備好的六年級（兩班）資料 */
function ready(): ChecklistInput {
  return {
    now: NOW,
    practice: false,
    venues,
    days,
    events: [
      ev('e1', '六年級 60M 決賽', 540, 570, { audienceIds: ['六年級'] }),
      ev('e2', '六年級 跳遠', 540, 600, { venueIds: ['pit'], audienceIds: ['六年級'] }),
      ev('e3', '頒獎（一）', 620, 640, { audienceIds: ['一年級', '二年級', '三年級', '四年級', '五年級', '六年級'], referees: [] }),
    ],
    settings: {
      meetName: '測試國小運動會',
      classCounts: { 1: 1, 2: 1, 3: 1, 4: 1, 5: 1, 6: 2 },
    },
    roster: [
      entry('101', '立定跳遠', '男', 1, '甲一'),
      entry('201', '立定跳遠', '男', 1, '乙一'),
      entry('301', '立定跳遠', '男', 1, '丙一'),
      entry('401', '立定跳遠', '男', 1, '丁一'),
      entry('501', '跳遠', '男', 1, '戊一'),
      entry('601', '60M', '男', 1, '王小一'),
      entry('602', '60M', '男', 1, '李小二'),
      entry('601', '跳遠', '女', 1, '陳小三'),
    ],
    drawCodes: { '601-60M-男-1': '1-1', '602-60M-男-1': '1-2' },
    results: {},
    recordPasswordSet: true,
    snapshots: [{ createdAt: NOW.getTime() - 1000, name: '11/20 賽程定稿' }],
    integrityIssues: [],
  };
}

const find = (input: ChecklistInput, id: CheckId) => {
  const it = buildChecklist(input).find((i) => i.id === id);
  if (!it) throw new Error(`沒有 ${id}`);
  return it;
};

describe('賽前檢查清單', () => {
  it('全部準備好時沒有待處理', () => {
    const items = buildChecklist(ready());
    const notOk = items.filter((i) => i.state === 'todo' || i.state === 'loading');
    expect(notOk.map((i) => `${i.id}：${i.summary} ${i.details.join('；')}`)).toEqual([]);
    expect(todoCount(items)).toBe(0);
  });

  it('每一項都有連結', () => {
    for (const i of buildChecklist(ready())) expect(i.to).toMatch(/^\//);
    expect(find(ready(), 'roster').to).toBe('/admin/roster');
    expect(find(ready(), 'draws').to).toBe('/admin/draw');
    expect(find(ready(), 'awardSlots').to).toBe('/admin/awards');
    expect(find(ready(), 'recordPassword').to).toBe('/admin/settings');
  });

  it('活動名稱、班級數沒填', () => {
    const input = ready();
    input.settings = { classCounts: { 6: 2 } };
    expect(find(input, 'meetName').state).toBe('todo');
    const c = find(input, 'classCounts');
    expect(c.state).toBe('todo');
    expect(c.count).toBe(5);
    expect(c.summary).toContain('一年級');
    input.settings = {};
    expect(find(input, 'classCounts').summary).toBe('還沒設定班級數');
  });

  it('比賽日看不出日期', () => {
    const input = ready();
    input.days = [...days, { id: 'd2', label: '雨天備案' }];
    const c = find(input, 'dayDates');
    expect(c.state).toBe('todo');
    expect(c.details).toEqual(['雨天備案']);
    input.days = [];
    expect(find(input, 'dayDates').summary).toBe('還沒有比賽日');
  });

  it('賽程沒有場地、場地已刪除、比賽日已刪除', () => {
    const input = ready();
    input.events = [
      ...input.events,
      ev('x1', '六年級 100M', 700, 720, { venueIds: [] }),
      ev('x2', '五年級 跳遠', 700, 720, { venueIds: ['gone'] }),
      ev('x3', '四年級 60M', 700, 720, { dateId: 'gone' }),
    ];
    const c = find(input, 'eventVenues');
    expect(c.state).toBe('todo');
    expect(c.count).toBe(3);
    expect(c.details.join('\n')).toMatch(/六年級 100M：沒有場地/);
    expect(c.details.join('\n')).toMatch(/五年級 跳遠：場地已刪除/);
    expect(c.details.join('\n')).toMatch(/四年級 60M：比賽日已刪除/);
  });

  it('雲端資料檢查：沒有問題算完成', () => {
    const c = find(ready(), 'dbIntegrity');
    expect(c.state).toBe('ok');
    expect(c.summary).toBe('資料完整');
    expect(c.to).toBe('/');
  });

  it('雲端資料檢查：指到已刪除的比賽日、場地', () => {
    const input = ready();
    input.integrityIssues = [
      { kind: 'missing_venue', eventId: 'e1', eventTitle: '六年級 60M 決賽', missingId: 'old-track' },
      { kind: 'missing_venue', eventId: 'e1', eventTitle: '六年級 60M 決賽', missingId: 'old-pit' },
      { kind: 'missing_venue', eventId: 'gone-ev', eventTitle: '五年級 跳遠', missingId: 'old-pit' },
      { kind: 'missing_day', eventId: 'gone-ev2', eventTitle: null, missingId: 'old-day' },
    ];
    const c = find(input, 'dbIntegrity');
    expect(c.state).toBe('todo');
    expect(c.count).toBe(3);
    expect(c.summary).toBe('有 1 筆賽程指到已刪除的比賽日、有 2 筆賽程指到已刪除的場地，請到賽程重新選好');
    expect(c.details).toEqual(['12/14 (一) 田徑 09:00–09:30 六年級 60M 決賽：場地已刪除', '五年級 跳遠：場地已刪除', '（沒有標題）：比賽日已刪除']);
    expect(c.linkLabel).toBe('到賽程');
    input.integrityIssues = [{ kind: 'missing_venue', eventId: 'e2', eventTitle: '六年級 跳遠', missingId: 'old' }, { kind: 'missing_venue', eventId: 'e3', eventTitle: '頒獎（一）', missingId: 'old' }];
    expect(find(input, 'dbIntegrity').summary).toBe('有 2 筆賽程指到已刪除的場地，請到賽程重新選好');
  });

  it('雲端資料檢查：讀不到（離線）時顯示讀取中，不算待處理', () => {
    const input = ready();
    input.integrityIssues = null;
    const c = find(input, 'dbIntegrity');
    expect(c.state).toBe('loading');
    expect(c.summary).toBe('讀取中…');
    expect(todoCount(buildChecklist(input))).toBe(0);
  });

  it('同一場地時間重疊（相接不算）', () => {
    const list = [ev('a', 'A', 540, 570), ev('b', 'B', 560, 590), ev('c', 'C', 590, 600), ev('d', 'D', 560, 590, { venueIds: ['pit'] })];
    const pairs = venueConflicts(list, venues);
    expect(pairs.map((p) => `${p.a.id}-${p.b.id}`)).toEqual(['a-b']);
    const input = ready();
    input.events = [...input.events, ev('x', '六年級 100M', 560, 580)];
    const c = find(input, 'venueConflicts');
    expect(c.state).toBe('todo');
    expect(c.details[0]).toContain('操場跑道');
    expect(c.details[0]).toContain('↔');
  });

  it('比賽項目沒有裁判（頒獎、典禮不用）', () => {
    expect(isCompetitionEvent(ev('a', '頒獎（一）', 0, 1))).toBe(false);
    expect(isCompetitionEvent(ev('a', '開幕典禮', 0, 1))).toBe(false);
    expect(isCompetitionEvent(ev('a', '三年級 大隊接力', 0, 1))).toBe(true);
    const input = ready();
    input.events = [...input.events, ev('x', '五年級 跳遠', 700, 720, { venueIds: ['pit'], referees: [{ role: '裁判', name: '  ' }] })];
    const c = find(input, 'referees');
    expect(c.state).toBe('todo');
    expect(c.details).toHaveLength(1);
    expect(c.details[0]).toContain('五年級 跳遠');
  });

  it('列出還沒交名單的班級', () => {
    const input = ready();
    input.settings = { ...input.settings, classCounts: { 1: 1, 2: 1, 3: 1, 4: 1, 5: 2, 6: 3 } };
    const c = find(input, 'roster');
    expect(c.state).toBe('todo');
    expect(c.count).toBe(2);
    expect(c.details).toEqual(['五年級：502', '六年級：603']);
  });

  it('名單、抽籤還沒讀到時顯示讀取中', () => {
    const input = ready();
    input.roster = null;
    input.drawCodes = null;
    input.results = null;
    input.recordPasswordSet = null;
    input.snapshots = null;
    input.integrityIssues = null;
    const items = buildChecklist(input);
    for (const id of ['roster', 'draws', 'bigRelay', 'awardSlots', 'recordPassword', 'namedVersion', 'testResults', 'dbIntegrity'] as CheckId[])
      expect(items.find((i) => i.id === id)?.state).toBe('loading');
    expect(todoCount(items)).toBe(0);
  });

  it('抽籤還沒填、同一組同一道', () => {
    const input = ready();
    input.drawCodes = { '601-60M-男-1': '1-1' };
    let c = find(input, 'draws');
    expect(c.state).toBe('todo');
    expect(c.details).toEqual(['六男 60M（1、2組）：1 班還沒填']);
    input.drawCodes = { '601-60M-男-1': '1-1', '602-60M-男-1': '1-1' };
    c = find(input, 'draws');
    expect(c.count).toBe(2);
    expect(c.details[0]).toContain('2 格有錯');
  });

  it('大隊接力人數、顏色', () => {
    const input = ready();
    input.events = [...input.events, ev('r', '六年級 大隊接力', 800, 830)];
    input.drawCodes = { ...input.drawCodes, '601-大隊接力-全-1': '1', '602-大隊接力-全-1': '2' };
    let c = find(input, 'bigRelay');
    expect(c.state).toBe('todo');
    expect(c.details).toEqual(['六年級：每班人數還沒填', '六年級：601、602 棒子或號碼衣顏色還沒填']);
    input.settings = { ...input.settings, bigRelay: { 6: { count: 20, colors: { 601: { baton: '紅', bib: '黃' }, 602: { baton: '藍' } } } } };
    c = find(input, 'bigRelay');
    expect(c.details).toEqual(['六年級：602 棒子或號碼衣顏色還沒填']);
    input.settings = { ...input.settings, bigRelay: { 6: { count: 20, colors: { 601: { baton: '紅', bib: '黃' }, 602: { baton: '藍', bib: '綠' } } } } };
    expect(find(input, 'bigRelay').state).toBe('ok');
    // 沒有大隊接力
    expect(find(ready(), 'bigRelay').state).toBe('skip');
  });

  it('紀錄組密碼、積分規則', () => {
    const input = ready();
    input.recordPasswordSet = false;
    expect(find(input, 'recordPassword').state).toBe('todo');
    expect(find(input, 'scoring').summary).toBe('使用學校預設的積分辦法');
    input.settings = { ...input.settings, scoringRules: [{ id: 'individual6', label: '個人', points: [7, 5, 4] }] };
    let c = find(input, 'scoring');
    expect(c.state).toBe('todo');
    expect(c.details.join()).toContain('團體項目');
    input.settings = { ...input.settings, scoringRules: [] };
    expect(find(input, 'scoring').details).toContain('沒有任何積分規則');
    input.settings = { ...ready().settings };
    input.results = { '6-60M-男-final': unit('6-60M-男-final', { ruleId: 'deleted' }) };
    c = find(input, 'scoring');
    expect(c.details).toContain('1 個項目指定的規則已經刪掉了');
  });

  it('頒獎梯次：沒有頒獎賽程、沒有對到、手動選「其他」算已處理', () => {
    const input = ready();
    input.events = input.events.filter((e) => e.id !== 'e3');
    expect(find(input, 'awardSlots').summary).toContain('頒獎');
    // 頒獎只對到五年級：六年級的決賽都沒有梯次
    input.events = [...input.events, ev('a5', '頒獎（一）五年級', 620, 640, { audienceIds: ['五年級'], referees: [] })];
    let c = find(input, 'awardSlots');
    expect(c.state).toBe('todo');
    expect(c.details).toContain('六男 60M');
    input.settings = { ...input.settings, awardSlots: { '6-60M-男-final': 'other', '6-跳遠-女-final': 'a5' } };
    c = find(input, 'awardSlots');
    expect(c.details).not.toContain('六男 60M');
    expect(c.details).not.toContain('六女 跳遠');
  });

  it('命名版本', () => {
    const input = ready();
    input.snapshots = [{ createdAt: 1, name: null }];
    expect(find(input, 'namedVersion').state).toBe('todo');
    input.snapshots = [{ createdAt: 1, name: '定稿' }, { createdAt: 2 }, { createdAt: 3, name: null }];
    const c = find(input, 'namedVersion');
    expect(c.state).toBe('ok');
    expect(c.summary).toContain('「定稿」');
    expect(c.summary).toContain('之後又改過 2 次');
  });

  it('測試成績：賽前要清、練習場和比賽開始後不檢查', () => {
    const input = ready();
    input.results = {
      a: unit('6-60M-男-final', { status: 'published', rows: [{ key: 'k', classCode: '601', heat: 1, lane: 1, mark: '9.1', status: '', place: null }] }),
      b: unit('6-跳遠-女-final', { photos: [{ id: 'p', size: 1, createdAt: 1 }] }),
      c: unit('6-跳遠-男-final'),
    };
    const c = find(input, 'testResults');
    expect(c.state).toBe('todo');
    expect(c.count).toBe(2);
    expect(c.details).toEqual(['2 個項目有成績或照片', '1 個項目已公布', '1 張成績單照片']);
    expect(find({ ...input, practice: true }, 'testResults').state).toBe('skip');
    expect(find({ ...input, now: new Date(2026, 11, 14, 9, 0) }, 'testResults').state).toBe('skip');
    expect(find({ ...input, results: {} }, 'testResults').state).toBe('ok');
  });

  it('紀錄組打開：版本紀錄、雲端資料檢查顯示「只有管理者看得到」，不算待處理', () => {
    const input = { ...ready(), viewer: 'recorder' as const, snapshots: null, integrityIssues: null };
    for (const id of ['namedVersion', 'dbIntegrity'] as const) {
      expect(find(input, id).state).toBe('hidden');
      expect(find(input, id).summary).toBe('只有管理者看得到');
    }
    expect(todoCount(buildChecklist(input))).toBe(0);
    expect(find(input, 'roster').state).toBe('ok');
  });

  it('各組（組別密碼）打開：紀錄組密碼狀態、測試成績也顯示「只有管理者看得到」', () => {
    const input = { ...ready(), viewer: 'group' as const, snapshots: null, integrityIssues: null, recordPasswordSet: null, results: null };
    for (const id of ['namedVersion', 'dbIntegrity', 'recordPassword', 'testResults'] as const) expect(find(input, id).state).toBe('hidden');
    expect(todoCount(buildChecklist(input))).toBe(0);
    expect(find(input, 'draws').state).toBe('ok');
  });
});
