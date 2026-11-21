import { describe, expect, it } from 'vitest';
import { DEFAULT_PREP_GROUPS, type PrepTodo } from '@shared/prepTodos';
import type { CheckId, CheckItem, CheckState } from './checklist';
import {
  CHECK_GROUP,
  checkGroupKey,
  checksProgress,
  filterPhases,
  groupBlocks,
  groupPhases,
  groupSummaries,
  overallProgress,
  withCheckInTodos,
  checkInTodoId,
  percentOf,
  PREP_PHASES,
  remainingCount,
  remainingText,
  todosProgress,
} from './prep';

const check = (id: CheckId, state: CheckState): CheckItem => ({ id, label: id, state, count: null, summary: '', details: [], to: '/', linkLabel: '' });
const todo = (id: string, groupId: string | null, done = false): PrepTodo => ({ id, text: id, groupId, done, addedBy: 'admin', createdAt: 1 });
const groups = DEFAULT_PREP_GROUPS.map((g) => ({ ...g }));

describe('賽前準備的階段', () => {
  it('每一項自動檢查都剛好在一個階段裡，也都有負責的組別', () => {
    const ids = PREP_PHASES.flatMap((p) => p.checks);
    expect(new Set(ids).size).toBe(ids.length);
    expect(ids).toHaveLength(15);
    expect(Object.keys(CHECK_GROUP).sort()).toEqual([...ids].sort());
  });

  it('依階段分組，待處理的排前面（同狀態保持原順序）', () => {
    const phases = groupPhases([
      check('meetName', 'ok'),
      check('classCounts', 'todo'),
      check('recordPassword', 'loading'),
      check('scoring', 'todo'),
      check('roster', 'skip'),
      check('namedVersion', 'hidden'),
    ]);
    expect(phases.map((p) => p.label)).toEqual(['基本設定', '賽程', '選手名單', '抽籤分組', '成績與頒獎', '定稿']);
    expect(phases[0].items.map((i) => i.id)).toEqual(['classCounts', 'scoring', 'recordPassword', 'meetName']);
    expect(phases[1].items).toEqual([]);
  });

  it('進度：完成的才算做完；不適用、只有管理者看得到的不算進總數；讀取中算在總數裡', () => {
    expect(checksProgress([check('meetName', 'ok'), check('scoring', 'todo'), check('recordPassword', 'loading')])).toEqual({ done: 1, total: 3 });
    expect(checksProgress([check('roster', 'skip'), check('namedVersion', 'hidden')])).toEqual({ done: 0, total: 0 });
    const phases = groupPhases([check('meetName', 'ok'), check('classCounts', 'todo'), check('draws', 'skip'), check('bigRelay', 'ok')]);
    expect(phases[0].progress).toEqual({ done: 1, total: 2 });
    expect(phases[3].progress).toEqual({ done: 1, total: 1 });
  });

  it('百分比：沒有項目算 100', () => {
    expect(percentOf({ done: 0, total: 0 })).toBe(100);
    expect(percentOf({ done: 1, total: 3 })).toBe(33);
  });
});

describe('負責的組別', () => {
  it('自動檢查對到組別：用 id 對，改名照樣對；預設組別被刪掉就不標', () => {
    expect(checkGroupKey('meetName', groups)).toBe('admin');
    expect(checkGroupKey('referees', groups)).toBe('competition');
    expect(checkGroupKey('roster', groups)).toBe('competition');
    expect(checkGroupKey('draws', groups)).toBe('record');
    expect(checkGroupKey('scoring', groups)).toBe('results');
    expect(checkGroupKey('awardSlots', [{ id: 'results', name: '改了名字' }])).toBe('results');
    expect(checkGroupKey('draws', [{ id: 'g1', name: '紀錄組' }])).toBeNull();
    expect(checkGroupKey('meetName', [])).toBe('admin');
  });

  it('只看某一組：只留那一組負責的檢查，沒有項目的階段不列', () => {
    const phases = groupPhases([check('meetName', 'todo'), check('referees', 'todo'), check('roster', 'ok'), check('draws', 'todo')]);
    const record = filterPhases(phases, 'record', groups);
    expect(record.map((p) => p.id)).toEqual(['draws']);
    expect(record[0].progress).toEqual({ done: 0, total: 1 });
    expect(filterPhases(phases, 'competition', groups).map((p) => p.id)).toEqual(['schedule', 'roster']);
    expect(filterPhases(phases, 'admin', groups).map((p) => p.items.map((i) => i.id))).toEqual([['meetName']]);
    expect(filterPhases(phases, 'all', groups)).toHaveLength(6);
  });

  it('待辦一組一塊：管理組在最前面，組別被刪掉的算管理組；沒打勾的排前面', () => {
    const blocks = groupBlocks([todo('a', 'record', true), todo('b', 'record'), todo('c', null), todo('d', 'gone')], groups);
    expect(blocks.map((b) => b.name)).toEqual(['管理組', '競賽組', '紀錄組', '成績組', '公告組（司令台）']);
    expect(blocks[0].duty).toBe('整體設定與最後確認');
    expect(blocks[0].todos.map((t) => t.id)).toEqual(['c', 'd']);
    expect(blocks[2].todos.map((t) => t.id)).toEqual(['b', 'a']);
    expect(blocks[2].progress).toEqual({ done: 1, total: 2 });
    expect(blocks[1].progress).toEqual({ done: 0, total: 0 });
  });

  it('各組進度：自動檢查＋待辦；整體進度與還剩幾項', () => {
    const items = [check('meetName', 'ok'), check('referees', 'todo'), check('roster', 'loading'), check('scoring', 'todo')];
    const todos = [todo('a', 'competition', true), todo('b', 'competition'), todo('c', 'results')];
    const sums = groupSummaries(items, todos, groups);
    expect(sums.map((s) => [s.name, s.progress.done, s.progress.total, s.remaining])).toEqual([
      ['管理組', 1, 1, 0],
      ['競賽組', 1, 4, 2],
      ['紀錄組', 0, 0, 0],
      ['成績組', 0, 2, 2],
      ['公告組（司令台）', 0, 0, 0],
    ]);
    expect(todosProgress(todos)).toEqual({ done: 1, total: 3 });
    expect(overallProgress(groupPhases(items), todos)).toEqual({ done: 2, total: 7 });
    expect(remainingCount(items, todos)).toBe(4);
    expect(remainingText(items, todos, groups)).toBe('還有 4 項待處理（競賽組 2、成績組 2）');
    expect(remainingText([check('meetName', 'ok')], [], groups)).toBe('');
  });
});

describe('withCheckInTodos：每張檢錄表一項（競賽組）', () => {
  const sheets = [
    { eventId: 'ev-60', title: '一年級 60M', day: '12/14 (一)', time: '08:00–08:30' },
    { eventId: 'ev-big', title: '大隊接力', day: '12/19 (六)', time: '10:00–10:30' },
  ];
  const mine = (id: string, extra: Partial<PrepTodo> = {}): PrepTodo => ({
    id, text: '舊文字', groupId: 'competition', done: false, addedBy: 'competition', createdAt: 1, ...extra,
  });

  it('還沒有人勾：列出來但標 new（不存）；文字含賽程名稱和時間；歸競賽組', () => {
    const out = withCheckInTodos([], sheets, DEFAULT_PREP_GROUPS);
    expect(out.map((t) => [t.id, t.text, t.groupId, t.done, t.auto])).toEqual([
      ['checkin-ev-60', '印好檢錄表：一年級 60M（12/14 (一) 08:00–08:30）', 'competition', false, 'new'],
      ['checkin-ev-big', '印好檢錄表：大隊接力（12/19 (六) 10:00–10:30）', 'competition', false, 'new'],
    ]);
  });

  it('雲端有勾過的沿用打勾狀態（文字跟著目前賽程）；賽程刪掉的不列；一般待辦照舊', () => {
    const todos = [mine('checkin-ev-60', { done: true, doneBy: 'competition' }), mine('checkin-gone', { done: true }), mine('t1', { text: '借發令槍' })];
    const out = withCheckInTodos(todos, sheets, DEFAULT_PREP_GROUPS);
    expect(out.map((t) => [t.id, t.done, t.auto ?? null])).toEqual([
      ['t1', false, null],
      ['checkin-ev-60', true, 'saved'],
      ['checkin-ev-big', false, 'new'],
    ]);
    expect(out[1].text).toContain('一年級 60M');
  });

  it('競賽組被刪掉：檢錄表歸管理組', () => {
    const out = withCheckInTodos([], sheets.slice(0, 1), DEFAULT_PREP_GROUPS.filter((g) => g.id !== 'competition'));
    expect(out[0].groupId).toBeNull();
  });

  it('算進競賽組的進度', () => {
    const out = withCheckInTodos([mine('checkin-ev-60', { done: true })], sheets, DEFAULT_PREP_GROUPS);
    const comp = groupBlocks(out, DEFAULT_PREP_GROUPS).find((b) => b.key === 'competition')!;
    expect(comp.progress).toEqual({ done: 1, total: 2 });
  });
});

describe('checkInTodoId', () => {
  it('編號只留英數、-、_（伺服器只收這些字元），最長 64', () => {
    expect(checkInTodoId('ev-lk3j2h-x8')).toBe('checkin-ev-lk3j2h-x8');
    expect(checkInTodoId('12/14 第1場')).toBe('checkin-12_14__1_');
    expect(checkInTodoId('x'.repeat(100))).toHaveLength(64);
  });
});
