// 本機儲存（localStorage）：設定與離線快取。所有讀寫都包 try/catch（無痕模式、空間不足時不會讓程式中斷）

import type { ProjectData } from '@shared/types';

/** 新版所有 localStorage key 的前綴 */
export const STORAGE_PREFIX = 'sport-day:v1:';
/** 舊版雲端設定（adminToken、projectId），首次載入時搬到新版 */
export const LEGACY_CLOUD_CFG_KEY = 'school_sports_day_cloud_cfg_v1';

export const KEYS = {
  adminToken: `${STORAGE_PREFIX}adminToken`,
  projectId: `${STORAGE_PREFIX}projectId`,
  role: `${STORAGE_PREFIX}role`,
  simMin: `${STORAGE_PREFIX}simMin`,
  /** 電腦版篩選區是否展開（'1' = 展開） */
  filterOpen: `${STORAGE_PREFIX}filterOpen`,
  /** 年級賽程：上次選的受眾、範圍 */
  gradeAudience: `${STORAGE_PREFIX}gradeAudience`,
  gradeRange: `${STORAGE_PREFIX}gradeRange`,
  gradeClass: `${STORAGE_PREFIX}gradeClass`,
  /** 年級選「裁判」時選的裁判姓名 */
  gradeReferee: `${STORAGE_PREFIX}gradeReferee`,
  /** 年級畫面的模式：schedule 賽程、results 成績、champion 總錦標 */
  gradeMode: `${STORAGE_PREFIX}gradeMode`,
  /** 電腦版目前的畫面：'grid' 時間表、'grade' 年級賽程 */
  desktopView: `${STORAGE_PREFIX}desktopView`,
  /** 這台裝置的名稱（異動紀錄用，例如「體育組長的手機」；所有專案共用） */
  deviceName: `${STORAGE_PREFIX}deviceName`,
  /** 已處理過舊版設定搬移 */
  legacyMigrated: `${STORAGE_PREFIX}legacyMigrated`,
  /** 後台「表格列印・匯出」：沒勾選要印的項目（JSON 字串陣列；依表格種類，例 recordSheet、checkIn） */
  printExcluded: (kind: string) => `${STORAGE_PREFIX}printExcluded:${kind}`,
  cache: (projectId: string) => `${STORAGE_PREFIX}cache:${projectId}`,
  /** 記錄組密碼（成績登錄頁，依專案） */
  recordPassword: (projectId: string) => `${STORAGE_PREFIX}recordPassword:${projectId}`,
  /** 賽前準備的組別登入（JSON { groupId, password }，依專案） */
  prepLogin: (projectId: string) => `${STORAGE_PREFIX}prepLogin:${projectId}`,
  /** 賽前準備頁上次選的組別篩選（'all'、'admin' 或組別 id，依專案） */
  prepFilter: (projectId: string) => `${STORAGE_PREFIX}prepFilter:${projectId}`,
  /** 司令台道次介紹：這筆賽程介紹完的組（JSON 字串陣列；依專案、賽程） */
  introDone: (projectId: string, eventId: string) => `${STORAGE_PREFIX}introDone:${projectId}:${eventId}`,
  /** 待辦小圓點拖到哪裡（往上移幾 px；這台裝置） */
  todoBubbleLift: `${STORAGE_PREFIX}todoBubbleLift`,
  /** 待辦小圓點：這台裝置問過要不要開通知了（依專案） */
  todoNotifyAsked: (projectId: string) => `${STORAGE_PREFIX}todoNotifyAsked:${projectId}`,
} as const;

function storage(): Storage | null {
  try {
    return typeof localStorage === 'undefined' ? null : localStorage;
  } catch {
    return null;
  }
}

export function readString(key: string): string | null {
  try {
    return storage()?.getItem(key) ?? null;
  } catch {
    return null;
  }
}

/** 寫入字串；value 為 null 時刪除。回傳是否成功（空間不足時為 false） */
export function writeString(key: string, value: string | null): boolean {
  const s = storage();
  if (!s) return false;
  try {
    if (value === null) s.removeItem(key);
    else s.setItem(key, value);
    return true;
  } catch {
    return false;
  }
}

export function readJSON<T>(key: string): T | null {
  const raw = readString(key);
  if (raw === null) return null;
  try {
    return JSON.parse(raw) as T;
  } catch {
    return null;
  }
}

export function writeJSON(key: string, value: unknown): boolean {
  try {
    return writeString(key, JSON.stringify(value));
  } catch {
    return false;
  }
}

/** 離線快取：最後一次看到的賽程，加上版本號與「有尚未上傳的修改」標記 */
export interface CachedProject extends ProjectData {
  /** 這份資料所根據的雲端版本（null = 從未與雲端同步） */
  updatedAt: number | null;
  /** 有尚未上傳到雲端的修改（離線時編輯） */
  pending: boolean;
}

export function loadCache(projectId: string): CachedProject | null {
  const c = readJSON<Partial<CachedProject>>(KEYS.cache(projectId));
  if (!c || !Array.isArray(c.events)) return null;
  return {
    venues: Array.isArray(c.venues) ? c.venues : [],
    dates: Array.isArray(c.dates) ? c.dates : [],
    events: c.events,
    // 聯絡窗口等專案設定也要快取，否則離線或版本相同時會顯示不出來
    settings: c.settings && typeof c.settings === 'object' && !Array.isArray(c.settings) ? c.settings : {},
    updatedAt: typeof c.updatedAt === 'number' ? c.updatedAt : null,
    pending: c.pending === true,
  };
}

export function saveCache(projectId: string, cache: CachedProject): boolean {
  return writeJSON(KEYS.cache(projectId), cache);
}
