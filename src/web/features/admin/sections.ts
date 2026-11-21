// 後台（/admin）的各區塊：網址 /admin/<區塊>，例如 /admin/draw、/admin/record?unit=…
// 管理者看全部；紀錄組（紀錄組密碼）看「賽前準備」和「成績登錄」；各組（組別密碼）只看「賽前準備」。
// access：admin = 只有管理者；record = 管理者、紀錄組；prep = 管理者、紀錄組、各組
export const ADMIN_SECTIONS = [
  { id: 'prep', label: '賽前準備', access: 'prep' },
  { id: 'classes', label: '班級', access: 'admin' },
  { id: 'roster', label: '選手名單', access: 'admin' },
  { id: 'draw', label: '抽籤分組', access: 'admin' },
  { id: 'record', label: '成績登錄', access: 'record' },
  { id: 'awards', label: '成績公布・頒獎', access: 'admin' },
  { id: 'tables', label: '表格列印・匯出', access: 'admin' },
  { id: 'settings', label: '設定', access: 'admin' },
] as const;

export type AdminSectionId = (typeof ADMIN_SECTIONS)[number]['id'];

export const isAdminSection = (id: string | undefined): id is AdminSectionId => ADMIN_SECTIONS.some((s) => s.id === id);

/** 目前登入的身分（可以同時有好幾種：這台裝置記住了不同的密碼） */
export interface AdminIdentity {
  admin: boolean;
  recorder: boolean;
  /** 用組別密碼登入（賽前準備） */
  group: boolean;
}

/** 這個身分能不能打開這個區塊 */
export function canOpenSection(access: (typeof ADMIN_SECTIONS)[number]['access'], who: AdminIdentity): boolean {
  if (who.admin) return true;
  if (access === 'record') return who.recorder;
  if (access === 'prep') return who.recorder || who.group;
  return false;
}

/** 後台某個區塊的網址（unit = 成績登錄直接打開這個項目；project = 指定專案，給紀錄組的網址用） */
export function adminPath(section: AdminSectionId, opts: { unit?: string; project?: string } = {}): string {
  const q = new URLSearchParams();
  if (opts.project) q.set('project', opts.project);
  if (opts.unit) q.set('unit', opts.unit);
  const qs = q.toString();
  return `/admin/${section}${qs ? `?${qs}` : ''}`;
}
