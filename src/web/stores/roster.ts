// 選手名單（和賽程分開讀）：管理者看全名，其他人拿到伺服器依設定遮好的名字。
// 名單不常變動：打開會用到名單的畫面時讀一次，管理者匯入、復原後再讀一次；
// 其他裝置匯入、復原時由 WebSocket 推送（kind: roster），讀過的裝置會自動重新讀取（N5）。
import { create } from 'zustand';
import type { RosterEntry } from '@shared/roster';
import { fetchRoster, putRoster, undoRosterImport, type Auth, type RosterImportMeta } from '../services/api';
import { jittered, onDataChanged } from '../services/dataEvents';
import { useSession } from './session';

interface RosterStore {
  entries: RosterEntry[];
  importedAt: number | null;
  lastImport: RosterImportMeta | null;
  loaded: boolean;
  loading: boolean;
  error: string | null;
  /** 讀名單（管理者帶密碼；成績登錄頁沒有管理者密碼時改帶紀錄組密碼） */
  load: (auth?: Auth) => Promise<void>;
  /** 依班級整份取代，完成後重新讀取 */
  replace: (classes: string[], entries: RosterEntry[]) => Promise<{ replaced: number; inserted: number }>;
  /** 復原最近一次匯入 */
  undo: () => Promise<{ restored: number; classes: string[] }>;
}

/** 上次讀取用的身分（推送後重新讀取時沿用，例如成績登錄頁的紀錄組密碼） */
let lastAuth: Auth | undefined;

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

  load: async (auth) => {
    if (get().loading) return;
    lastAuth = auth;
    set({ loading: true, error: null });
    try {
      const token = adminToken();
      const res = await fetchRoster(useSession.getState().projectId, token ? { admin: token } : auth);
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

// 其他裝置更新了名單：讀過名單的畫面重新讀取（錯開時間，避免所有手機同時讀）
const refreshRoster = jittered(() => {
  if (useRoster.getState().loaded) void useRoster.getState().load(lastAuth);
});
onDataChanged((change) => {
  if (change.kind === 'roster') refreshRoster();
});
