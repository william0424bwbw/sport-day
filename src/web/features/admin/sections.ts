// 後台（/admin）的各區塊：網址 /admin/<區塊>，例如 /admin/draw、/admin/record?unit=…
// 管理者看全部；紀錄組（紀錄組密碼）只看「成績登錄」。
export const ADMIN_SECTIONS = [
  { id: 'classes', label: '班級', adminOnly: true },
  { id: 'roster', label: '選手名單', adminOnly: true },
  { id: 'draw', label: '抽籤分組', adminOnly: true },
  { id: 'record', label: '成績登錄', adminOnly: false },
  { id: 'awards', label: '成績公布・頒獎', adminOnly: true },
  { id: 'tables', label: '表格列印・匯出', adminOnly: true },
  { id: 'settings', label: '設定', adminOnly: true },
] as const;

export type AdminSectionId = (typeof ADMIN_SECTIONS)[number]['id'];

export const isAdminSection = (id: string | undefined): id is AdminSectionId => ADMIN_SECTIONS.some((s) => s.id === id);

/** 後台某個區塊的網址（unit = 成績登錄直接打開這個項目；project = 指定專案，給紀錄組的網址用） */
export function adminPath(section: AdminSectionId, opts: { unit?: string; project?: string } = {}): string {
  const q = new URLSearchParams();
  if (opts.project) q.set('project', opts.project);
  if (opts.unit) q.set('unit', opts.unit);
  const qs = q.toString();
  return `/admin/${section}${qs ? `?${qs}` : ''}`;
}
