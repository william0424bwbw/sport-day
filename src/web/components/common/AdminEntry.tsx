// 前台的「後台」入口：所有人都看得到（電腦版頂部列、手機版頂部列）。
// 已登入顯示身分（管理者／○○組），還沒登入顯示「登入」；點了到 /admin（沒登入先選身分、輸入密碼）。
import { LayoutDashboard } from 'lucide-react';
import { useEffect } from 'react';
import { Link } from 'react-router';
import { prepGroupsOf } from '@shared/prepTodos';
import { usePrepSession } from '../../stores/prep';
import { useProject } from '../../stores/project';
import { useRecordSession } from '../../stores/results';
import { useStaffIdentity } from '../../stores/staff';
import { cn } from '../../ui/cn';

let restored = false;

/** 目前後台的身分文字：管理者、組別名稱，或 null（沒登入） */
function useAdminIdentityLabel(): string | null {
  const who = useStaffIdentity();
  const settings = useProject((s) => s.settings);
  useEffect(() => {
    // 這台裝置記住的組別密碼：前台也確認一次，才知道是哪一組
    if (restored) return;
    restored = true;
    void usePrepSession.getState().restore();
    void useRecordSession.getState().restore();
  }, []);
  if (who.admin) return '管理者';
  if (who.groupId) return prepGroupsOf(settings).find((g) => g.id === who.groupId)?.name ?? '工作人員';
  return null;
}

export function AdminEntry({ compact }: { compact?: boolean }) {
  const label = useAdminIdentityLabel();
  return (
    <Link
      to="/admin"
      data-testid="open-admin"
      title="後台：管理者和各組登入（班級、名單、抽籤、成績、頒獎、列印）"
      className={cn(
        'inline-flex shrink-0 items-center gap-1.5 rounded-xl border border-violet-300 bg-violet-600 font-bold text-white shadow-sm hover:bg-violet-700',
        compact ? 'min-h-10 px-2.5 text-sm' : 'min-h-9 px-3 text-sm',
      )}
    >
      <LayoutDashboard className="size-4" aria-hidden />
      <span>後台</span>
      <span
        className={cn(
          'rounded-full px-1.5 py-0.5 text-xs font-bold',
          label ? 'bg-white text-violet-700' : 'bg-violet-500 text-violet-50',
        )}
        data-testid="open-admin-identity"
      >
        {label ?? '登入'}
      </span>
    </Link>
  );
}
