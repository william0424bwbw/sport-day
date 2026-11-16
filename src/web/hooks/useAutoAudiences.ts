// 管理者（已驗證密碼）載入雲端資料後，還沒設定受眾的賽程依標題自動勾選一次，
// 之後一律以勾選為準。結果會存回雲端（有版本紀錄，可以還原），並提示管理者檢查。
import { useEffect } from 'react';
import { hasAudience } from '@shared/blocks';
import { useProject } from '../stores/project';
import { useSession } from '../stores/session';
import { toast } from '../ui/Toast';
import { useCanEdit } from './useCanEdit';

export function useAutoAudiences(): void {
  const canEdit = useCanEdit();
  const loaded = useProject((s) => s.loaded);
  const untagged = useProject((s) => s.events.some((e) => !hasAudience(e)));
  // 已經和雲端同步過（不是只有本機快取），也沒有等待上傳的修改
  const synced = useSession((s) => s.sync.updatedAt !== null && !s.sync.pending && s.sync.connection !== 'offline');

  useEffect(() => {
    if (!canEdit || !loaded || !synced || !untagged) return;
    const n = useProject.getState().applyGuessedAudiences();
    if (n) toast(`已依標題自動勾選 ${n} 筆賽程的受眾，請到各賽程或「設定 → 積木管理」檢查`, 'success');
  }, [canEdit, loaded, synced, untagged]);
}
