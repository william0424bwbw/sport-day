// 成績公告、總錦標的資料更新：成績沒有即時推送，進入畫面時讀一次，之後畫面開著每 60 秒再讀；
// 分頁在背景時不讀，回到前景時資料超過 60 秒就馬上讀。
import { useEffect } from 'react';
import { useResults } from '../../stores/results';

export const REFRESH_MS = 60_000;

export function refreshResults() {
  void useResults.getState().load();
}

export function useResultsRefresh(active: boolean) {
  useEffect(() => {
    if (!active) return;
    refreshResults();
    const visible = () => document.visibilityState === 'visible';
    const timer = window.setInterval(() => {
      if (visible()) refreshResults();
    }, REFRESH_MS);
    const onVisible = () => {
      const at = useResults.getState().loadedAt;
      if (visible() && (at === null || Date.now() - at >= REFRESH_MS)) refreshResults();
    };
    document.addEventListener('visibilitychange', onVisible);
    return () => {
      window.clearInterval(timer);
      document.removeEventListener('visibilitychange', onVisible);
    };
  }, [active]);
}
