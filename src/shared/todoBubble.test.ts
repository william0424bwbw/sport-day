import { describe, expect, it } from 'vitest';
import type { PrepGroup, PrepTodo } from './prepTodos';
import { bubbleAbbr, bubbleCount, bubbleSections, groupAbbr, newTodosToNotify, bubbleLook } from './todoBubble';

const groups: PrepGroup[] = [
  { id: 'competition', name: '競賽組' },
  { id: 'announce', name: '公告組（司令台）' },
];
const todo = (id: string, groupId: string | null, createdAt: number, extra: Partial<PrepTodo> = {}): PrepTodo => ({
  id, text: id, groupId, done: false, addedBy: 'admin', createdAt, ...extra,
});

const todos: PrepTodo[] = [
  todo('a2', null, 20),
  todo('a1', null, 10),
  todo('c1', 'competition', 5),
  todo('c-done', 'competition', 1, { done: true, doneAt: 50 }),
  todo('s1', 'announce', 30),
  todo('gone', 'deleted-group', 40), // 組別被刪掉：算管理組
  todo('auto2', 'competition', 0, { auto: 'new' }), // 依賽程自動列出的檢錄表：接在後面、照賽程順序
  todo('auto1', 'competition', 0, { auto: 'new' }),
];

describe('待辦小圓點', () => {
  it('簡稱：括號裡的第一個字，否則第一個字', () => {
    expect(groupAbbr('管理組')).toBe('管');
    expect(groupAbbr('公告組（司令台）')).toBe('司');
    expect(groupAbbr('競賽組')).toBe('競');
    expect(groupAbbr('')).toBe('?');
  });

  it('管理者：管理組＋每一組，自己加的依加入時間，自動列出的檢錄表接在後面', () => {
    const s = bubbleSections(todos, groups, 'admin');
    expect(s.map((x) => [x.abbr, x.pending.map((t) => t.id), x.printing.map((t) => t.id), x.done.map((t) => t.id)])).toEqual([
      ['管', ['a1', 'a2', 'gone'], [], []],
      ['競', ['c1'], ['auto2', 'auto1'], ['c-done']],
      ['司', ['s1'], [], []],
    ]);
    expect(bubbleCount(s)).toBe(7);
    expect(bubbleAbbr(s, 'admin')).toBe('管');
  });

  it('各組只看自己這一組；只能看（null）沒有小圓點', () => {
    const s = bubbleSections(todos, groups, 'announce');
    expect(s.map((x) => x.key)).toEqual(['announce']);
    expect(bubbleCount(s)).toBe(1);
    expect(bubbleAbbr(s, 'announce')).toBe('司');
    expect(bubbleCount(bubbleSections(todos, groups, 'competition'))).toBe(3);
    expect(bubbleSections(todos, groups, null)).toEqual([]);
  });

  it('通知：新出現、沒做、不是自己加的；第一次讀到不通知', () => {
    const before = todos.filter((t) => t.id !== 'c1' && t.id !== 'c-new');
    const after = [...todos, todo('c-new', 'competition', 60, { addedBy: 'competition' })];
    const s = bubbleSections(after, groups, 'competition');
    expect(newTodosToNotify(before, s, 'competition').map((t) => t.id)).toEqual(['c1']);
    expect(newTodosToNotify(null, s, 'competition')).toEqual([]);
  });
});

describe('bubbleLook：每組顏色與字體（使用者 12/3 選）', () => {
  it('管、競、司楷書；記、成行書；顏色各不同', () => {
    expect(bubbleLook('管')).toEqual({ color: '#020617', font: 'kai' });
    expect(bubbleLook('記').font).toBe('gyosho');
    expect(bubbleLook('成').font).toBe('gyosho');
    expect(bubbleLook('司').font).toBe('kai');
    const colors = ['管', '競', '記', '成', '司'].map((a) => bubbleLook(a).color);
    expect(new Set(colors).size).toBe(5);
  });
  it('其他學校自訂的組別：楷書、固定的備用顏色（同一個字每次都同色）', () => {
    expect(bubbleLook('總').font).toBe('kai');
    expect(bubbleLook('總').color).toBe(bubbleLook('總').color);
    expect(bubbleLook('總').color).not.toBe('#dc2626');
  });
});
