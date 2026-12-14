// P11 頒獎・司令台：頒獎順序與「現在頒到哪、到了沒」。
//   順序：每個頒獎梯次裡先頒哪一項（settings.awardOrder：梯次的賽程 id 或 other → 單位 id 依序；沒列的照原本順序排在後面）。
//   進度：每個決賽單位一列（D1 award_progress）：待頒（''）、頒獎中（calling，全場最多一項）、已頒（done），以及點名到了的選手（列的 key）。
//   點名（頒獎點名的組別）和司儀（頒獎・司令台的組別）用同一頁：點名的人按「到了」，司儀在清單上就看得到「都到了／還缺幾人」。
//   唱名（司令台）、叫人、檢錄清點看同一份順序與進度；一次一個動作（PUT /api/projects/:id/award-progress），即時推送 kind = awards。
//   三區（2026-11-29 使用者要求）：還沒頒（''）→ 檢錄組點名後按「確定」→ 待頒（ready，有排隊順序 queuePos，檢錄組可以拖曳）
//   → 主持人從待頒的第一項開始頒（calling）→ 已頒（done）。待頒的第一項 = 主持人畫面的「下一項」。
import { z } from 'zod';

export type AwardStatus = '' | 'ready' | 'calling' | 'done';

export interface AwardProgressUnit {
  status: AwardStatus;
  /** 點名到了的選手（成績列的 key） */
  arrived: string[];
  /** 待頒的排隊順序（小的先；不是待頒 = null） */
  queuePos?: number | null;
  updatedAt: number;
  /** 誰改的：admin 或組別 id */
  updatedBy: string | null;
}

export type AwardProgress = Record<string, AwardProgressUnit>;

const unitId = z.string().min(1).max(80);
const rowKey = z.string().min(1).max(80);

/** 一次一個動作 */
export const awardOpSchema = z.discriminatedUnion('op', [
  /** 開始頒這一項（原本頒獎中的那一項改成已頒） */
  z.object({ op: z.literal('call'), unitId }),
  /** 直接設定狀態（改回待頒、標已頒） */
  z.object({ op: z.literal('status'), unitId, status: z.enum(['', 'done']) }),
  /** 點名：到了／取消 */
  z.object({ op: z.literal('arrived'), unitId, rowKey, arrived: z.boolean() }),
  /** 檢錄組：點名確定 → 放進待頒（排在最後）；ready = false 退回還沒頒 */
  z.object({ op: z.literal('ready'), unitId, ready: z.boolean() }),
  /** 檢錄組：待頒的新順序（只排待頒的項目） */
  z.object({ op: z.literal('queue'), unitIds: z.array(unitId).min(1).max(300) }),
  /** 全部重來（演練完清掉） */
  z.object({ op: z.literal('reset') }),
]);

export type AwardOp = z.infer<typeof awardOpSchema>;

/** 梯次的 key：頒獎賽程的 id；沒對到梯次的 = other */
export const AWARD_ORDER_OTHER = 'other';
export const batchKey = (eventId: string | null | undefined) => eventId ?? AWARD_ORDER_OTHER;

/** 設定 awardOrder 的檢查規則 */
export const awardOrderSchema = z
  .record(z.string().min(1).max(64), z.array(unitId).max(300))
  .refine((r) => Object.keys(r).length <= 100, { message: '頒獎順序最多 100 個梯次' });

export type AwardOrder = Record<string, string[]>;

/** 設定裡的頒獎順序（看不懂的略過） */
export function awardOrderOf(settings: { awardOrder?: unknown; [key: string]: unknown } | undefined): AwardOrder {
  const raw = settings?.awardOrder;
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return {};
  const out: AwardOrder = {};
  for (const [k, v] of Object.entries(raw as Record<string, unknown>)) {
    if (Array.isArray(v)) out[k] = v.filter((x): x is string => typeof x === 'string');
  }
  return out;
}

/** 依設定的順序排：有列的照順序，沒列的照原本順序排在後面 */
export function orderUnits<T extends { unitId: string }>(units: readonly T[], order: readonly string[] | undefined): T[] {
  if (!order?.length) return [...units];
  const pos = new Map(order.map((id, i) => [id, i]));
  return units
    .map((u, i) => ({ u, i }))
    .sort((a, b) => (pos.get(a.u.unitId) ?? order.length + a.i) - (pos.get(b.u.unitId) ?? order.length + b.i))
    .map((x) => x.u);
}

/** 一項的狀態（沒有紀錄 = 待頒） */
export const statusOf = (p: AwardProgress, unitId: string): AwardStatus => p[unitId]?.status ?? '';
export const arrivedOf = (p: AwardProgress, unitId: string): string[] => p[unitId]?.arrived ?? [];

/** 頒獎中的那一項（沒有 = null） */
export function callingUnit(p: AwardProgress): string | null {
  return Object.entries(p).find(([, u]) => u.status === 'calling')?.[0] ?? null;
}

/** 待頒的項目，照排隊順序 */
export function readyQueue(p: AwardProgress): string[] {
  return Object.entries(p)
    .filter(([, u]) => u.status === 'ready')
    .sort(([a, x], [b, y]) => (x.queuePos ?? 0) - (y.queuePos ?? 0) || x.updatedAt - y.updatedAt || a.localeCompare(b))
    .map(([id]) => id);
}

/**
 * 下一項：待頒有項目 = 待頒的第一項（檢錄組排的）；
 * 沒有待頒 = 順序裡，在「頒獎中」之後（沒有頒獎中 = 從頭）第一個還沒頒、可以頒（成績已公布）的；都頒完 = null
 */
export function nextUnit(ordered: readonly { unitId: string; published: boolean }[], p: AwardProgress): string | null {
  const queued = readyQueue(p).find((id) => ordered.some((u) => u.unitId === id));
  if (queued) return queued;
  const cur = callingUnit(p);
  const start = cur ? ordered.findIndex((u) => u.unitId === cur) + 1 : 0;
  const pending = (u: { unitId: string; published: boolean }) => u.published && statusOf(p, u.unitId) === '' && u.unitId !== cur;
  return ordered.slice(start).find(pending)?.unitId ?? ordered.slice(0, Math.max(0, start)).find(pending)?.unitId ?? null;
}

export const AWARD_STATUS_LABELS: Record<AwardStatus, string> = { '': '還沒頒', ready: '待頒', calling: '頒獎中', done: '已頒' };

// ---- 前一天排好整天的頒獎（P11，2026-11-24 使用者要求：一天的梯次放在同一個清單，可以拖到別的梯次） ----

/** 一天的清單：梯次標題列＋這個梯次的項目 */
export type DayPlanItem = { kind: 'batch'; key: string } | { kind: 'unit'; unitId: string; batchKey: string };

/**
 * 拖曳後的清單（像 Google 表單的區段）：
 *   拖的是梯次標題、而且梯次的先後變了 → 整個梯次（連同底下的項目）移過去：回傳 batchOrder（新的梯次先後），項目不換梯次；
 *   其他 → 項目屬於上面最近的梯次（拖到第一個梯次上面 = 第一個梯次）：回傳每個梯次的順序、換了梯次的項目。
 * 沒有梯次 = null。
 */
export function planFromList(
  before: readonly DayPlanItem[],
  after: readonly DayPlanItem[],
): { order: Record<string, string[]>; moved: { unitId: string; batchKey: string }[]; batchOrder?: string[] } | null {
  const heads = (list: readonly DayPlanItem[]) => list.filter((x) => x.kind === 'batch').map((x) => x.key);
  const first = after.find((x) => x.kind === 'batch')?.key ?? null;
  if (first === null) return null;
  if (heads(before).join('|') !== heads(after).join('|')) {
    // 整個梯次搬家：項目照原本的梯次、原本的順序
    const order: Record<string, string[]> = {};
    for (const x of before) if (x.kind === 'unit') (order[x.batchKey] ??= []).push(x.unitId);
    return { order, moved: [], batchOrder: heads(after) };
  }
  const order: Record<string, string[]> = {};
  const moved: { unitId: string; batchKey: string }[] = [];
  let cur = first;
  for (const x of after) {
    if (x.kind === 'batch') {
      cur = x.key;
      order[cur] ??= [];
      continue;
    }
    (order[cur] ??= []).push(x.unitId);
    if (x.batchKey !== cur) moved.push({ unitId: x.unitId, batchKey: cur });
  }
  return { order, moved };
}

/** 梯次的先後（settings.awardBatchOrder：梯次 key 依序；沒列的照賽程時間排在後面） */
export const awardBatchOrderSchema = z.array(z.string().min(1).max(64)).max(200);

export function awardBatchOrderOf(settings: { awardBatchOrder?: unknown; [key: string]: unknown } | undefined): string[] {
  const raw = settings?.awardBatchOrder;
  return Array.isArray(raw) ? raw.filter((x): x is string => typeof x === 'string') : [];
}

/** 新的一天梯次先後併進全部的先後：這一天的梯次照新的順序，佔原本這幾個梯次的位置；其他天不動 */
export function mergeBatchOrder(all: readonly string[], dayKeys: readonly string[], dayOrder: readonly string[]): string[] {
  const out = [...all.filter((k) => !dayKeys.includes(k))];
  return [...out, ...dayOrder];
}

/** 依梯次先後排（有列的照順序，沒列的照原本順序排在後面） */
export function orderBatches<T extends { key: string }>(batches: readonly T[], order: readonly string[]): T[] {
  const pos = new Map(order.map((k, i) => [k, i]));
  return batches
    .map((b, i) => ({ b, i }))
    .sort((a, b) => (pos.get(a.b.key) ?? order.length + a.i) - (pos.get(b.b.key) ?? order.length + b.i))
    .map((x) => x.b);
}

/** 頒獎人（梯次 key → 例如「校長」；settings.awardPresenters） */
export const AWARD_PRESENTER_MAX = 30;
export const awardPresentersSchema = z
  .record(z.string().min(1).max(64), z.string().trim().max(AWARD_PRESENTER_MAX))
  .refine((r) => Object.keys(r).length <= 100, { message: '頒獎人最多 100 個梯次' });

export function awardPresentersOf(settings: { awardPresenters?: unknown; [key: string]: unknown } | undefined): Record<string, string> {
  const raw = settings?.awardPresenters;
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return {};
  return Object.fromEntries(Object.entries(raw as Record<string, unknown>).filter((e): e is [string, string] => typeof e[1] === 'string' && e[1].trim() !== ''));
}

/** 備忘（像簡報的備忘稿：念完這一項要做什麼；項目 id → 文字；settings.awardNotes） */
export const AWARD_NOTE_MAX = 200;
export const awardNotesSchema = z
  .record(z.string().min(1).max(80), z.string().trim().max(AWARD_NOTE_MAX, { message: `備忘最多 ${AWARD_NOTE_MAX} 個字` }))
  .refine((r) => Object.keys(r).length <= 300, { message: '備忘最多 300 項' });

export function awardNotesOf(settings: { awardNotes?: unknown; [key: string]: unknown } | undefined): Record<string, string> {
  const raw = settings?.awardNotes;
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return {};
  return Object.fromEntries(Object.entries(raw as Record<string, unknown>).filter((e): e is [string, string] => typeof e[1] === 'string' && e[1].trim() !== ''));
}

/**
 * 司儀稿（settings.awardScripts：比賽日 id → 這一天每位主持人的稿）。
 * 12/14 起一天可以有好幾位主持人，各寫各的；舊資料是「一天一段文字」，讀的時候當成一位「主持人」。
 */
export const AWARD_SCRIPT_MAX = 8000;
export const AWARD_HOST_NAME_MAX = 20;
export const AWARD_HOSTS_PER_DAY = 8;
export interface HostScript {
  id: string;
  name: string;
  text: string;
}
const hostScriptSchema = z.object({
  id: z.string().min(1).max(40),
  name: z.string().trim().max(AWARD_HOST_NAME_MAX, { message: `主持人名稱最多 ${AWARD_HOST_NAME_MAX} 個字` }),
  text: z.string().max(AWARD_SCRIPT_MAX, { message: `司儀稿最多 ${AWARD_SCRIPT_MAX} 個字` }),
});
export const awardScriptsSchema = z
  .record(
    z.string().min(1).max(64),
    z.union([
      z.string().max(AWARD_SCRIPT_MAX, { message: `司儀稿最多 ${AWARD_SCRIPT_MAX} 個字` }),
      z.array(hostScriptSchema).max(AWARD_HOSTS_PER_DAY, { message: `一天最多 ${AWARD_HOSTS_PER_DAY} 位主持人` }),
    ]),
  )
  .refine((r) => Object.keys(r).length <= 20, { message: '司儀稿最多 20 天' });

/** 舊資料只有一段文字時，給它的主持人 id／名稱 */
export const LEGACY_HOST_ID = 'host-1';
export const DEFAULT_HOST_NAME = '主持人';

export function awardScriptsOf(settings: { awardScripts?: unknown; [key: string]: unknown } | undefined): Record<string, HostScript[]> {
  const raw = settings?.awardScripts;
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return {};
  const out: Record<string, HostScript[]> = {};
  for (const [day, value] of Object.entries(raw as Record<string, unknown>)) {
    if (typeof value === 'string') {
      if (value.trim()) out[day] = [{ id: LEGACY_HOST_ID, name: DEFAULT_HOST_NAME, text: value }];
      continue;
    }
    if (!Array.isArray(value)) continue;
    const hosts = value
      .filter((h): h is Record<string, unknown> => !!h && typeof h === 'object' && typeof (h as { id?: unknown }).id === 'string')
      .map((h) => ({ id: h.id as string, name: typeof h.name === 'string' ? h.name : '', text: typeof h.text === 'string' ? h.text : '' }));
    if (hosts.length) out[day] = hosts;
  }
  return out;
}

/** 新主持人的 id（不跟這一天已有的重複） */
export function newHostId(existing: HostScript[]): string {
  const used = new Set(existing.map((h) => h.id));
  for (let i = existing.length + 1; ; i++) if (!used.has(`host-${i}`)) return `host-${i}`;
}
