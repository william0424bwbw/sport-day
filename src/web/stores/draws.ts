// 抽籤分組結果（和賽程、名單分開讀）：只有組別道次，所有人都能讀（導師只讀得到已公布的年級）；管理者、負責抽籤的組別依年級儲存、可復原。
// 其他裝置儲存、復原時由 WebSocket 推送（kind: draws），讀過的裝置會自動重新讀取（N5）。
import { create } from 'zustand';
import { fetchDraws, publishDraws, putDraws, undoDrawSave, type DrawSaveMeta } from '../services/api';
import { jittered, onDataChanged } from '../services/dataEvents';
import { staffAuth } from './results';
import { useSession } from './session';

interface DrawsStore {
  codes: Record<string, string>;
  lastSave: DrawSaveMeta | null;
  /** 已公布給導師的年級 → 公布時間 */
  published: Record<number, number>;
  /** 每讀一次加 1（編輯畫面用來知道要換成雲端的內容） */
  version: number;
  loaded: boolean;
  loading: boolean;
  error: string | null;
  load: () => Promise<void>;
  /** 收到推送後重新讀取：只換 codes，不加 version（不打斷編輯畫面正在改的內容） */
  refresh: () => Promise<void>;
  /** 一個年級整份取代，完成後重新讀取 */
  save: (grade: number, codes: Record<string, string>) => Promise<{ saved: number; replaced: number }>;
  /** 復原最近一次儲存 */
  undo: () => Promise<{ grade: number; restored: number }>;
  /** 公布／取消公布一個年級（導師看不看得到組道） */
  setPublished: (grade: number, published: boolean) => Promise<void>;
  /** 這台裝置暫時解除鎖定的年級（已公布的年級預設鎖住，不能改、不能重抽；使用者 11/29：抽完怕亂跑） */
  unlocked: Record<number, true>;
  unlock: (grade: number) => void;
}

/** 已公布、這台裝置沒解除鎖定 = 鎖住 */
export const isDrawLocked = (s: Pick<DrawsStore, 'published' | 'unlocked'>, grade: number) => !!s.published[grade] && !s.unlocked[grade];

/** 管理者、各組的身分（伺服器依分工決定能不能存；沒登入 = 一般人） */
const editAuth = () => {
  const a = staffAuth();
  return a.admin || a.prep || a.record ? a : undefined;
};

/** 目前這份抽籤結果的專案和版本標記：背景更新時先問有沒有變，沒變就不下載 */
let current: { projectId: string; version: string } | null = null;

export const useDraws = create<DrawsStore>()((set, get) => ({
  codes: {},
  lastSave: null,
  published: {},
  version: 0,
  unlocked: {},
  loaded: false,
  loading: false,
  error: null,

  load: async () => {
    if (get().loading) return;
    set({ loading: true, error: null });
    try {
      const projectId = useSession.getState().projectId;
      const res = await fetchDraws(projectId, editAuth());
      current = res.version ? { projectId, version: res.version } : null;
      set({ codes: res.codes ?? {}, lastSave: res.lastSave ?? null, published: res.published ?? {}, version: get().version + 1, loaded: true, loading: false });
    } catch (err) {
      set({ loading: false, error: err instanceof Error ? err.message : '讀取抽籤結果失敗' });
    }
  },

  refresh: async () => {
    if (get().loading) return;
    set({ loading: true });
    try {
      const projectId = useSession.getState().projectId;
      const since = get().loaded && current?.projectId === projectId ? current.version : undefined;
      const res = await fetchDraws(projectId, editAuth(), since);
      if ('unchanged' in res) {
        set({ loading: false });
        return;
      }
      current = res.version ? { projectId, version: res.version } : null;
      set({ codes: res.codes ?? {}, lastSave: res.lastSave ?? null, published: res.published ?? {}, loading: false });
    } catch {
      // 背景更新失敗不顯示錯誤，畫面保留上次讀到的內容
      set({ loading: false });
    }
  },

  save: async (grade, codes) => {
    const auth = editAuth();
    if (!auth) throw new Error('需要管理者或負責抽籤的組別密碼');
    const res = await putDraws(useSession.getState().projectId, auth, { grade, codes });
    await get().load();
    return res;
  },

  undo: async () => {
    const auth = editAuth();
    if (!auth) throw new Error('需要管理者或負責抽籤的組別密碼');
    const res = await undoDrawSave(useSession.getState().projectId, auth);
    await get().load();
    return res;
  },

  setPublished: async (grade, published) => {
    const auth = editAuth();
    if (!auth) throw new Error('需要管理者或負責抽籤的組別密碼');
    await publishDraws(useSession.getState().projectId, auth, { grade, published });
    // 重新公布 = 重新鎖住
    if (published) {
      const next = { ...get().unlocked };
      delete next[grade];
      set({ unlocked: next });
    }
    await get().refresh();
  },

  unlock: (grade) => set({ unlocked: { ...get().unlocked, [grade]: true } }),
}));

// 其他裝置更新了抽籤結果：讀過的畫面重新讀取（錯開時間，避免所有手機同時讀）
const refreshDraws = jittered(() => {
  if (useDraws.getState().loaded) void useDraws.getState().refresh();
});
onDataChanged((change) => {
  if (change.kind === 'draws') refreshDraws();
});
