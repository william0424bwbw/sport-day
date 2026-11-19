// 顯示設定：管理者勾選「導師」「工作人員」各自看得到哪些欄位（存在 settings.visibility）。
// 只是畫面上不顯示，不是保密：資料本身仍可透過 API 讀取。管理者一律看得到全部。
import type { ProjectSettings, Role } from './types';

export const VISIBILITY_FIELDS = [
  { id: 'audience', label: '受眾（年級）' },
  { id: 'checkIn', label: '檢錄時間與地點' },
  { id: 'venues', label: '場地' },
  { id: 'referees', label: '裁判分工' },
  { id: 'equipment', label: '器材' },
  { id: 'crew', label: '志工與公差' },
  { id: 'laneNote', label: '道次備註' },
  { id: 'attachments', label: '道次表／選手名單' },
  { id: 'rundown', label: '細流表（輸出）' },
] as const;

export type VisibilityField = (typeof VISIBILITY_FIELDS)[number]['id'];
export type ViewerRole = Exclude<Role, 'admin'>;
export type VisibilityMap = Record<VisibilityField, boolean>;

const ALL_VISIBLE = Object.fromEntries(VISIBILITY_FIELDS.map((f) => [f.id, true])) as VisibilityMap;

/** 預設值與原本的行為相同：導師看不到器材、志工與公差、細流表 */
export const DEFAULT_VISIBILITY: Record<ViewerRole, VisibilityMap> = {
  teacher: { ...ALL_VISIBLE, equipment: false, crew: false, rundown: false },
  staff: { ...ALL_VISIBLE },
};

/** 某個身分看得到哪些欄位（管理者全部看得到；沒設定過的欄位用預設值） */
export function visibilityOf(settings: ProjectSettings | undefined, role: Role): VisibilityMap {
  if (role === 'admin') return { ...ALL_VISIBLE };
  const saved = (settings?.visibility as Partial<Record<ViewerRole, Partial<VisibilityMap>>> | undefined)?.[role];
  const out = { ...DEFAULT_VISIBILITY[role] };
  if (saved && typeof saved === 'object') {
    for (const f of VISIBILITY_FIELDS) if (typeof saved[f.id] === 'boolean') out[f.id] = saved[f.id] as boolean;
  }
  return out;
}

/** 改一個欄位後的完整 settings.visibility（兩個身分都寫完整，方便之後讀取） */
export function withVisibility(
  settings: ProjectSettings | undefined,
  role: ViewerRole,
  field: VisibilityField,
  visible: boolean,
): Record<ViewerRole, VisibilityMap> {
  return {
    teacher: visibilityOf(settings, 'teacher'),
    staff: visibilityOf(settings, 'staff'),
    [role]: { ...visibilityOf(settings, role), [field]: visible },
  };
}
