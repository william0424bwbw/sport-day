// 練習場提示條：在練習場的每一頁（前台電腦版、手機版、後台）最上方都看得到，並可一鍵回到正式版。
import { isPracticeId } from '@shared/practice';
import { FlaskConical, Undo2 } from 'lucide-react';
import { useSession } from '../../stores/session';
import { cn } from '../../ui/cn';
import { leavePractice } from './practiceNav';
import { PracticeGuideButton } from './PracticeGuide';

/** 斜紋背景（青綠色），一眼就跟正式版不一樣 */
const STRIPES = {
  backgroundImage: 'repeating-linear-gradient(135deg, rgb(13 148 136) 0 14px, rgb(15 118 110) 14px 28px)',
};

export function PracticeBanner({ className }: { className?: string }) {
  const projectId = useSession((s) => s.projectId);
  if (!isPracticeId(projectId)) return null;
  return (
    <div
      role="status"
      data-testid="practice-banner"
      className={cn('flex min-h-9 shrink-0 items-center gap-2 px-3 py-1 text-white', className)}
      style={STRIPES}
    >
      <FlaskConical className="size-4 shrink-0" aria-hidden />
      <p className="min-w-0 flex-1 text-sm leading-snug font-bold [text-shadow:0_1px_1px_rgb(0_0_0/0.25)]">
        練習場
        <span className="hidden font-semibold sm:inline">：這裡的修改不會影響正式資料</span>
        <span className="font-semibold sm:hidden">：不影響正式資料</span>
      </p>
      <PracticeGuideButton className="min-h-8 shrink-0 rounded-lg bg-teal-900/40 px-2.5 text-sm font-bold text-white hover:bg-teal-900/60" />
      <button
        type="button"
        onClick={() => leavePractice(projectId)}
        className="inline-flex min-h-8 shrink-0 items-center gap-1 rounded-lg bg-white px-2.5 text-sm font-bold text-teal-800 shadow-sm hover:bg-teal-50"
        data-testid="leave-practice"
      >
        <Undo2 className="size-4" aria-hidden />
        回到正式版
      </button>
    </div>
  );
}
