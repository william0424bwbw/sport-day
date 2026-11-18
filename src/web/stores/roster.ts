// 選手名單（和賽程分開讀）：管理者看全名，其他人拿到伺服器依設定遮好的名字。
// 名單不常變動：打開會用到名單的畫面時讀一次，管理者匯入、復原後再讀一次。
import { create } from 'zustand';
import type { RosterEntry } from '@shared/roster';
import { fetchRoster, putRoster, undoRosterImport, type RosterImportMeta } from '../services/api';
import { useSession } from './session';

interface RosterStore {
  entries: RosterEntry[];
  importedAt: number | null;
  lastImport: RosterImportMeta | null;
  loaded: boolean;
  loading: boolean;
  error: string | null;
  /** 讀名單（管理者帶密碼） */
  load: () => Promise<void>;
  /** 依班級整份取代，完成後重新讀取 */
  replace: (classes: string[], entries: RosterEntry[]) => Promise<{ replaced: number; inserted: number }>;
  /** 復原最近一次匯入 */
  undo: () => Promise<{ restored: number; classes: string[] }>;
}

const adminToken = () => {
  const s = useSession.getState();
  return s.sync.adminVerified ? s.adminToken : '';
};

export const useRoster = create<RosterStore>()((set, get) => ({
  entries: [],
  importedAt: null,
  lastImport: null,
  loaded: false,
  loading: false,
  error: null,

  load: async () => {
    if (get().loading) return;
    set({ loading: true, error: null });
    try {
      const res = await fetchRoster(useSession.getState().projectId, adminToken() || undefined);
      set({
        entries: Array.isArray(res.entries) ? res.entries : [],
        importedAt: res.importedAt ?? null,
        lastImport: res.lastImport ?? null,
        loaded: true,
        loading: false,
      });
    } catch (err) {
      set({ loading: false, error: err instanceof Error ? err.message : '讀取名單失敗' });
    }
  },

  replace: async (classes, entries) => {
    const token = adminToken();
    if (!token) throw new Error('需要管理者密碼');
    const res = await putRoster(useSession.getState().projectId, token, { classes, entries });
    await get().load();
    return res;
  },

  undo: async () => {
    const token = adminToken();
    if (!token) throw new Error('需要管理者密碼');
    const res = await undoRosterImport(useSession.getState().projectId, token);
    await get().load();
    return res;
  },
}));
