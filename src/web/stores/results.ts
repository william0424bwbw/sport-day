// 成績登錄（見 docs/results.md）：紀錄組照紙本輸入成績、上傳蓋章成績單照片；管理者公布。
// 身分：管理者密碼（已驗證）優先，其次是紀錄組密碼（成績登錄頁輸入一次後記在這台裝置）。
import { create } from 'zustand';
import type { ResultRow, ResultUnit } from '@shared/resultTypes';
import {
  checkRecordPassword,
  deleteResultPhoto,
  fetchResults,
  publishResultUnit,
  putResultUnit,
  uploadResultPhoto,
  type Auth,
} from '../services/api';
import { KEYS, readString, writeString } from '../services/storage';
import { useSession } from './session';

const projectId = () => useSession.getState().projectId;

/** 已驗證的管理者密碼（沒有 = 空字串） */
export const verifiedAdminToken = () => {
  const s = useSession.getState();
  return s.sync.adminVerified ? s.adminToken : '';
};

// ---- 紀錄組登入 ----

interface RecordSessionStore {
  /** 這台裝置記住的紀錄組密碼 */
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
    } catch {
      // 連不上：先沿用記住的密碼，儲存時伺服器會再檢查
      if (get().password === saved) set({ verified: true, checking: false });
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

/** 成績登錄用的身分：管理者優先，其次紀錄組 */
export function recordAuth(): Auth {
  const admin = verifiedAdminToken();
  if (admin) return { admin };
  const r = useRecordSession.getState();
  return r.verified && r.password ? { record: r.password } : {};
}

// ---- 成績 ----

interface ResultsStore {
  units: Record<string, ResultUnit>;
  /** 每讀一次、存一次加 1（編輯畫面用來知道要換成雲端的內容）；照片增刪不加 */
  version: number;
  loaded: boolean;
  /** 上次讀取成功的時間（毫秒；成績公告顯示「幾分鐘前更新」） */
  loadedAt: number | null;
  loading: boolean;
  error: string | null;
  load: (auth?: Auth) => Promise<void>;
  save: (unitId: string, body: { rows: ResultRow[]; qualifyN?: number | null }, auth?: Auth) => Promise<ResultUnit>;
  /** 公布／取消公布（管理者） */
  publish: (unitId: string, published: boolean) => Promise<ResultUnit>;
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
  version: 0,
  loaded: false,
  loadedAt: null,
  loading: false,
  error: null,

  load: async (auth) => {
    if (get().loading) return;
    set({ loading: true, error: null });
    try {
      const res = await fetchResults(projectId(), auth ?? recordAuth());
      const units = Object.fromEntries((res.units ?? []).map((u) => [u.id, u]));
      set({ units, version: get().version + 1, loaded: true, loading: false, loadedAt: Date.now() });
    } catch (err) {
      set({ loading: false, error: err instanceof Error ? err.message : '讀取成績失敗' });
    }
  },

  save: async (unitId, body, auth) => {
    const unit = await putResultUnit(projectId(), unitId, body, auth ?? recordAuth());
    set((s) => ({ units: { ...s.units, [unitId]: unit }, version: s.version + 1 }));
    return unit;
  },

  publish: async (unitId, published) => {
    const token = verifiedAdminToken();
    if (!token) throw new Error('需要管理者密碼');
    const unit = await publishResultUnit(projectId(), unitId, published, token);
    // 只換狀態：不打斷正在輸入的內容
    set((s) => ({ units: { ...s.units, [unitId]: unit } }));
    return unit;
  },

  uploadPhoto: async (unitId, blob, auth) => {
    const id = await uploadResultPhoto(projectId(), unitId, blob, auth ?? recordAuth());
    set((s) => {
      const unit = s.units[unitId] ?? emptyUnit(unitId);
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
