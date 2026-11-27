import { useEffect, useRef } from 'react';
import { homeViewOf, startOnGrade } from '@shared/meetDate';
import { useProject } from '../stores/project';
import { currentNow, useSession } from '../stores/session';

/**
 * 打開網站時先顯示哪一頁（設定 → 顯示設定 →「打開網站先顯示」）：
 * 雲端資料載入後決定一次，之後使用者自己切換分頁不受影響。管理者維持原本（今日／時間表）。
 * decide(true) = 先到「年級」，decide(false) = 先到「今日」（電腦版：時間表）。
 */
export function useStartPage(decide: (grade: boolean) => void, enabled = true): void {
  const loaded = useProject((s) => s.loaded);
  const done = useRef(false);
  const decideRef = useRef(decide);
  useEffect(() => {
    decideRef.current = decide;
  });
  useEffect(() => {
    if (done.current || !loaded) return;
    done.current = true;
    if (!enabled || useSession.getState().role === 'admin') return;
    const { settings, dates } = useProject.getState();
    decideRef.current(startOnGrade(homeViewOf(settings), dates, currentNow()));
  }, [loaded, enabled]);
}
