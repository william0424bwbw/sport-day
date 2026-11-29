// P13 練習場演練指引：練習場提示條、後台「賽前準備 → 練習場」都有「演練指引」按鈕，點了直接在畫面上看（內容同列印的操作卡 docs/guide/card-practice.md）。
import { BookOpen } from 'lucide-react';
import { useMemo, useState } from 'react';
import { officialIdOf } from '@shared/practice';
import { useMeetName } from '../../hooks/useMeetName';
import { useSession } from '../../stores/session';
import { cn } from '../../ui/cn';
import { Modal } from '../../ui/Modal';
import { localizeBlocks } from '../dutyCards/cardMarkdown';
import { cardBlocks, cardUrl } from '../dutyCards/cards';
import { DutyCardSheet } from '../dutyCards/DutyCardSheet';

export function PracticeGuideButton({ className, label = '演練指引' }: { className?: string; label?: string }) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <button type="button" onClick={() => setOpen(true)} className={cn('inline-flex items-center gap-1', className)} data-testid="practice-guide-open">
        <BookOpen className="size-4" aria-hidden />
        {label}
      </button>
      {open && <PracticeGuideModal onClose={() => setOpen(false)} />}
    </>
  );
}

function PracticeGuideModal({ onClose }: { onClose: () => void }) {
  const meetName = useMeetName();
  const projectId = useSession((s) => s.projectId);
  // 網址寫正式專案的（管理者從正式版建立、分享練習場）
  const official = officialIdOf(projectId);
  const blocks = useMemo(() => localizeBlocks(cardBlocks('practice'), location.origin, official), [official]);
  return (
    <Modal open onClose={onClose} title="練習場演練指引" variant="fullscreen" width="2xl">
      <div className="mx-auto max-w-3xl" data-testid="practice-guide">
        <DutyCardSheet id="practice" blocks={blocks} meetName={meetName} url={cardUrl('practice', location.origin, official)} scale={1} />
        <p className="mt-3 text-xs text-slate-500">要印出來：後台「表格列印・匯出 → 當天操作卡 → 練習場演練」。</p>
      </div>
    </Modal>
  );
}
