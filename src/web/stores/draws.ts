// 抽籤分組結果（和賽程、名單分開讀）：只有組別道次，所有人都能讀；管理者依年級儲存、可復原。
import { create } from 'zustand';
import { fetchDraws, putDraws, undoDrawSave, type DrawSaveMeta } from '../services/api';
import { useSession } from './session';

interface DrawsStore {
  codes: Record<string, string>;
  lastSave: DrawSaveMeta | null;
  /** 每讀一次加 1（編輯畫面用來知道要換成雲端的內容） */
  version: number;
  loaded: boolean;
  loading: boolean;
  error: string | null;
  load: () => Promise<void>;
  /** 一個年級整份取代，完成後重新讀取 */
  save: (grade: number, codes: Record<string, string>) => Promise<{ saved: number; replaced: number }>;
  /** 復原最近一次儲存 */
  undo: () => Promise<{ grade: number; restored: number }>;
}

const adminToken = () => {
  const s = useSession.getState();
  return s.sync.adminVerified ? s.adminToken : '';
};

export const useDraws = create<DrawsStore>()((set, get) => ({
  codes: {},
  lastSave: null,
  version: 0,
  loaded: false,
  loading: false,
  error: null,

  load: async () => {
    if (get().loading) return;
    set({ loading: true, error: null });
    try {
      const res = await fetchDraws(useSession.getState().projectId, adminToken() || undefined);
      set({ codes: res.codes ?? {}, lastSave: res.lastSave ?? null, version: get().version + 1, loaded: true, loading: false });
    } catch (err) {
      set({ loading: false, error: err instanceof Error ? err.message : '讀取抽籤結果失敗' });
    }
  },

  save: async (grade, codes) => {
    const token = adminToken();
    if (!token) throw new Error('需要管理者密碼');
    const res = await putDraws(useSession.getState().projectId, token, { grade, codes });
    await get().load();
    return res;
  },

  undo: async () => {
    const token = adminToken();
    if (!token) throw new Error('需要管理者密碼');
    const res = await undoDrawSave(useSession.getState().projectId, token);
    await get().load();
    return res;
  },
}));
