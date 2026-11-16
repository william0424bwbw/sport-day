// 目前身分看得到哪些欄位（依「設定 → 顯示設定」；管理者全部看得到）
import { visibilityOf, type VisibilityMap } from '@shared/visibility';
import { useProject } from '../stores/project';
import { useSession } from '../stores/session';

export function useVisibility(): VisibilityMap {
  const settings = useProject((s) => s.settings);
  const role = useSession((s) => s.role);
  return visibilityOf(settings, role);
}
