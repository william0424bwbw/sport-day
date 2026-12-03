// 後台「賽前準備」的各組待辦：每一組（競賽組、成績組…）各自確認自己負責的事，管理組（管理者）看全部、改全部。
// 組別存在專案設定 settings.prepGroups（管理者編輯）；各組密碼存在 Worker 的 project_secrets；
// 待辦本身存在 D1 的 prep_todos 資料表（一項一列），用 /api/projects/:id/prep-todos 一次做一個動作
// （新增、打勾、修改、刪除），好幾組同時打勾也不會互相蓋掉。
// 規則：管理者什麼都能做；各組只能在自己這一組新增、打勾，只能改、刪自己這一組加的項目。
// 這裡是前端和 Worker 共用的型別、上限、檢查規則與純函式。
import { z } from 'zod';
import type { ProjectSettings } from './types';

/** 誰做的：'admin' = 管理者；其他 = 組別 id（用那一組的密碼登入；記錄組密碼 = record） */
export type PrepActor = string;
export const ADMIN_ACTOR = 'admin';

export interface PrepTodo {
  id: string;
  text: string;
  /** 哪一組負責；null = 管理組（全體） */
  groupId: string | null;
  done: boolean;
  /** 打勾的時間（毫秒） */
  doneAt?: number;
  /** 誰打的勾 */
  doneBy?: PrepActor;
  /** 誰加的（各組只能改、刪自己加的） */
  addedBy: PrepActor;
  createdAt: number;
  /**
   * 畫面用（不存）：依賽程自動列出的項目（例如每張檢錄表）。
   * new = 還沒有人勾過、雲端還沒有這一列（第一次勾時先新增再打勾）；saved = 雲端已經有了。自動項目不能改、刪。
   */
  auto?: 'new' | 'saved';
}

export interface PrepGroup {
  id: string;
  name: string;
  /** 組長（例：王老師；沒填 = 不顯示） */
  leader?: string;
  /** 權責：這一組負責什麼（一句話） */
  duty?: string;
}

/** 每一項最多幾個字 */
export const PREP_TODO_TEXT_MAX = 100;
/** 一個專案最多幾項 */
export const PREP_TODOS_MAX = 200;
/** id 最長幾個字 */
export const PREP_ID_MAX = 64;
/** 組別最多幾組、名稱最多幾個字 */
export const PREP_GROUPS_MAX = 20;
export const PREP_GROUP_NAME_MAX = 20;
export const PREP_GROUP_LEADER_MAX = 20;
export const PREP_GROUP_DUTY_MAX = 60;
/** 組別密碼的長度（和記錄組密碼相同） */
export const PREP_PASSWORD_MIN = 6;
export const PREP_PASSWORD_MAX = 64;

/** 管理組（不屬於任何一組的待辦，groupId = null） */
export const ADMIN_GROUP_NAME = '管理組';
/** 管理組的權責（固定，不能改） */
export const ADMIN_GROUP_DUTY = '整體設定與最後確認';

/** 記錄組的預設 id：記錄組密碼也可以當這一組的密碼 */
export const RECORD_GROUP_ID = 'record';

/** 預設的組別（沒設定過時用；改過才存） */
// 一環扣一環：競賽組把比賽跑起來 → 記錄組登錄名次 → 成績組算成績、頒獎 → 公告組對外說
export const DEFAULT_PREP_GROUPS: readonly PrepGroup[] = [
  { id: 'competition', name: '競賽組', duty: '比賽怎麼跑：賽程與場地、裁判分工、器材、檢錄、催各班交名單' },
  { id: RECORD_GROUP_ID, name: '記錄組', duty: '名單和名次：匯入名單、抽籤分組、登錄成績、核對名次' },
  { id: 'results', name: '成績組', duty: '成績算出來之後：積分規則、晉級與決賽道次、成績公布、總錦標、頒獎名單' },
  { id: 'announce', name: '公告組（司令台）', duty: '對外說的話：公告、廣播稿、司令台流程、頒獎唱名' },
];

/** 各組的建議待辦（還沒加的才顯示；按「加入」才存）。key = 預設組別 id；admin = 管理組 */
export const PREP_SUGGESTIONS: Readonly<Record<string, readonly string[]>> = {
  admin: ['設定各組密碼並交給組長', '存一份正式版本（定稿）', '確認救護站與醫護人員', '運動會前一天最後確認各組進度'],
  competition: ['確認每個賽程的場地、裁判、器材都排好', '印好選手名單', '借發令槍與子彈', '在練習場走一次當天流程'],
  record: ['匯入各班選手名單', '完成抽籤分組（含大隊接力顏色與人數）', '在練習場試登錄一次成績（含拍照）', '確認名次有上來、名次正確'],
  results: [
    '確認積分規則與每項取幾名',
    '預賽後確認晉級名單',
    '決賽道次抽籤並公布',
    '在練習場試算一次總錦標',
    '匯出頒獎名單交給印獎狀的老師',
    '獎狀印好並核對姓名、名次',
  ],
  announce: ['準備廣播稿與頒獎唱名稿', '確認司令台流程與時段', '借音響與麥克風', '雨天備案與公告'],
};

/** 建議待辦的 key：管理組用 admin */
export const suggestionKey = (groupId: string | null) => groupId ?? 'admin';

// ---- 檢查規則（Worker 收到的動作、專案設定的組別、組別密碼） ----

const idSchema = z.string().min(1).max(PREP_ID_MAX).regex(/^[A-Za-z0-9_-]+$/, { message: '編號格式不對' });
const textSchema = z
  .string()
  .trim()
  .min(1, { message: '請先輸入要做的事' })
  .max(PREP_TODO_TEXT_MAX, { message: `待辦每一項最多 ${PREP_TODO_TEXT_MAX} 個字` });

/** 一次一個動作：新增、打勾／取消、修改、刪除 */
export const prepOpSchema = z.discriminatedUnion('op', [
  z.object({ op: z.literal('add'), id: idSchema, text: textSchema, groupId: idSchema.nullable() }),
  z.object({ op: z.literal('toggle'), id: idSchema, done: z.boolean() }),
  z.object({ op: z.literal('edit'), id: idSchema, text: textSchema, groupId: idSchema.nullable().optional() }),
  z.object({ op: z.literal('delete'), id: idSchema }),
]);

export type PrepOp = z.infer<typeof prepOpSchema>;

/** 專案設定的組別（id 不能是 admin：admin 代表管理者） */
export const prepGroupsSchema = z
  .array(
    z.looseObject({
      id: z
        .string()
        .min(1)
        .max(PREP_ID_MAX)
        .regex(/^[A-Za-z0-9_-]+$/, { message: '組別編號格式不對' })
        .refine((id) => id !== ADMIN_ACTOR, { message: '組別編號不能是 admin' }),
      name: z
        .string()
        .trim()
        .min(1, { message: '組別名稱不能空白' })
        .max(PREP_GROUP_NAME_MAX, { message: `組別名稱最多 ${PREP_GROUP_NAME_MAX} 個字` }),
      leader: z.string().trim().max(PREP_GROUP_LEADER_MAX, { message: `組長最多 ${PREP_GROUP_LEADER_MAX} 個字` }).optional(),
      duty: z.string().trim().max(PREP_GROUP_DUTY_MAX, { message: `權責最多 ${PREP_GROUP_DUTY_MAX} 個字` }).optional(),
    }),
  )
  .max(PREP_GROUPS_MAX, { message: `組別最多 ${PREP_GROUPS_MAX} 組` });

// ---- 自動檢查歸哪一組（管理者可以改；沒改的用前端 prep.ts 的預設 CHECK_GROUP） ----

/** 「賽前準備」的自動檢查項目（前端 checklist.ts 的 CheckId 就是這些） */
export const PREP_CHECK_IDS = [
  'meetName',
  'classCounts',
  'dayDates',
  'eventVenues',
  'dbIntegrity',
  'venueConflicts',
  'referees',
  'roster',
  'draws',
  'bigRelay',
  'recordPassword',
  'scoring',
  'awardSlots',
  'namedVersion',
  'testResults',
] as const;
export type PrepCheckId = (typeof PREP_CHECK_IDS)[number];

/** 改過的自動檢查歸屬：檢查項目 → 組別 id（null = 管理組）；沒列的用預設 */
export type PrepCheckGroups = Partial<Record<PrepCheckId, string | null>>;
/** 最多改幾項 */
export const PREP_CHECK_GROUPS_MAX = 30;

const isCheckId = (k: string): k is PrepCheckId => (PREP_CHECK_IDS as readonly string[]).includes(k);

/** 專案設定的 prepCheckGroups */
export const prepCheckGroupsSchema = z
  .record(z.string(), z.string().min(1).max(PREP_ID_MAX).nullable())
  .refine((r) => Object.keys(r).length <= PREP_CHECK_GROUPS_MAX, { message: `自動檢查的組別最多改 ${PREP_CHECK_GROUPS_MAX} 項` })
  .refine((r) => Object.keys(r).every(isCheckId), { message: '自動檢查的項目不對' });

/** 改過的自動檢查歸屬（設定裡的原始值；看不懂的略過） */
export function prepCheckGroupsOf(settings: ProjectSettings | undefined): PrepCheckGroups {
  const raw = settings?.prepCheckGroups;
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return {};
  const out: PrepCheckGroups = {};
  for (const [k, v] of Object.entries(raw as Record<string, unknown>)) {
    if (isCheckId(k) && (v === null || (typeof v === 'string' && v))) out[k] = v;
  }
  return out;
}

/** 設定組別密碼；null = 停用 */
export const prepPasswordPutSchema = z.object({
  password: z.string().min(PREP_PASSWORD_MIN).max(PREP_PASSWORD_MAX).nullable(),
});

// ---- 純函式 ----

function isGroup(v: unknown): v is PrepGroup {
  return !!v && typeof v === 'object' && typeof (v as PrepGroup).id === 'string' && typeof (v as PrepGroup).name === 'string';
}

/** 組別（設定裡的原始值）：沒設定過用預設 */
export function prepGroupsFrom(raw: unknown): PrepGroup[] {
  if (!Array.isArray(raw)) return DEFAULT_PREP_GROUPS.map((g) => ({ ...g }));
  return raw.filter(isGroup).map((g) => ({
    id: g.id,
    name: g.name,
    ...(typeof g.leader === 'string' && g.leader.trim() ? { leader: g.leader.trim() } : {}),
    ...(typeof g.duty === 'string' && g.duty.trim() ? { duty: g.duty.trim() } : {}),
  }));
}

/** 組別的標題：「競賽組（組長：王老師）」；沒有組長只顯示名稱 */
export const groupTitle = (g: Pick<PrepGroup, 'name' | 'leader'>) => (g.leader ? `${g.name}（組長：${g.leader}）` : g.name);

/** 組別：沒設定過用預設 */
export const prepGroupsOf = (settings: ProjectSettings | undefined): PrepGroup[] => prepGroupsFrom(settings?.prepGroups);

/** 待辦屬於哪一組：組別被刪掉的算管理組 */
export function groupOfTodo(todo: PrepTodo, groups: readonly PrepGroup[]): string | null {
  return todo.groupId !== null && groups.some((g) => g.id === todo.groupId) ? todo.groupId : null;
}

/** 能不能在這一組新增、打勾：管理者都可以；各組只能自己這一組 */
export const canTickGroup = (groupId: string | null, who: PrepActor) => who === ADMIN_ACTOR || (groupId !== null && groupId === who);

/** 能不能修改、刪除這一項：管理者都可以；各組只能改自己這一組、自己加的 */
export const canChangeTodo = (todo: PrepTodo, who: PrepActor) =>
  who === ADMIN_ACTOR || (todo.groupId === who && todo.addedBy === who);

export const NOT_OWN_GROUP = '只能勾自己這一組的項目';
export const NOT_OWN_ITEM = '只能修改、刪除自己這一組加的項目';

/** 新增、修改的文字有沒有問題；沒問題回傳 null */
export function prepTodoTextError(text: string): string | null {
  const r = textSchema.safeParse(text);
  return r.success ? null : (r.error.issues[0]?.message ?? '文字不對');
}

/**
 * 在畫面上先套用一個動作（和 Worker 的規則相同；Worker 回來後以雲端為準）。
 * 不能做的動作（沒有這一項、別組的、已經滿了）丟出錯誤。
 */
export function applyPrepOp(list: readonly PrepTodo[], op: PrepOp, who: PrepActor, now: number): PrepTodo[] {
  const found = list.find((t) => t.id === op.id);
  if (op.op === 'add') {
    if (!canTickGroup(op.groupId, who)) throw new Error(NOT_OWN_GROUP);
    if (found) return [...list];
    if (list.length >= PREP_TODOS_MAX) throw new Error(`待辦最多 ${PREP_TODOS_MAX} 項，請先刪掉做完的`);
    return [...list, { id: op.id, text: op.text.trim(), groupId: op.groupId, done: false, addedBy: who, createdAt: now }];
  }
  if (!found) throw new Error('這一項已經被刪掉了');
  if (op.op === 'toggle') {
    if (!canTickGroup(found.groupId, who)) throw new Error(NOT_OWN_GROUP);
    return list.map((t) => {
      if (t.id !== op.id) return t;
      if (!op.done) {
        const next: PrepTodo = { ...t, done: false };
        delete next.doneAt;
        delete next.doneBy;
        return next;
      }
      return { ...t, done: true, doneAt: now, doneBy: who };
    });
  }
  if (!canChangeTodo(found, who)) throw new Error(NOT_OWN_ITEM);
  if (op.op === 'delete') return list.filter((t) => t.id !== op.id);
  // 各組不能把項目搬到別組
  if (op.groupId !== undefined && who !== ADMIN_ACTOR && op.groupId !== who) throw new Error(NOT_OWN_GROUP);
  return list.map((t) => (t.id === op.id ? { ...t, text: op.text.trim(), ...(op.groupId !== undefined ? { groupId: op.groupId } : {}) } : t));
}
