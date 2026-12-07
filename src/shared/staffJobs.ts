// P6／P7 分工：後台的工作（選手名單、抽籤分組、成績登錄…）各由哪一組負責。
// 管理者用「分工問答」卡片指定（存在專案設定 settings.staffJobs），沒指定的用預設。
// 一個工作只歸一組（或只有管理者）；那一組用自己的組別密碼登入後台，就能打開這一頁，
// 伺服器也依同一份設定決定能不能寫入（src/worker/index.ts）。班級、設定、版本紀錄等仍然只有管理者。
// 這裡是前端和 Worker 共用的型別、預設與純函式。
import { z } from 'zod';
import { prepGroupsFrom, RECORD_GROUP_ID, type PrepGroup } from './prepTodos';

export const STAFF_JOB_IDS = ['roster', 'draw', 'record', 'awards', 'ceremony', 'awardCall', 'tables'] as const;
export type StaffJobId = (typeof STAFF_JOB_IDS)[number];

export interface StaffJob {
  id: StaffJobId;
  /** 後台頁面名稱（和 sections.ts 一樣） */
  label: string;
  /** 分工問答卡片上的問題 */
  question: string;
  /** 這個工作要做什麼（卡片上的說明） */
  detail: string;
  /** 預設哪一組負責（預設組別的 id；那一組被刪掉 = 只有管理者） */
  defaultGroup: string;
}

export const STAFF_JOBS: readonly StaffJob[] = [
  {
    id: 'roster',
    label: '選手名單',
    question: '各班選手名單由哪一組匯入、整理？',
    detail: '催各班交名單、匯入名單（試算表或 CSV）、復原上一次匯入、看選手全名。',
    defaultGroup: 'competition',
  },
  {
    id: 'draw',
    label: '抽籤分組',
    question: '預賽抽籤分組由哪一組負責？',
    detail: '抽籤分組與道次、每組幾道、大隊接力棒次與號碼衣、列印抽籤表。',
    defaultGroup: 'competition',
  },
  {
    id: 'record',
    label: '成績登錄',
    question: '比賽成績由哪一組登錄？',
    detail: '照紙本輸入成績、拍蓋章成績單、決賽名次與道次。已公布的成績只有管理者能改。',
    defaultGroup: RECORD_GROUP_ID,
  },
  {
    id: 'awards',
    label: '成績公布・頒獎',
    question: '成績公布和頒獎名單由哪一組負責？',
    detail: '公布成績、發成績公告、公布決賽道次、老師看得到第幾名、頒獎名單與總錦標。',
    defaultGroup: 'results',
  },
  {
    id: 'ceremony',
    label: '頒獎・司令台',
    question: '頒獎時的唱名、叫人、檢錄清點由哪一組負責？',
    detail: '排頒獎順序（可以拖曳）、現在頒到哪、下一項叫誰上台、誰沒到。',
    defaultGroup: 'announce',
  },
  {
    id: 'awardCall',
    label: '頒獎點名',
    question: '頒獎前，誰負責把得獎者集合起來、點名到了沒？',
    detail: '在「頒獎・司令台」點開項目，得獎者到了就按「到了」；司儀的平板馬上看得到還缺誰（不能改頒獎順序、備忘）。',
    defaultGroup: 'competition',
  },
  {
    id: 'tables',
    label: '表格列印・匯出',
    question: '檢錄表、成績記錄表等表格由哪一組列印？',
    detail: '檢錄名單、成績記錄表、頒獎名單等表格的列印與匯出（只能看、不能改）。',
    defaultGroup: 'competition',
  },
];

export const isStaffJobId = (v: unknown): v is StaffJobId => typeof v === 'string' && (STAFF_JOB_IDS as readonly string[]).includes(v);

/** 改過的分工：工作 → 組別 id（null = 只有管理者）；沒列的用預設 */
export type StaffJobs = Partial<Record<StaffJobId, string | null>>;

/** 專案設定 staffJobs 的檢查規則 */
export const staffJobsSchema = z
  .record(z.string(), z.string().min(1).max(64).nullable())
  .refine((r) => Object.keys(r).every(isStaffJobId), { message: '分工的工作不對' });

/** 設定裡改過的分工（看不懂的略過） */
export function staffJobsFrom(raw: unknown): StaffJobs {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return {};
  const out: StaffJobs = {};
  for (const [k, v] of Object.entries(raw as Record<string, unknown>)) {
    if (isStaffJobId(k) && (v === null || (typeof v === 'string' && v))) out[k] = v;
  }
  return out;
}

/** 分工需要的設定（前端傳 settings，Worker 只讀這兩個欄位） */
export interface StaffConfig {
  prepGroups?: unknown;
  staffJobs?: unknown;
  [key: string]: unknown;
}

/**
 * 這個工作由哪一組負責（組別 id）；null = 只有管理者。
 * 改過、而且那一組還在 = 改過的；改成 null = 只有管理者；否則用預設（預設組別被刪掉 = 只有管理者）。
 */
export function jobOwner(config: StaffConfig | undefined, job: StaffJobId, groups: readonly PrepGroup[] = prepGroupsFrom(config?.prepGroups)): string | null {
  const o = staffJobsFrom(config?.staffJobs)[job];
  if (o === null) return null;
  if (o !== undefined && groups.some((g) => g.id === o)) return o;
  const d = STAFF_JOBS.find((j) => j.id === job)!.defaultGroup;
  return groups.some((g) => g.id === d) ? d : null;
}

/** 每個工作由哪一組負責 */
export function jobOwners(config: StaffConfig | undefined): Record<StaffJobId, string | null> {
  const groups = prepGroupsFrom(config?.prepGroups);
  return Object.fromEntries(STAFF_JOB_IDS.map((j) => [j, jobOwner(config, j, groups)])) as Record<StaffJobId, string | null>;
}

/** 這一組負責哪些工作（依 STAFF_JOBS 的順序） */
export function jobsOfGroup(config: StaffConfig | undefined, groupId: string | null): StaffJobId[] {
  if (!groupId) return [];
  const owners = jobOwners(config);
  return STAFF_JOB_IDS.filter((j) => owners[j] === groupId);
}

/** 存回設定用：和預設相同的不存（全部和預設相同 = undefined，設定裡不留這個欄位） */
export function staffJobsSetting(owners: Partial<Record<StaffJobId, string | null>>, groups: readonly PrepGroup[]): StaffJobs | undefined {
  const out: StaffJobs = {};
  for (const j of STAFF_JOBS) {
    if (!(j.id in owners)) continue;
    const want = owners[j.id] ?? null;
    const def = groups.some((g) => g.id === j.defaultGroup) ? j.defaultGroup : null;
    if (want !== def) out[j.id] = want;
  }
  return Object.keys(out).length ? out : undefined;
}

// ---- 各組可以改的設定（PATCH /api/projects/:id/settings） ----

/**
 * 負責這個工作的組別可以改哪些設定（這些頁面上原本就有的設定）。
 * 其他設定（班級、積分規則、分工本身…）只有管理者能改。
 */
export const JOB_SETTINGS: Readonly<Record<StaffJobId, readonly string[]>> = {
  roster: [],
  draw: ['bigRelay', 'relayBibs', 'drawLanes', 'drawLaneUsage', 'drawHeatPins'],
  record: ['finalLaneRule'],
  // 成績公布組按「發公告」（P9）會改公告
  // 大會紀錄也可以改（P10，2026-11-24 使用者決定）
  awards: ['awardSlots', 'resultsPublicPlaces', 'finalLaneRule', 'announcements', 'meetRecords', 'recordNear'],
  // 頒獎順序、換梯次、頒獎人（P11）
  ceremony: ['awardOrder', 'awardSlots', 'awardPresenters', 'awardBatchOrder', 'awardNotes', 'awardScripts'],
  awardCall: [],
  tables: [],
};

/** 這幾個工作合起來可以改的設定 */
export function settingsKeysOf(jobs: readonly StaffJobId[]): Set<string> {
  return new Set(jobs.flatMap((j) => JOB_SETTINGS[j]));
}

/** 各組改設定：{ settings: { 欄位: 新值 | null（null = 清掉） } }；一次最多 10 個欄位 */
export const settingsPatchSchema = z.object({
  settings: z
    .record(z.string().min(1).max(40), z.unknown())
    .refine((r) => Object.keys(r).length >= 1 && Object.keys(r).length <= 10, { message: '一次改 1～10 個設定' }),
});
