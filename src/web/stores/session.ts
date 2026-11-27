// I3：工作階段 store（角色、密碼、選取、篩選、時鐘、同步狀態；實作 SessionStore 合約）
import { create } from 'zustand';
import { DAY_END_MIN, DAY_START_MIN, DEFAULT_PROJECT_ID } from '@shared/constants';
import { isPracticeId } from '@shared/practice';
import { AUTOPLAY_LAST_MIN, simDateTime, simMinAt } from '@shared/simClock';
import { nowMinutes } from '@shared/time';
import type { Role } from '@shared/types';
import { PROJECT_ID_RE } from '../services/api';
import { KEYS, LEGACY_CLOUD_CFG_KEY, readJSON, readString, writeString } from '../services/storage';
import { toast } from '../ui/Toast';
import type { ClockState, SessionStore, SyncStatus } from './contracts';

const ROLES: readonly Role[] = ['admin', 'staff', 'teacher'];
const isRole = (v: unknown): v is Role => typeof v === 'string' && (ROLES as readonly string[]).includes(v);
const isProjectId = (v: unknown): v is string => typeof v === 'string' && PROJECT_ID_RE.test(v);

export { AUTOPLAY_INTERVAL_MS, AUTOPLAY_STEP_MIN } from '@shared/simClock';
const DEFAULT_SIM_MIN = 610;

/**
 * 舊版（同網域）存過的雲端設定搬到新版：管理者不用重新輸入密碼。
 * 只在新版沒有對應設定時搬移，搬過一次就不再處理。
 */
export function migrateLegacySettings(): void {
  if (readString(KEYS.legacyMigrated)) return;
  const legacy = readJSON<{ adminToken?: unknown; projectId?: unknown }>(LEGACY_CLOUD_CFG_KEY);
  if (legacy) {
    if (typeof legacy.adminToken === 'string' && legacy.adminToken && readString(KEYS.adminToken) === null) {
      writeString(KEYS.adminToken, legacy.adminToken);
    }
    if (isProjectId(legacy.projectId) && readString(KEYS.projectId) === null) {
      writeString(KEYS.projectId, legacy.projectId);
    }
  }
  writeString(KEYS.legacyMigrated, '1');
}

function urlParams(): URLSearchParams {
  try {
    return new URLSearchParams(typeof location === 'undefined' ? '' : location.search);
  } catch {
    return new URLSearchParams();
  }
}

/** 初始值：網址列 ?role= / ?project= 優先，其次是 localStorage */
function initialState(): Pick<SessionStore, 'role' | 'projectId' | 'adminToken' | 'clock'> {
  migrateLegacySettings();
  const params = urlParams();
  const urlRole = params.get('role');
  const urlProject = params.get('project');
  const savedRole = readString(KEYS.role);
  const savedProject = readString(KEYS.projectId);
  const savedSim = Number(readString(KEYS.simMin));
  // 網址帶了 ?project=（例如給紀錄組的網址、練習場網址）：記下來，之後直接打開首頁也留在同一個專案
  if (isProjectId(urlProject)) writeString(KEYS.projectId, urlProject);
  return {
    role: isRole(urlRole) ? urlRole : isRole(savedRole) ? savedRole : 'teacher',
    projectId: isProjectId(urlProject) ? urlProject : isProjectId(savedProject) ? savedProject : DEFAULT_PROJECT_ID,
    adminToken: readString(KEYS.adminToken) ?? '',
    clock: {
      mode: 'real',
      simMin: Number.isFinite(savedSim) && savedSim >= DAY_START_MIN && savedSim <= DAY_END_MIN ? savedSim : DEFAULT_SIM_MIN,
      autoplay: false,
      simDate: null,
      playAt: null,
      playFrom: DEFAULT_SIM_MIN,
    },
  };
}

export const INITIAL_SYNC: SyncStatus = {
  connection: 'connecting',
  pending: false,
  updatedAt: null,
  adminVerified: false,
  adminChecking: false,
  online: null,
  error: null,
};

const EMPTY_FILTER: SessionStore['filter'] = { grade: null, venueId: null, query: '' };

export const useSession = create<SessionStore>((set) => ({
  ...initialState(),
  currentDayId: null,
  selectedEventId: null,
  filter: EMPTY_FILTER,
  // 有記住的管理者密碼：啟動同步後會先確認，這段期間算「確認中」
  sync: { ...INITIAL_SYNC, adminChecking: Boolean(readString(KEYS.adminToken)) },
  setRole: (role) => set({ role }),
  setAdminToken: (token) => set({ adminToken: token.trim() }),
  setProjectId: (id) => {
    const projectId = id.trim().replace(/[^A-Za-z0-9_-]/g, '_').slice(0, 64) || DEFAULT_PROJECT_ID;
    set((s) =>
      s.projectId === projectId
        ? s
        : {
            projectId,
            currentDayId: null,
            selectedEventId: null,
            // 模擬時間只在練習場能用：回到正式版一律用真實時間
            ...(isPracticeId(projectId) ? {} : { clock: { ...s.clock, mode: 'real' as const, autoplay: false } }),
          },
    );
  },
  setCurrentDay: (currentDayId) => set({ currentDayId }),
  selectEvent: (selectedEventId) => set({ selectedEventId }),
  setFilter: (patch) => set((s) => ({ filter: { ...s.filter, ...patch } })),
  clearFilter: () => set({ filter: EMPTY_FILTER }),
  setClock: (patch) =>
    set((s) => {
      // 正式專案沒有模擬時間（只在練習場演練用），不管誰呼叫都維持真實時間
      if (!isPracticeId(s.projectId)) return { clock: { ...s.clock, mode: 'real', autoplay: false } };
      const clock: ClockState = { ...s.clock, ...patch };
      clock.simMin = Math.min(DAY_END_MIN, Math.max(DAY_START_MIN, clock.simMin));
      // 快轉只在模擬模式有意義
      if (patch.autoplay) clock.mode = 'sim';
      if (clock.mode === 'real') clock.autoplay = false;
      if (!clock.autoplay) clock.playAt = null;
      // 開始快轉、快轉中改了時間：從現在、這個分鐘重新算（同步過來的 playAt 照用）
      else if (patch.playAt === undefined && (!s.clock.autoplay || patch.simMin !== undefined)) {
        clock.playAt = Date.now();
        clock.playFrom = clock.simMin;
      }
      return { clock };
    }),
  setSync: (patch) => set((s) => ({ sync: { ...s.sync, ...patch } })),
}));

/** 是否正在用模擬時間（只有練習場可以；正式專案一律用真實時間） */
export const isSimClock = (s: Pick<SessionStore, 'clock' | 'projectId'>): boolean => s.clock.mode === 'sim' && isPracticeId(s.projectId);

/** 目前專案能不能用模擬時間（練習場才能） */
export const canSimulateClock = (s: Pick<SessionStore, 'projectId'>): boolean => isPracticeId(s.projectId);

/** 目前時間（分鐘）：模擬模式用模擬時間，否則用真實時間（取整數分鐘，與舊版 getCurrentLiveMinutes 相同） */
export function currentClockMin(): number {
  const s = useSession.getState();
  return isSimClock(s) ? s.clock.simMin : Math.floor(nowMinutes());
}

/** 現在的日期時間：模擬模式用模擬日期＋模擬時間（沒設日期 = 今天），否則用真實時間 */
export function currentNow(): Date {
  const s = useSession.getState();
  return isSimClock(s) ? simDateTime(s.clock.simDate, s.clock.simMin, new Date()) : new Date();
}

// ---- 保存設定到 localStorage ----
useSession.subscribe((s, prev) => {
  if (s.adminToken !== prev.adminToken) writeString(KEYS.adminToken, s.adminToken || null);
  if (s.projectId !== prev.projectId) writeString(KEYS.projectId, s.projectId);
  if (s.role !== prev.role) writeString(KEYS.role, s.role);
  if (s.clock.simMin !== prev.clock.simMin) writeString(KEYS.simMin, String(s.clock.simMin));
});

// ---- 模擬時間快轉（舊版 toggleAutoPlaySim） ----
let autoplayTimer: ReturnType<typeof setInterval> | null = null;
/** 套用雲端同步過來的模擬時間時不跳提示（別台開始快轉，這台不用每次都提示） */
let quietClock = false;

/** 套用雲端的模擬時間（不跳快轉提示） */
export function applySyncedClock(patch: Partial<ClockState>): void {
  quietClock = true;
  try {
    useSession.getState().setClock(patch);
  } finally {
    quietClock = false;
  }
}

function stopAutoplayTimer() {
  if (autoplayTimer) clearInterval(autoplayTimer);
  autoplayTimer = null;
}

useSession.subscribe((s, prev) => {
  if (s.clock.autoplay === prev.clock.autoplay) return;
  if (s.clock.autoplay) {
    stopAutoplayTimer();
    autoplayTimer = setInterval(() => {
      const { clock } = useSession.getState();
      if (!clock.autoplay || clock.playAt === null) return;
      const min = simMinAt({ min: clock.playFrom, playAt: clock.playAt }, Date.now());
      if (min >= AUTOPLAY_LAST_MIN) {
        useSession.setState({ clock: { ...clock, simMin: AUTOPLAY_LAST_MIN, autoplay: false, playAt: null } });
        toast('模擬時間已抵達 17:00 結束');
        return;
      }
      if (min !== clock.simMin) useSession.setState({ clock: { ...clock, simMin: min } });
    }, 1_000);
    if (!quietClock) toast('▶ 啟動快轉測試：每 5 秒時間線自動前進 10 分鐘');
  } else {
    const reachedEnd = s.clock.simMin >= AUTOPLAY_LAST_MIN;
    stopAutoplayTimer();
    if (!reachedEnd && !quietClock) toast('已暫停自動快轉模擬');
  }
});
