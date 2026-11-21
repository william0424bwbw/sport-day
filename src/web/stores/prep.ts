// 賽前準備：各組登入（組別密碼，記在這台裝置）與各組待辦（和賽程分開存，見 src/worker/prep.ts）。
// 身分順序：管理者密碼 → 組別密碼 → 紀錄組密碼（等同紀錄組）。
// 其他裝置改了待辦時由 WebSocket 推送（kind: prep），讀過的裝置會自動重新讀取。
import { create } from 'zustand';
import { ADMIN_ACTOR, applyPrepOp, type PrepActor, type PrepOp, type PrepTodo } from '@shared/prepTodos';
import { ApiError, fetchPrepTodos, putPrepOp, type Auth } from '../services/api';
import { jittered, onDataChanged } from '../services/dataEvents';
import { KEYS, readJSON, writeJSON, writeString } from '../services/storage';
import { useRecordSession, verifiedAdminToken } from './results';
import { useSession } from './session';

const projectId = () => useSession.getState().projectId;

// ---- 組別登入 ----

interface PrepSessionStore {
  groupId: string;
  password: string;
  verified: boolean;
  checking: boolean;
  /** 打開頁面時：確認這台裝置記住的組別密碼 */
  restore: () => Promise<void>;
  /** 用組別密碼登入；密碼不對回傳 false */
  login: (groupId: string, password: string) => Promise<boolean>;
  logout: () => void;
}

export const usePrepSession = create<PrepSessionStore>()((set, get) => ({
  groupId: '',
  password: '',
  verified: false,
  checking: false,

  restore: async () => {
    const saved = readJSON<{ groupId?: string; password?: string }>(KEYS.prepLogin(projectId()));
    const groupId = typeof saved?.groupId === 'string' ? saved.groupId : '';
    const password = typeof saved?.password === 'string' ? saved.password : '';
    set({ groupId, password, verified: false });
    if (!groupId || !password) return;
    set({ checking: true });
    try {
      await fetchPrepTodos(projectId(), { prep: { groupId, password } });
      if (get().password !== password) return;
      set({ verified: true, checking: false });
    } catch (err) {
      if (get().password !== password) return;
      if (err instanceof ApiError && err.status === 401) {
        writeString(KEYS.prepLogin(projectId()), null);
        set({ groupId: '', password: '', verified: false, checking: false });
      } else if (err instanceof ApiError && err.status === 429) set({ verified: false, checking: false });
      // 連不上：先沿用記住的密碼，送出時伺服器會再檢查
      else set({ verified: true, checking: false });
    }
  },

  login: async (groupId, password) => {
    const pw = password.trim();
    set({ checking: true });
    try {
      const res = await fetchPrepTodos(projectId(), { prep: { groupId, password: pw } });
      writeJSON(KEYS.prepLogin(projectId()), { groupId, password: pw });
      set({ groupId, password: pw, verified: true });
      usePrepTodos.setState({ todos: res.todos, who: res.who, loaded: true });
      return true;
    } catch (err) {
      if (err instanceof ApiError && err.status === 401) return false;
      throw err;
    } finally {
      set({ checking: false });
    }
  },

  logout: () => {
    writeString(KEYS.prepLogin(projectId()), null);
    set({ groupId: '', password: '', verified: false });
    usePrepTodos.setState({ todos: [], who: null, loaded: false });
  },
}));

/** 賽前準備用的身分：管理者 → 組別密碼 → 紀錄組密碼 */
export function prepAuth(): Auth {
  const admin = verifiedAdminToken();
  if (admin) return { admin };
  const p = usePrepSession.getState();
  if (p.verified && p.groupId && p.password) return { prep: { groupId: p.groupId, password: p.password } };
  const r = useRecordSession.getState();
  return r.verified && r.password ? { record: r.password } : {};
}

const hasAuth = (a: Auth) => Boolean(a.admin || a.prep || a.record);

// ---- 各組待辦 ----

interface PrepTodosStore {
  todos: PrepTodo[];
  /** 我是誰：admin、組別 id；null = 只能看（或還沒讀到） */
  who: PrepActor | null;
  loaded: boolean;
  loading: boolean;
  error: string | null;
  load: () => Promise<void>;
  /** 做一個動作：畫面先改，雲端回來後以雲端為準；失敗時重新讀取並丟出錯誤 */
  apply: (op: PrepOp) => Promise<void>;
  /** 好幾個動作一起做（畫面一次改好，再依序送出） */
  applyAll: (ops: PrepOp[]) => Promise<void>;
}

export const usePrepTodos = create<PrepTodosStore>()((set, get) => ({
  todos: [],
  who: null,
  loaded: false,
  loading: false,
  error: null,

  load: async () => {
    const auth = prepAuth();
    if (!hasAuth(auth) || get().loading) return;
    set({ loading: true, error: null });
    try {
      const res = await fetchPrepTodos(projectId(), auth);
      set({ todos: res.todos ?? [], who: res.who ?? null, loaded: true, loading: false });
    } catch (err) {
      set({ loading: false, error: err instanceof Error ? err.message : '讀取待辦失敗' });
    }
  },

  apply: (op) => get().applyAll([op]),

  applyAll: async (ops) => {
    const { todos, who } = get();
    if (!who) throw new Error('只能看，不能修改');
    // 先全部套用在畫面上（例：自動列出的檢錄表第一次勾 = 新增＋打勾，畫面馬上打勾），再依序送出。
    // 不能做的動作（別組的、已經滿了）在這裡就丟出錯誤，不送出
    const now = Date.now();
    set({ todos: ops.reduce((list, op) => applyPrepOp(list, op, who, now), todos) });
    try {
      // 全部送完才換成雲端的清單（中途的清單還沒有後面的動作，畫面會閃一下）
      let res: Awaited<ReturnType<typeof putPrepOp>> | null = null;
      for (const op of ops) res = await putPrepOp(projectId(), prepAuth(), op);
      if (res) set({ todos: res.todos ?? [], who: res.who ?? who });
    } catch (err) {
      void get().load();
      throw err;
    }
  },
}));

/** 我是不是管理者 */
export const isPrepAdmin = (who: PrepActor | null) => who === ADMIN_ACTOR;

// 其他裝置改了待辦：讀過的畫面重新讀取（錯開時間）
const refreshPrep = jittered(() => {
  if (usePrepTodos.getState().loaded) void usePrepTodos.getState().load();
});
onDataChanged((change) => {
  if (change.kind === 'prep') refreshPrep();
});
