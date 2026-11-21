// 後台「賽前準備」：把自動檢查（checklist.ts）依準備的先後分成幾個階段、標上負責的組別，
// 各組待辦分成一組一塊，算每個階段、每一組和整體的進度。純函式；畫面在 PrepPage.tsx。
import {
  ADMIN_ACTOR,
  ADMIN_GROUP_DUTY,
  ADMIN_GROUP_NAME,
  groupOfTodo,
  RECORD_GROUP_ID,
  type PrepGroup,
  type PrepTodo,
} from '@shared/prepTodos';
import type { CheckId, CheckItem, CheckState } from './checklist';

export type PhaseId = 'basics' | 'schedule' | 'roster' | 'draws' | 'awards' | 'final';

/** 自動檢查的階段（依準備的先後） */
export const PREP_PHASES: readonly { id: PhaseId; label: string; checks: readonly CheckId[] }[] = [
  { id: 'basics', label: '基本設定', checks: ['meetName', 'classCounts', 'recordPassword', 'scoring'] },
  { id: 'schedule', label: '賽程', checks: ['dayDates', 'eventVenues', 'venueConflicts', 'referees', 'dbIntegrity'] },
  { id: 'roster', label: '選手名單', checks: ['roster'] },
  { id: 'draws', label: '抽籤分組', checks: ['draws', 'bigRelay'] },
  { id: 'awards', label: '成績與頒獎', checks: ['awardSlots', 'testResults'] },
  { id: 'final', label: '定稿', checks: ['namedVersion'] },
];

/**
 * 每一項自動檢查由哪一組負責（只用來顯示）：null = 管理組；其他 = 預設組別的 id。
 * 用 id 對，不用名稱：組別改名照樣對得到；預設組別被刪掉就不標。
 */
export const CHECK_GROUP: Readonly<Record<CheckId, string | null>> = {
  meetName: null,
  classCounts: null,
  namedVersion: null,
  dbIntegrity: null,
  recordPassword: null,
  dayDates: 'competition',
  eventVenues: 'competition',
  venueConflicts: 'competition',
  referees: 'competition',
  roster: RECORD_GROUP_ID,
  draws: RECORD_GROUP_ID,
  bigRelay: RECORD_GROUP_ID,
  scoring: 'results',
  awardSlots: 'results',
  testResults: 'results',
};

/** 組別的 key：管理組 = admin，其他 = 組別 id（組別 id 不能是 admin） */
export type GroupKey = string;
export const ADMIN_KEY: GroupKey = ADMIN_ACTOR;
export const keyOfGroup = (groupId: string | null): GroupKey => groupId ?? ADMIN_KEY;

/** 這一項自動檢查的負責組別 key；預設組別已經被刪掉 = null（不標） */
export function checkGroupKey(id: CheckId, groups: readonly PrepGroup[]): GroupKey | null {
  const g = CHECK_GROUP[id];
  if (g === null) return ADMIN_KEY;
  return groups.some((x) => x.id === g) ? g : null;
}

export interface Progress {
  /** 完成幾項 */
  done: number;
  /** 共幾項（不適用、只有管理者看得到的不算） */
  total: number;
}

export interface PrepPhase {
  id: PhaseId;
  label: string;
  /** 待處理的排前面，再來讀取中、完成、不適用 */
  items: CheckItem[];
  progress: Progress;
}

/** 不算進進度的狀態：不適用、只有管理者看得到 */
export const notCounted = (state: CheckState) => state === 'skip' || state === 'hidden';

const ORDER: Record<CheckState, number> = { todo: 0, loading: 1, ok: 2, skip: 3, hidden: 4 };

export function checksProgress(items: readonly CheckItem[]): Progress {
  const counted = items.filter((i) => !notCounted(i.state));
  return { done: counted.filter((i) => i.state === 'ok').length, total: counted.length };
}

export function todosProgress(todos: readonly PrepTodo[]): Progress {
  return { done: todos.filter((t) => t.done).length, total: todos.length };
}

const add = (a: Progress, b: Progress): Progress => ({ done: a.done + b.done, total: a.total + b.total });

/** 自動檢查分成階段（清單裡沒有的檢查不列；每個階段內待處理的排前面，同狀態保持原順序） */
export function groupPhases(items: readonly CheckItem[]): PrepPhase[] {
  const byId = new Map(items.map((i) => [i.id, i]));
  return PREP_PHASES.map((p) => {
    const list = p.checks.map((id) => byId.get(id)).filter((i): i is CheckItem => Boolean(i));
    const sorted = list
      .map((item, k) => ({ item, k }))
      .sort((a, b) => ORDER[a.item.state] - ORDER[b.item.state] || a.k - b.k)
      .map((x) => x.item);
    return { id: p.id, label: p.label, items: sorted, progress: checksProgress(list) };
  });
}

/** 只留某一組負責的自動檢查（filter = all 全部留） */
export function filterPhases(phases: readonly PrepPhase[], filter: GroupKey, groups: readonly PrepGroup[]): PrepPhase[] {
  if (filter === 'all') return [...phases];
  return phases
    .map((p) => {
      const items = p.items.filter((i) => checkGroupKey(i.id, groups) === filter);
      return { ...p, items, progress: checksProgress(items) };
    })
    .filter((p) => p.items.length > 0);
}

/** 一組一塊（管理組在最前面） */
export interface GroupBlock {
  key: GroupKey;
  /** null = 管理組 */
  groupId: string | null;
  name: string;
  leader?: string;
  duty?: string;
  /** 沒打勾的排前面，同狀態保持原順序 */
  todos: PrepTodo[];
  progress: Progress;
}

export function groupBlocks(todos: readonly PrepTodo[], groups: readonly PrepGroup[]): GroupBlock[] {
  const heads: Omit<GroupBlock, 'todos' | 'progress'>[] = [
    { key: ADMIN_KEY, groupId: null, name: ADMIN_GROUP_NAME, duty: ADMIN_GROUP_DUTY },
    ...groups.map((g) => ({ key: g.id, groupId: g.id, name: g.name, leader: g.leader, duty: g.duty })),
  ];
  return heads.map((h) => {
    const mine = todos.filter((t) => keyOfGroup(groupOfTodo(t, groups)) === h.key);
    const sorted = [...mine.filter((t) => !t.done), ...mine.filter((t) => t.done)];
    return { ...h, todos: sorted, progress: todosProgress(mine) };
  });
}

/** 各組進度（自動檢查＋待辦），給最上面一眼看出哪一組落後 */
export interface GroupSummary {
  key: GroupKey;
  name: string;
  leader?: string;
  progress: Progress;
  /** 還有幾項沒做（自動檢查待處理＋沒打勾的待辦） */
  remaining: number;
}

export function groupSummaries(items: readonly CheckItem[], todos: readonly PrepTodo[], groups: readonly PrepGroup[]): GroupSummary[] {
  return groupBlocks(todos, groups).map((b) => {
    const checks = items.filter((i) => checkGroupKey(i.id, groups) === b.key);
    return {
      key: b.key,
      name: b.name,
      leader: b.leader,
      progress: add(checksProgress(checks), b.progress),
      remaining: checks.filter((i) => i.state === 'todo').length + b.todos.filter((t) => !t.done).length,
    };
  });
}

/** 整體進度：自動檢查＋全部待辦 */
export function overallProgress(phases: readonly PrepPhase[], todos: readonly PrepTodo[]): Progress {
  return phases.reduce((s, p) => add(s, p.progress), todosProgress(todos));
}

/** 進度百分比（0～100；沒有項目 = 100） */
export const percentOf = (p: Progress) => (p.total ? Math.round((p.done / p.total) * 100) : 100);

/** 還有幾項沒做（自動檢查待處理；讀取中不算＋沒打勾的待辦） */
export function remainingCount(items: readonly CheckItem[], todos: readonly PrepTodo[]): number {
  return items.filter((i) => i.state === 'todo').length + todos.filter((t) => !t.done).length;
}

/** 「班級」頁的一行摘要：「還有 7 項待處理（競賽組 3、成績組 2）」 */
export function remainingText(items: readonly CheckItem[], todos: readonly PrepTodo[], groups: readonly PrepGroup[]): string {
  const total = remainingCount(items, todos);
  if (!total) return '';
  const parts = groupSummaries(items, todos, groups)
    .filter((g) => g.remaining > 0)
    .map((g) => `${g.name} ${g.remaining}`);
  return `還有 ${total} 項待處理${parts.length ? `（${parts.join('、')}）` : ''}`;
}
