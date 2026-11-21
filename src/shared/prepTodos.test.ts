import { describe, expect, it } from 'vitest';
import {
  applyPrepOp,
  canChangeTodo,
  canTickGroup,
  DEFAULT_PREP_GROUPS,
  groupOfTodo,
  groupTitle,
  PREP_SUGGESTIONS,
  PREP_TODOS_MAX,
  prepGroupsOf,
  prepOpSchema,
  prepTodoTextError,
  type PrepTodo,
} from './prepTodos';

const todo = (id: string, patch: Partial<PrepTodo> = {}): PrepTodo => ({
  id,
  text: `事情 ${id}`,
  groupId: null,
  done: false,
  addedBy: 'admin',
  createdAt: 1,
  ...patch,
});

describe('賽前準備的組別', () => {
  it('沒設定過用預設的四組；設定過照設定（空的就是沒有組）', () => {
    const defaults = prepGroupsOf(undefined);
    expect(defaults.map((g) => g.name)).toEqual(['競賽組', '紀錄組', '成績組', '公告組（司令台）']);
    expect(defaults.every((g) => g.duty)).toBe(true);
    expect(prepGroupsOf({ prepGroups: [] })).toEqual([]);
    expect(prepGroupsOf({ prepGroups: [{ id: 'g1', name: '獎狀組', leader: ' 王老師 ', duty: '' }, { id: 2 }] })).toEqual([
      { id: 'g1', name: '獎狀組', leader: '王老師' },
    ]);
  });

  it('組別標題：有組長才加上組長', () => {
    expect(groupTitle({ name: '競賽組', leader: '王老師' })).toBe('競賽組（組長：王老師）');
    expect(groupTitle({ name: '競賽組' })).toBe('競賽組');
  });

  it('組別被刪掉的待辦算管理組', () => {
    const groups = [{ id: 'competition', name: '競賽組' }];
    expect(groupOfTodo(todo('a', { groupId: 'competition' }), groups)).toBe('competition');
    expect(groupOfTodo(todo('a', { groupId: 'gone' }), groups)).toBeNull();
    expect(groupOfTodo(todo('a'), groups)).toBeNull();
  });

  it('每個預設組別和管理組都有建議待辦', () => {
    for (const g of DEFAULT_PREP_GROUPS) expect(PREP_SUGGESTIONS[g.id]?.length).toBeGreaterThan(0);
    expect(PREP_SUGGESTIONS.admin).toContain('存一份正式版本（定稿）');
  });
});

describe('待辦的動作', () => {
  it('動作的格式：文字空白、太長、不認得的動作都擋下', () => {
    expect(prepOpSchema.safeParse({ op: 'add', id: 'todo-1', text: '借發令槍', groupId: 'competition' }).success).toBe(true);
    expect(prepOpSchema.safeParse({ op: 'add', id: 'todo-1', text: '借發令槍', groupId: null }).success).toBe(true);
    expect(prepOpSchema.safeParse({ op: 'add', id: 'todo-1', text: '   ', groupId: null }).success).toBe(false);
    expect(prepOpSchema.safeParse({ op: 'add', id: 'todo-1', text: '字'.repeat(101), groupId: null }).success).toBe(false);
    expect(prepOpSchema.safeParse({ op: 'add', id: 'a b', text: 'x', groupId: null }).success).toBe(false);
    expect(prepOpSchema.safeParse({ op: 'toggle', id: 'todo-1', done: true }).success).toBe(true);
    expect(prepOpSchema.safeParse({ op: 'toggle', id: 'todo-1' }).success).toBe(false);
    expect(prepOpSchema.safeParse({ op: 'move', id: 'todo-1' }).success).toBe(false);
    expect(prepTodoTextError('  ')).toBe('請先輸入要做的事');
    expect(prepTodoTextError('字'.repeat(101))).toBe('待辦每一項最多 100 個字');
    expect(prepTodoTextError('雨天備案')).toBeNull();
  });

  it('新增：記下誰加的；同一個編號重送不會重複；滿了擋下；各組只能加在自己這一組', () => {
    const list = applyPrepOp([], { op: 'add', id: 'a', text: ' 借發令槍 ', groupId: 'competition' }, 'competition', 5);
    expect(list).toEqual([{ id: 'a', text: '借發令槍', groupId: 'competition', done: false, addedBy: 'competition', createdAt: 5 }]);
    expect(applyPrepOp(list, { op: 'add', id: 'a', text: '借發令槍', groupId: null }, 'admin', 6)).toEqual(list);
    const full = Array.from({ length: PREP_TODOS_MAX }, (_, i) => todo(`t${i}`));
    expect(() => applyPrepOp(full, { op: 'add', id: 'x', text: '再一項', groupId: null }, 'admin', 1)).toThrow('最多 200 項');
    expect(() => applyPrepOp([], { op: 'add', id: 'x', text: '別組的', groupId: 'record' }, 'results', 1)).toThrow('只能勾自己這一組');
    expect(() => applyPrepOp([], { op: 'add', id: 'x', text: '管理組的', groupId: null }, 'results', 1)).toThrow('只能勾自己這一組');
  });

  it('打勾記下時間和誰勾的，取消打勾清掉；成績組不能勾紀錄組的', () => {
    const list = [todo('a', { groupId: 'record' }), todo('b')];
    const done = applyPrepOp(list, { op: 'toggle', id: 'a', done: true }, 'record', 500);
    expect(done[0]).toMatchObject({ done: true, doneAt: 500, doneBy: 'record' });
    const undone = applyPrepOp(done, { op: 'toggle', id: 'a', done: false }, 'admin', 600);
    expect(undone[0]).toEqual(list[0]);
    expect(() => applyPrepOp(done, { op: 'toggle', id: 'gone', done: true }, 'admin', 1)).toThrow('已經被刪掉');
    expect(() => applyPrepOp(list, { op: 'toggle', id: 'a', done: true }, 'results', 1)).toThrow('只能勾自己這一組');
    // 管理組的項目只有管理者能勾
    expect(() => applyPrepOp(list, { op: 'toggle', id: 'b', done: true }, 'record', 1)).toThrow('只能勾自己這一組');
    expect(applyPrepOp(list, { op: 'toggle', id: 'b', done: true }, 'admin', 1)[1].done).toBe(true);
  });

  it('修改、刪除：管理者都可以；各組只能改自己這一組加的', () => {
    const list = [todo('a', { groupId: 'record' }), todo('b', { groupId: 'record', addedBy: 'record' }), todo('c', { groupId: 'results', addedBy: 'results' })];
    expect(canChangeTodo(list[0], 'record')).toBe(false);
    expect(canChangeTodo(list[1], 'record')).toBe(true);
    expect(canChangeTodo(list[2], 'record')).toBe(false);
    expect(canChangeTodo(list[0], 'admin')).toBe(true);
    expect(canTickGroup('record', 'record')).toBe(true);
    expect(canTickGroup('results', 'record')).toBe(false);
    expect(canTickGroup(null, 'admin')).toBe(true);
    expect(() => applyPrepOp(list, { op: 'delete', id: 'a' }, 'record', 1)).toThrow('只能修改、刪除自己這一組加的');
    expect(applyPrepOp(list, { op: 'delete', id: 'b' }, 'record', 1).map((t) => t.id)).toEqual(['a', 'c']);
    const edited = applyPrepOp(list, { op: 'edit', id: 'a', text: '改好了', groupId: 'results' }, 'admin', 1);
    expect(edited[0]).toMatchObject({ text: '改好了', groupId: 'results' });
    expect(applyPrepOp(list, { op: 'edit', id: 'b', text: '只改字' }, 'record', 1)[1]).toMatchObject({ text: '只改字', groupId: 'record' });
    expect(() => applyPrepOp(list, { op: 'edit', id: 'b', text: '搬走', groupId: 'results' }, 'record', 1)).toThrow('只能勾自己這一組');
  });
});
