// P11 頒獎進度（現在頒到哪、缺誰）：和賽程分開存，一次一個動作；其他裝置改了由 WebSocket 推送（kind: awards）。
import { create } from 'zustand';
import type { AwardOp, AwardProgress } from '@shared/awardProgress';
import { fetchAwardProgress, putAwardOp } from '../services/api';
import { jittered, onDataChanged } from '../services/dataEvents';
import { staffAuth } from './results';
import { useSession } from './session';

interface AwardProgressStore {
  units: AwardProgress;
  loaded: boolean;
  error: string | null;
  load: () => Promise<void>;
  /** 做一個動作；成功後換成雲端的內容，失敗丟出錯誤 */
  apply: (op: AwardOp) => Promise<void>;
}

const projectId = () => useSession.getState().projectId;

export const useAwardProgress = create<AwardProgressStore>()((set) => ({
  units: {},
  loaded: false,
  error: null,
  load: async () => {
    try {
      set({ units: await fetchAwardProgress(projectId(), staffAuth()), loaded: true, error: null });
    } catch (err) {
      set({ error: err instanceof Error ? err.message : '讀取頒獎進度失敗' });
    }
  },
  apply: async (op) => {
    set({ units: await putAwardOp(projectId(), staffAuth(), op), loaded: true, error: null });
  },
}));

// 其他裝置改了：讀過的畫面重新讀取（頒獎時要快，等待時間短一點）
const refresh = jittered(() => {
  if (useAwardProgress.getState().loaded) void useAwardProgress.getState().load();
}, 400);
onDataChanged((change) => {
  if (change.kind === 'awards') refresh();
});
