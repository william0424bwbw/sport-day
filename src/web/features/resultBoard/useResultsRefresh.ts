// 成績公告、總錦標的資料更新：進入畫面時讀一次；之後成績寫入、公布、清除時由 WebSocket 推送（kind: results）再讀（N5）。
// 推送可能漏接，畫面開著時每 5 分鐘保險再讀一次（先問伺服器成績版本有沒有變，沒變不下載，只讀 1 列）；分頁在背景時不讀，回到前景時資料超過 5 分鐘就馬上讀。
// 只動到未公布成績的推送（draft）：一般人看不到，不讀；記錄組、管理者才讀。
import { useEffect } from 'react';
import { jittered, onDataChanged } from '../../services/dataEvents';
import { recordAuth, useResults } from '../../stores/results';

export const REFRESH_MS = 5 * 60_000;

export function refreshResults() {
  void useResults.getState().load(undefined, { check: true });
}

/** 看得到未公布的成績（記錄組、管理者） */
const seesDrafts = () => {
  const a = recordAuth();
  return Boolean(a.admin || a.record);
};

export function useResultsRefresh(active: boolean) {
  useEffect(() => {
    if (!active) return;
    refreshResults();
    const visible = () => document.visibilityState === 'visible';
    const timer = window.setInterval(() => {
      if (visible()) refreshResults();
    }, REFRESH_MS);
    /** 在背景時收到推送：回到前景馬上讀 */
    let missed = false;
    const onVisible = () => {
      if (!visible()) return;
      const at = useResults.getState().loadedAt;
      if (missed || at === null || Date.now() - at >= REFRESH_MS) {
        missed = false;
        refreshResults();
      }
    };
    // 推送：錯開 0～3 秒再讀（很多手機同時收到），連續幾筆只讀一次；背景分頁等回到前景再讀
    const pushed = jittered(() => {
      if (visible()) refreshResults();
      else missed = true;
    }, 3_000);
    const unsub = onDataChanged((change) => {
      if (change.kind !== 'results') return;
      if (change.draft && !seesDrafts()) return;
      pushed();
    });
    document.addEventListener('visibilitychange', onVisible);
    return () => {
      window.clearInterval(timer);
      pushed.cancel();
      unsub();
      document.removeEventListener('visibilitychange', onVisible);
    };
  }, [active]);
}
