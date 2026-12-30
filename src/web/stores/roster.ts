// 選手名單（和賽程分開讀）：管理者看全名，其他人拿到伺服器依設定遮好的名字。
// 名單不常變動：打開會用到名單的畫面時讀一次，管理者匯入、復原後再讀一次；
// 其他裝置匯入、復原時由 WebSocket 推送（kind: roster），讀過的裝置會自動重新讀取（N5）。
import { create } from 'zustand';
import type { RosterEntry } from '@shared/roster';
import { fetchRoster, putRoster, undoRosterImport, type Auth, type RosterImportMeta } from '../services/api';
import { jittered, onDataChanged } from '../services/dataEvents';
import { staffAuth } from './results';
import { useSession } from './session';

interface RosterStore {
  entries: RosterEntry[];
  importedAt: number | null;
  lastImport: RosterImportMeta | null;
  loaded: boolean;
  loading: boolean;
  error: string | null;
  /** 讀名單（管理者帶密碼；成績登錄頁沒有管理者密碼時改帶記錄組密碼） */
  load: (auth?: Auth) => Promise<void>;
  /** 依班級整份取代，完成後重新讀取 */
  replace: (classes: string[], entries: RosterEntry[]) => Promise<{ replaced: number; inserted: number }>;
  /** 復原最近一次匯入 */
  undo: () => Promise<{ restored: number; classes: string[] }>;
}

/** 上次讀取用的身分（推送後重新讀取時沿用，例如成績登錄頁的記錄組密碼） */
let lastAuth: Auth | undefined;
/** 目前這份名單的專案和版本標記：再讀一次時先問有沒有變，沒變就不下載 */
let current: { projectId: string; version: string } | null = null;

/** 管理者、各組的身分（有分到後台工作的組別看全名；伺服器依分工決定能不能匯入） */
const editAuth = () => {
  const a = staffAuth();
  return a.admin || a.prep || a.record ? a : undefined;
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
      const projectId = useSession.getState().projectId;
      const since = get().loaded && current?.projectId === projectId ? current.version : undefined;
      const res = await fetchRoster(projectId, editAuth() ?? auth, since);
      if ('unchanged' in res) {
        set({ loading: false });
        return;
      }
      current = res.version ? { projectId, version: res.version } : null;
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
    const a = editAuth();
    if (!a) throw new Error('需要管理者或負責選手名單的組別密碼');
    const res = await putRoster(useSession.getState().projectId, a, { classes, entries });
    await get().load();
    return res;
  },

  undo: async () => {
    const a = editAuth();
    if (!a) throw new Error('需要管理者或負責選手名單的組別密碼');
    const res = await undoRosterImport(useSession.getState().projectId, a);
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
