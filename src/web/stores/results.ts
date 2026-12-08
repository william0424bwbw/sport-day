// 成績登錄（見 docs/results.md）：記錄組照紙本輸入成績、上傳蓋章成績單照片；管理者公布。
// 身分：管理者密碼（已驗證）優先，其次是記錄組密碼（成績登錄頁輸入一次後記在這台裝置）。
import { create } from 'zustand';
import type { FinalLane } from '@shared/finalAdvance';
import type { ResultRow, ResultUnit } from '@shared/resultTypes';
import {
  ApiError,
  checkRecordPassword,
  deleteResultPhoto,
  fetchResults,
  publishFinalLanesApi,
  publishResultUnit,
  putResultUnit,
  uploadResultPhoto,
  type Auth,
} from '../services/api';
import { KEYS, readString, writeString } from '../services/storage';
// prep.ts 也引用這個檔案；這裡只在函式裡用到 usePrepSession（執行時已經載入好）
import { usePrepSession } from './prep';
import { useSession } from './session';

/** 伺服器回的名次：清單；舊版伺服器回數字 N =「前 N 名」 */
const normalizePublicPlaces = (v: number[] | number | null | undefined): number[] | null =>
  Array.isArray(v) ? v : typeof v === 'number' ? Array.from({ length: v }, (_, i) => i + 1) : null;

const projectId = () => useSession.getState().projectId;

/** 已驗證的管理者密碼（沒有 = 空字串） */
export const verifiedAdminToken = () => {
  const s = useSession.getState();
  return s.sync.adminVerified ? s.adminToken : '';
};

// ---- 記錄組登入 ----

interface RecordSessionStore {
  /** 這台裝置記住的記錄組密碼 */
  password: string;
  /** 密碼已確認正確（或離線時沿用上次記住的） */
  verified: boolean;
  checking: boolean;
  /** 讀取記住的密碼並重新確認（換專案時也要呼叫） */
  restore: () => Promise<void>;
  /** 輸入密碼登入；回傳是否正確（連不上時丟出錯誤） */
  login: (password: string) => Promise<boolean>;
  logout: () => void;
}

export const useRecordSession = create<RecordSessionStore>()((set, get) => ({
  password: '',
  verified: false,
  checking: false,

  restore: async () => {
    const saved = readString(KEYS.recordPassword(projectId())) ?? '';
    set({ password: saved, verified: false });
    if (!saved) return;
    set({ checking: true });
    try {
      const ok = await checkRecordPassword(projectId(), saved);
      if (get().password !== saved) return;
      if (!ok) writeString(KEYS.recordPassword(projectId()), null);
      set({ verified: ok, password: ok ? saved : '', checking: false });
    } catch (err) {
      if (get().password !== saved) return;
      // 密碼錯太多次被暫停（429）：先不登入（記住的密碼保留，之後重新整理再試）
      if (err instanceof ApiError && err.status === 429) set({ verified: false, checking: false });
      // 連不上：先沿用記住的密碼，儲存時伺服器會再檢查
      else set({ verified: true, checking: false });
    }
  },

  login: async (password) => {
    const pw = password.trim();
    set({ checking: true });
    try {
      const ok = await checkRecordPassword(projectId(), pw);
      if (ok) {
        writeString(KEYS.recordPassword(projectId()), pw);
        set({ password: pw, verified: true });
      }
      return ok;
    } finally {
      set({ checking: false });
    }
  },

  logout: () => {
    writeString(KEYS.recordPassword(projectId()), null);
    set({ password: '', verified: false });
  },
}));

/**
 * 後台各工作用的身分：管理者 → 組別密碼（各組登入）→ 記錄組密碼（舊的登入方式 = 記錄組）。
 * 伺服器依分工設定決定這個身分能做什麼（見 shared/staffJobs.ts）。
 */
export function staffAuth(): Auth {
  const admin = verifiedAdminToken();
  if (admin) return { admin };
  const p = usePrepSession.getState();
  if (p.verified && p.groupId && p.password) return { prep: { groupId: p.groupId, password: p.password } };
  const r = useRecordSession.getState();
  return r.verified && r.password ? { record: r.password } : {};
}

/** 成績登錄用的身分（和 staffAuth 相同） */
export const recordAuth = staffAuth;

const hasStaffAuth = (a: Auth) => Boolean(a.admin || a.prep || a.record);

// ---- 成績 ----

interface ResultsStore {
  units: Record<string, ResultUnit>;
  /** 預賽已公布、決賽還沒公布的決賽組道（年級賽程的「本班晉級決賽」用） */
  finalLanes: Record<string, FinalLane[]>;
  /** 這次讀到的成績只到第幾名（一般人；null = 全部，見 shared/publicResults.ts） */
  /** 老師看得到的名次（null = 全部；伺服器已拿掉其他名次） */
  publicPlaces: number[] | null;
  /** 每讀一次、存一次加 1（編輯畫面用來知道要換成雲端的內容）；照片增刪不加 */
  version: number;
  loaded: boolean;
  /** 上次讀取成功的時間（毫秒；成績公告顯示「幾分鐘前更新」） */
  loadedAt: number | null;
  /** 上次讀到的「專案代碼|伺服器成績版本」（null = 還沒讀過或舊版伺服器） */
  remoteTag: string | null;
  loading: boolean;
  error: string | null;
  /** check = true：先問伺服器成績有沒有變（只讀 1 列），沒變就不下載（5 分鐘保險重讀用） */
  load: (auth?: Auth, opts?: { check?: boolean }) => Promise<void>;
  /**
   * 存一個單位。baseVersion = 這台看到的版本（updatedAt；null = 還沒有這個單位；不給 = 不檢查）。
   * 別人剛存過 → 丟出 ResultConflictError（帶雲端目前的單位），不會蓋掉別人的成績。
   */
  save: (unitId: string, body: { rows: ResultRow[]; qualifyN?: number | null }, auth?: Auth, baseVersion?: number | null) => Promise<ResultUnit>;
  /** 換成雲端的內容（存檔衝突時「重新載入」用；null = 雲端沒有這個單位） */
  acceptRemote: (unitId: string, unit: ResultUnit | null) => void;
  /** 公布／取消公布（管理者） */
  publish: (unitId: string, published: boolean) => Promise<ResultUnit>;
  /** 公布／取消公布決賽道次（管理者；導師的年級賽程才看得到組道） */
  publishLanes: (unitId: string, published: boolean) => Promise<ResultUnit>;
  uploadPhoto: (unitId: string, blob: Blob, auth?: Auth) => Promise<string>;
  deletePhoto: (unitId: string, photoId: string, auth?: Auth) => Promise<void>;
}

const emptyUnit = (id: string): ResultUnit => ({
  id,
  status: 'draft',
  ruleId: null,
  qualifyN: null,
  rows: [],
  photos: [],
  updatedAt: Date.now(),
  updatedBy: 'record',
  publishedAt: null,
});

export const useResults = create<ResultsStore>()((set, get) => ({
  units: {},
  finalLanes: {},
  publicPlaces: null,
  version: 0,
  loaded: false,
  loadedAt: null,
  remoteTag: null,
  loading: false,
  error: null,

  load: async (auth, opts) => {
    if (get().loading) return;
    set({ loading: true, error: null });
    try {
      // 換專案時版本號不能沿用：記成「專案代碼 + 版本」
      const pid = projectId();
      const prev = get().remoteTag;
      const since = opts?.check && prev?.startsWith(`${pid}|`) ? prev.slice(pid.length + 1) : null;
      const res = since ? await fetchResults(pid, auth ?? recordAuth(), since) : await fetchResults(pid, auth ?? recordAuth());
      if ('unchanged' in res) {
        set({ loading: false, loadedAt: Date.now() });
        return;
      }
      const units = Object.fromEntries((res.units ?? []).map((u) => [u.id, u]));
      set({ units, finalLanes: res.finalLanes ?? {}, publicPlaces: normalizePublicPlaces(res.publicPlaces), version: get().version + 1, loaded: true, loading: false, loadedAt: Date.now(), remoteTag: res.version ? `${pid}|${res.version}` : null });
    } catch (err) {
      set({ loading: false, error: err instanceof Error ? err.message : '讀取成績失敗' });
    }
  },

  save: async (unitId, body, auth, baseVersion) => {
    const unit = await putResultUnit(projectId(), unitId, body, auth ?? recordAuth(), baseVersion);
    set((s) => ({ units: { ...s.units, [unitId]: unit }, version: s.version + 1 }));
    return unit;
  },

  acceptRemote: (unitId, unit) => {
    set((s) => {
      const units = { ...s.units };
      if (unit) units[unitId] = unit;
      else delete units[unitId];
      return { units, version: s.version + 1 };
    });
  },

  publish: async (unitId, published) => {
    const auth = staffAuth();
    if (!hasStaffAuth(auth)) throw new Error('需要管理者或負責成績公布的組別密碼');
    const unit = await publishResultUnit(projectId(), unitId, published, auth);
    // 只換狀態：不打斷正在輸入的內容
    set((s) => ({ units: { ...s.units, [unitId]: unit } }));
    return unit;
  },

  publishLanes: async (unitId, published) => {
    const auth = staffAuth();
    if (!hasStaffAuth(auth)) throw new Error('需要管理者或負責成績公布的組別密碼');
    const unit = await publishFinalLanesApi(projectId(), unitId, published, auth);
    // 只換狀態（成績、版本不變）：不打斷正在輸入的內容
    // finalLanes（年級賽程）由即時推送重新讀取時更新
    set((s) => ({ units: { ...s.units, [unitId]: unit } }));
    return unit;
  },

  uploadPhoto: async (unitId, blob, auth) => {
    const { id, unitUpdatedAt } = await uploadResultPhoto(projectId(), unitId, blob, auth ?? recordAuth());
    set((s) => {
      // 還沒有這個單位：伺服器剛建立空的單位，記下它的版本（之後存成績要帶）
      const unit = s.units[unitId] ?? { ...emptyUnit(unitId), updatedAt: unitUpdatedAt ?? Date.now() };
      return { units: { ...s.units, [unitId]: { ...unit, photos: [...unit.photos, { id, size: blob.size, createdAt: Date.now() }] } } };
    });
    return id;
  },

  deletePhoto: async (unitId, photoId, auth) => {
    await deleteResultPhoto(projectId(), photoId, auth ?? recordAuth());
    set((s) => {
      const unit = s.units[unitId];
      if (!unit) return s;
      return { units: { ...s.units, [unitId]: { ...unit, photos: unit.photos.filter((p) => p.id !== photoId) } } };
    });
  },
}));
