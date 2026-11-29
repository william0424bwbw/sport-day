// 清空、重抽抽籤前的自動備份（一鍵備份同一個功能，見 BackupCard.tsx、src/worker/fullBackup.ts）
import type { BackupReason } from '@shared/fullBackup';
import { createBackup } from '../../services/api';
import { useSession } from '../../stores/session';
import { confirmDialog } from '../../ui/ConfirmDialog';
import { toast } from '../../ui/Toast';

const adminToken = () => {
  const s = useSession.getState();
  return s.sync.adminVerified ? s.adminToken : '';
};

/**
 * 清空、重抽前自動備份。成功（或不是管理者、沒辦法備份時）回傳 true 繼續；
 * 備份失敗時問要不要仍然繼續。
 */
export async function autoBackup(reason: BackupReason): Promise<boolean> {
  const token = adminToken();
  if (!token) return true;
  try {
    await createBackup(useSession.getState().projectId, token, reason);
    toast('已自動備份（後台「賽前準備 → 一鍵備份」可以下載）', 'success');
    return true;
  } catch (err) {
    return confirmDialog({
      title: '自動備份失敗',
      message: `${err instanceof Error ? err.message : '沒辦法備份'}。仍要繼續嗎？（建議先到「賽前準備 → 一鍵備份」手動備份）`,
      confirmText: '仍要繼續',
      cancelText: '先不要',
      danger: true,
    });
  }
}

