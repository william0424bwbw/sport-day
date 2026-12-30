// 後台（/admin）的各區塊：網址 /admin/<區塊>，例如 /admin/draw、/admin/record?unit=…
// 管理者看全部；各組（組別密碼，記錄組也可以用記錄組密碼）看「賽前準備」，以及分工設定裡分給自己這一組的工作頁面。
// access：admin = 只有管理者；prep = 管理者、所有組別；其他 = 工作（shared/staffJobs.ts），負責這個工作的那一組
import type { StaffJobId } from '@shared/staffJobs';

// 選單照「什麼時候用」分成四區（使用者 11/29）：賽前 → 比賽當天 → 列印・匯出 → 系統（只有管理者：備份、練習場、規則…）
export const ADMIN_GROUPS = [
  { id: 'before', label: '賽前' },
  { id: 'day', label: '比賽當天' },
  { id: 'print', label: '列印・匯出' },
  { id: 'system', label: '系統' },
] as const;
export type AdminGroupId = (typeof ADMIN_GROUPS)[number]['id'];

export const ADMIN_SECTIONS = [
  { id: 'prep', label: '賽前準備', access: 'prep', group: 'before' },
  { id: 'classes', label: '班級', access: 'admin', group: 'before' },
  { id: 'roster', label: '選手名單', access: 'roster', group: 'before' },
  { id: 'draw', label: '抽籤分組', access: 'draw', group: 'before' },
  { id: 'record', label: '成績登錄', access: 'record', group: 'day' },
  { id: 'awards', label: '成績公布・頒獎', access: 'awards', group: 'day' },
  // 頒獎・司令台：司儀（ceremony）和點名的人（awardCall）用同一頁
  { id: 'ceremony', label: '頒獎・司令台', access: ['ceremony', 'awardCall'], group: 'day' },
  { id: 'tables', label: '表格列印・匯出', access: 'tables', group: 'print' },
  // 場地（地圖、檢錄地點、各班休息區）與比賽日：12/30 從前台設定搬來
  { id: 'venues', label: '場地・比賽日', access: 'admin', group: 'system' },
  // 系統：一鍵備份、版本紀錄、練習場、活動名稱與規則、記錄組密碼、清除成績（網址仍是 /admin/settings）
  { id: 'settings', label: '系統', access: 'admin', group: 'system' },
] as const satisfies readonly {
  id: string;
  label: string;
  access: 'admin' | 'prep' | StaffJobId | readonly StaffJobId[];
  group: AdminGroupId;
}[];

export type AdminSectionId = (typeof ADMIN_SECTIONS)[number]['id'];
export type SectionAccess = (typeof ADMIN_SECTIONS)[number]['access'];

export const isAdminSection = (id: string | undefined): id is AdminSectionId => ADMIN_SECTIONS.some((s) => s.id === id);

/** 目前登入的身分 */
export interface AdminIdentity {
  admin: boolean;
  /** 用組別密碼（或記錄組密碼）登入了某一組 */
  group: boolean;
  /** 這一組負責的工作 */
  jobs: readonly StaffJobId[];
}

/** 這個身分能不能打開這個區塊 */
export function canOpenSection(access: SectionAccess, who: AdminIdentity): boolean {
  if (who.admin) return true;
  if (access === 'admin') return false;
  if (access === 'prep') return who.group;
  if (Array.isArray(access)) return access.some((j: StaffJobId) => who.jobs.includes(j));
  return who.jobs.includes(access as StaffJobId);
}

/** 某一組（工作清單）看得到的區塊 */
export const sectionsForJobs = (jobs: readonly StaffJobId[]) =>
  ADMIN_SECTIONS.filter((s) => canOpenSection(s.access, { admin: false, group: true, jobs }));

/** 後台某個區塊的網址（unit = 成績登錄直接打開這個項目；project = 指定專案，給記錄組的網址用） */
export function adminPath(section: AdminSectionId, opts: { unit?: string; project?: string } = {}): string {
  const q = new URLSearchParams();
  if (opts.project) q.set('project', opts.project);
  if (opts.unit) q.set('unit', opts.unit);
  const qs = q.toString();
  return `/admin/${section}${qs ? `?${qs}` : ''}`;
}
