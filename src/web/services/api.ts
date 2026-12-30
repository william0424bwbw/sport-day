// API client：與網頁同網域的 /api/...（Worker 提供）

import { AWARD_TOKEN_HEADER, type AwardListData } from '@shared/awardList';
import type { BackupMeta, BackupReason } from '@shared/fullBackup';
import type { ResultRow, ResultUnit } from '@shared/resultTypes';
import type { FinalLane } from '@shared/finalAdvance';
import type { RosterEntry } from '@shared/roster';
import type { PrepActor, PrepOp, PrepTodo } from '@shared/prepTodos';
import type { AwardOp, AwardProgress } from '@shared/awardProgress';
import type { IntegrityIssue, ProjectData, ProjectResponse } from '@shared/types';
import type { AssistantProposal } from '@shared/assistant';
import type { UsageReport } from '@shared/usage';
import type { BaseMapMeta, EventImageKind, EventImageMeta, VenueImageKind, VenueImageMeta } from '@shared/venueInfo';
import { CHANGE_LOG_PAGE, cleanLabel, DEVICE_NAME_HEADER, MAX_DEVICE_NAME, MAX_RESTORE_LABEL, RESTORE_FROM_HEADER, type ChangeLogPage } from '@shared/changeLog';
import { KEYS, readString, writeString } from './storage';

/** API 回應錯誤（status 0 = 網路錯誤、連不上） */
export class ApiError extends Error {
  readonly status: number;
  constructor(status: number, message: string) {
    super(message);
    this.name = 'ApiError';
    this.status = status;
  }
}

/** 專案代碼只允許英數、底線、連字號（與 Worker 一致） */
export const PROJECT_ID_RE = /^[A-Za-z0-9_-]{1,64}$/;

export const projectPath = (id: string) => `/api/projects/${encodeURIComponent(id)}`;

/** WebSocket 網址：依目前頁面的 http/https 決定 ws/wss */
export function wsUrl(id: string): string {
  const loc = typeof location === 'undefined' ? null : location;
  if (!loc) return `ws://localhost${projectPath(id)}/ws`;
  const proto = loc.protocol === 'https:' ? 'wss:' : 'ws:';
  return `${proto}//${loc.host}${projectPath(id)}/ws`;
}

/** 逾時：讀取 15 秒；上傳（有內容的請求，例如存檔、照片）30 秒 */
export const READ_TIMEOUT_MS = 15_000;
export const UPLOAD_TIMEOUT_MS = 30_000;

const NETWORK_ERROR = '無法連線雲端，請檢查網路';
const TIMEOUT_ERROR = '雲端回應逾時，請檢查網路後再試';

/** 逾時用的 signal；舊瀏覽器沒有 AbortSignal.timeout 就不設逾時 */
function timeoutSignal(ms: number): AbortSignal | undefined {
  try {
    return typeof AbortSignal !== 'undefined' && typeof AbortSignal.timeout === 'function' ? AbortSignal.timeout(ms) : undefined;
  } catch {
    return undefined;
  }
}

const isTimeout = (err: unknown) => err instanceof Error && (err.name === 'TimeoutError' || err.name === 'AbortError');

/** 讀回應內容時逾時或斷線：當作網路錯誤 */
export function bodyError(err: unknown, status: number, fallback: string): ApiError {
  return isTimeout(err) ? new ApiError(0, TIMEOUT_ERROR) : new ApiError(status, fallback);
}

/**
 * fetch 加上逾時與網路錯誤處理：連不上或逾時 → ApiError(0)（和斷線一樣處理）。
 * 有 body 的請求用上傳逾時；呼叫端自己帶 signal 時不另外設逾時。
 */
export async function apiFetch(url: string, init?: RequestInit): Promise<Response> {
  const signal = init?.signal ?? timeoutSignal(init?.body != null ? UPLOAD_TIMEOUT_MS : READ_TIMEOUT_MS);
  try {
    return await fetch(url, { cache: 'no-store', ...init, ...(signal ? { signal } : {}) });
  } catch (err) {
    throw new ApiError(0, isTimeout(err) ? TIMEOUT_ERROR : NETWORK_ERROR);
  }
}

/** 密碼錯太多次（429）的提示 */
export const tooManyAttemptsMessage = (retryAfterSec: number) => `密碼錯太多次，請 ${Math.max(1, Math.ceil(retryAfterSec / 60))} 分鐘後再試`;

/** 錯誤回應 → ApiError（429 顯示要等幾分鐘） */
export async function responseError(res: Response, fallback = `雲端暫時出了問題，請稍後再試（代碼 ${res.status}）`): Promise<ApiError> {
  let message = fallback;
  try {
    const body = (await res.json()) as { message?: string; error?: string; retryAfter?: number };
    if (res.status === 429 && typeof body?.retryAfter === 'number') message = tooManyAttemptsMessage(body.retryAfter);
    else if (body?.message) message = body.message;
  } catch (err) {
    if (isTimeout(err)) return new ApiError(0, TIMEOUT_ERROR);
    if (res.status === 429) message = tooManyAttemptsMessage(Number(res.headers.get('Retry-After')) || 900);
  }
  return new ApiError(res.status, message);
}

async function request<T>(url: string, init?: RequestInit): Promise<T> {
  const res = await apiFetch(url, init);
  if (!res.ok) throw await responseError(res);
  try {
    return (await res.json()) as T;
  } catch (err) {
    throw bodyError(err, res.status, '雲端回應格式錯誤');
  }
}

/** 下載整份賽程；雲端還沒有這個專案時回傳 null */
export async function fetchProject(id: string): Promise<ProjectResponse | null> {
  const data = await request<ProjectResponse | null>(projectPath(id));
  return data && Array.isArray(data.events) ? data : null;
}

/** 只查版本號（很輕量） */
export async function fetchVersion(id: string): Promise<number | null> {
  const data = await request<{ updatedAt: number | null }>(`${projectPath(id)}/version`);
  return typeof data?.updatedAt === 'number' ? data.updatedAt : null;
}

/** 存檔時帶上「這台裝置看到的雲端版本」；伺服器版本不同時回 409，不會蓋掉別人的修改 */
export const BASE_VERSION_HEADER = 'X-Base-Version';

// ---- 異動紀錄：裝置名稱、還原說明 ----

/** 這台裝置的名稱（設定 → 異動紀錄；沒取 = null，紀錄上顯示「未命名裝置」） */
export const readDeviceName = (): string | null => cleanLabel(readString(KEYS.deviceName), MAX_DEVICE_NAME);
/** 設定裝置名稱（空白 = 清掉）；回傳整理後的名稱 */
export function saveDeviceName(name: string): string | null {
  const cleaned = cleanLabel(name, MAX_DEVICE_NAME);
  writeString(KEYS.deviceName, cleaned);
  return cleaned;
}
/** 有取名時帶上裝置名稱標頭（標頭只能放 ASCII，所以編碼） */
function deviceHeader(): Record<string, string> {
  const name = readDeviceName();
  return name ? { [DEVICE_NAME_HEADER]: encodeURIComponent(name) } : {};
}

/** 下一次存檔是「還原版本」：異動紀錄會寫「還原到版本〔label〕」；存檔成功後清掉 */
let restoreNote: string | null = null;
export function markRestore(label: string): void {
  restoreNote = cleanLabel(label, MAX_RESTORE_LABEL);
}

/**
 * 上傳整份賽程（需要管理者密碼），回傳新的版本號。
 * baseVersion = 這台裝置最後一次與雲端一致的版本（null = 雲端還沒有這個專案）。
 * 雲端已被其他裝置更新時丟出 ApiError(409)，伺服器會把這份資料另存到版本紀錄。
 */
export async function putProject(id: string, data: ProjectData, token: string, baseVersion: number | null): Promise<number> {
  const body: ProjectData = { venues: data.venues, dates: data.dates, events: data.events, settings: data.settings ?? {} };
  const note = restoreNote;
  try {
    const res = await request<{ updatedAt: number }>(projectPath(id), {
      method: 'PUT',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${token}`,
        [BASE_VERSION_HEADER]: baseVersion === null ? 'none' : String(baseVersion),
        ...deviceHeader(),
        ...(note ? { [RESTORE_FROM_HEADER]: encodeURIComponent(note) } : {}),
      },
      body: JSON.stringify(body),
    });
    if (restoreNote === note) restoreNote = null;
    return res.updatedAt;
  } catch (err) {
    // 雲端有回應（例如 409 被擋下）：這次還原沒有存進去，之後的存檔不算還原；連不上（status 0）時留著等補傳
    if (!(err instanceof ApiError && err.status === 0) && restoreNote === note) restoreNote = null;
    throw err;
  }
}

/** 檢查管理者密碼是否正確 */
export async function checkAdmin(token: string): Promise<boolean> {
  if (!token) return false;
  const res = await request<{ admin?: boolean }>('/api/auth', {
    headers: { Authorization: `Bearer ${token}` },
  });
  return Boolean(res?.admin);
}

// ---- 版本紀錄（只有管理者可以讀取） ----

export type SnapshotReason = 'write' | 'initial' | 'conflict';

export interface SnapshotMeta {
  id: number;
  createdAt: number;
  reason: SnapshotReason;
  baseVersion: number | null;
  venues: number;
  dates: number;
  events: number;
  /** 版本名稱（命名版本，永久保留）；null = 自動存檔 */
  name?: string | null;
  namedAt?: number | null;
}

/** 管理者密碼（加上裝置名稱，異動紀錄用） */
const authHeader = (token: string): Record<string, string> => ({ Authorization: `Bearer ${token}`, ...deviceHeader() });

/** 記錄組密碼的標頭（值用 encodeURIComponent 編碼，標頭只能放 ASCII） */
export const RECORD_PASSWORD_HEADER = 'X-Record-Password';

/** 身分：管理者密碼、記錄組密碼（可以都不帶 = 一般人） */
export interface Auth {
  admin?: string;
  record?: string;
  /** 賽前準備的組別密碼 */
  prep?: { groupId: string; password: string };
}

/** 賽前準備的組別密碼標頭 */
export const PREP_GROUP_HEADER = 'X-Prep-Group';
export const PREP_PASSWORD_HEADER = 'X-Prep-Password';

/** 字串 = 管理者密碼（舊的呼叫方式）；Auth = 管理者或各組 */
export const asAuth = (auth: string | Auth | undefined): Auth => (typeof auth === 'string' ? { admin: auth } : (auth ?? {}));

/** 依身分產生標頭；有管理者密碼就不帶記錄組密碼 */
export function authHeaders(auth?: Auth): Record<string, string> {
  if (auth?.admin) return authHeader(auth.admin);
  if (auth?.record) return { [RECORD_PASSWORD_HEADER]: encodeURIComponent(auth.record), ...deviceHeader() };
  if (auth?.prep) return { [PREP_GROUP_HEADER]: auth.prep.groupId, [PREP_PASSWORD_HEADER]: encodeURIComponent(auth.prep.password), ...deviceHeader() };
  return {};
}

/** 版本紀錄列表（新的在前） */
export async function fetchSnapshots(id: string, token: string): Promise<SnapshotMeta[]> {
  const res = await request<{ snapshots: SnapshotMeta[] }>(`${projectPath(id)}/snapshots`, { headers: authHeader(token) });
  return Array.isArray(res?.snapshots) ? res.snapshots : [];
}

/** 異動紀錄（管理者；新的在前）；before = 載入更多時上一頁的 next */
export async function fetchChanges(id: string, token: string, before?: number | null): Promise<ChangeLogPage> {
  const q = before ? `?before=${before}&limit=${CHANGE_LOG_PAGE}` : `?limit=${CHANGE_LOG_PAGE}`;
  const res = await request<ChangeLogPage>(`${projectPath(id)}/changes${q}`, { headers: authHeader(token) });
  if (!Array.isArray(res?.changes)) throw new ApiError(200, '雲端回應格式錯誤');
  return { changes: res.changes, next: typeof res.next === 'number' ? res.next : null };
}

/** 資料庫檢查出的問題（賽程指到已刪除的比賽日、場地；管理者）；正常是空陣列 */
export async function fetchIntegrityIssues(id: string, token: string): Promise<IntegrityIssue[]> {
  const res = await request<{ issues: IntegrityIssue[] }>(`${projectPath(id)}/integrity`, { headers: authHeader(token) });
  if (!Array.isArray(res?.issues)) throw new ApiError(200, '雲端回應格式錯誤');
  return res.issues;
}

/** 替版本取名（name = null 取消命名） */
export async function nameSnapshot(id: string, snapshotId: number, name: string | null, token: string): Promise<void> {
  await request(`${projectPath(id)}/snapshots/${snapshotId}`, {
    method: 'PUT',
    headers: { 'Content-Type': 'application/json', ...authHeader(token) },
    body: JSON.stringify({ name }),
  });
}

/** 單一版本的完整資料 */
export async function fetchSnapshot(id: string, snapshotId: number, token: string): Promise<SnapshotMeta & { data: ProjectData }> {
  return request(`${projectPath(id)}/snapshots/${snapshotId}`, { headers: authHeader(token) });
}

// ---- 選手名單（見 shared/roster.ts、worker/roster.ts） ----

export interface RosterImportMeta {
  id: number;
  createdAt: number;
  classes: string[];
  entryCount: number;
}

/** 名單、抽籤帶 since 讀取：沒變只回這個 */
export interface DataUnchanged {
  unchanged: true;
  version: string;
}

const sinceQuery = (since?: string) => (since ? `?since=${encodeURIComponent(since)}` : '');

export interface RosterResponse {
  entries: RosterEntry[];
  importedAt: number | null;
  /** 管理者才有 */
  lastImport?: RosterImportMeta | null;
  /** 版本標記：下次讀取帶 since，沒變就不下載 */
  version?: string;
}

/** 讀名單；帶管理者或記錄組密碼看全名，其他人依「姓名顯示方式」由伺服器先遮好（字串 = 管理者密碼） */
export async function fetchRoster(id: string, auth?: string | Auth): Promise<RosterResponse>;
export async function fetchRoster(id: string, auth: string | Auth | undefined, since: string | undefined): Promise<RosterResponse | DataUnchanged>;
/** since = 上次拿到的 version：沒變只回 { unchanged: true } */
export async function fetchRoster(id: string, auth?: string | Auth, since?: string): Promise<RosterResponse | DataUnchanged> {
  const a = typeof auth === 'string' ? { admin: auth } : auth;
  return request(`${projectPath(id)}/roster${sinceQuery(since)}`, { headers: authHeaders(a) });
}

/** 依班級整份取代 */
export async function putRoster(
  id: string,
  auth: string | Auth,
  body: { classes: string[]; entries: RosterEntry[] },
): Promise<{ importId: number; replaced: number; inserted: number }> {
  return request(`${projectPath(id)}/roster`, {
    method: 'PUT',
    headers: { 'Content-Type': 'application/json', ...authHeaders(asAuth(auth)) },
    body: JSON.stringify(body),
  });
}

/** 復原最近一次匯入 */
export async function undoRosterImport(id: string, auth: string | Auth): Promise<{ restored: number; classes: string[] }> {
  return request(`${projectPath(id)}/roster/undo`, { method: 'POST', headers: authHeaders(asAuth(auth)) });
}

// ---- 抽籤分組（見 shared/draw.ts、worker/draws.ts） ----

export interface DrawSaveMeta {
  id: number;
  grade: number;
  createdAt: number;
}

export interface DrawsResponse {
  codes: Record<string, string>;
  updatedAt: number | null;
  /** 管理者才有 */
  lastSave?: DrawSaveMeta | null;
  /** 已公布給導師的年級 → 公布時間（導師只拿得到這些年級的組道） */
  published?: Record<number, number>;
  /** 版本標記：下次讀取帶 since，沒變就不下載 */
  version?: string;
}

/** 公布／取消公布一個年級的預賽組道 */
export async function publishDraws(id: string, auth: string | Auth, body: { grade: number; published: boolean }): Promise<{ ok: true }> {
  return request(`${projectPath(id)}/draws/publish`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', ...authHeaders(asAuth(auth)) },
    body: JSON.stringify(body),
  });
}

export async function fetchDraws(id: string, auth?: string | Auth): Promise<DrawsResponse>;
export async function fetchDraws(id: string, auth: string | Auth | undefined, since: string | undefined): Promise<DrawsResponse | DataUnchanged>;
/** since = 上次拿到的 version：沒變只回 { unchanged: true } */
export async function fetchDraws(id: string, auth?: string | Auth, since?: string): Promise<DrawsResponse | DataUnchanged> {
  return request(`${projectPath(id)}/draws${sinceQuery(since)}`, auth ? { headers: authHeaders(asAuth(auth)) } : undefined);
}

/** 一個年級整份取代 */
export async function putDraws(
  id: string,
  auth: string | Auth,
  body: { grade: number; codes: Record<string, string> },
): Promise<{ saved: number; replaced: number }> {
  return request(`${projectPath(id)}/draws`, {
    method: 'PUT',
    headers: { 'Content-Type': 'application/json', ...authHeaders(asAuth(auth)) },
    body: JSON.stringify(body),
  });
}

export async function undoDrawSave(id: string, auth: string | Auth): Promise<{ grade: number; restored: number }> {
  return request(`${projectPath(id)}/draws/undo`, { method: 'POST', headers: authHeaders(asAuth(auth)) });
}

/** 透過伺服器讀 Google 試算表的 CSV（管理者） */
export async function fetchSheetCsv(url: string, auth: string | Auth, projectId?: string): Promise<string> {
  // 各組（負責選手名單）要帶專案代碼，伺服器才知道是哪一場運動會的分工
  const q = projectId ? `&project=${encodeURIComponent(projectId)}` : '';
  const res = await apiFetch(`/api/sheet?url=${encodeURIComponent(url)}${q}`, { headers: authHeaders(asAuth(auth)) });
  if (!res.ok) throw await responseError(res, `讀取失敗，請稍後再試（代碼 ${res.status}）`);
  try {
    return await res.text();
  } catch (err) {
    throw bodyError(err, res.status, '讀取失敗');
  }
}

// ---- 成績登錄（見 docs/results.md、worker/results.ts） ----

export interface ResultsResponse {
  units: ResultUnit[];
  /** 預賽已公布的決賽組道（只有 key、組、道；舊版伺服器沒有） */
  finalLanes?: Record<string, FinalLane[]>;
  /** 一般人只看得到前幾名（伺服器已拿掉後面的成績；null、沒有 = 全部；記錄組、管理者一律 null） */
  publicPlaces?: number[] | number | null;
  /** 成績版本標記（下次帶 since 問有沒有變；舊版伺服器沒有） */
  version?: string;
}

/** 帶 since 時：成績沒變只回這個 */
export interface ResultsUnchanged {
  unchanged: true;
  version: string;
}

const unitPath = (id: string, unitId: string) => `${projectPath(id)}/results/${encodeURIComponent(unitId)}`;

/** 全部成績；一般人只拿到已公布的，記錄組、管理者拿到全部 */
export async function fetchResults(id: string, auth?: Auth): Promise<ResultsResponse>;
export async function fetchResults(id: string, auth: Auth | undefined, since: string): Promise<ResultsResponse | ResultsUnchanged>;
/** since = 上次拿到的 version：沒變只回 { unchanged: true }（伺服器只讀 1 列） */
export async function fetchResults(id: string, auth?: Auth, since?: string): Promise<ResultsResponse | ResultsUnchanged> {
  const q = since ? `?since=${encodeURIComponent(since)}` : '';
  return request(`${projectPath(id)}/results${q}`, { headers: authHeaders(auth) });
}

/** 存成績時別人剛存過（409）：unit = 雲端目前的單位（null = 雲端沒有這個單位） */
export class ResultConflictError extends ApiError {
  readonly unit: ResultUnit | null;
  constructor(unit: ResultUnit | null) {
    super(409, '其他人剛存過這個項目，這次沒有存進去');
    this.name = 'ResultConflictError';
    this.unit = unit;
  }
}

/**
 * 寫入一個單位的成績（整份取代 rows）；qualifyN、ruleId 沒帶 = 保留原值。
 * baseVersion = 這台看到的單位版本（updatedAt；null = 還沒有這個單位；undefined = 不檢查）。
 * 雲端版本不同 → ResultConflictError（沒有寫入）；已公布且不是管理者 → ApiError(403)
 */
export async function putResultUnit(
  id: string,
  unitId: string,
  body: { rows: ResultRow[]; qualifyN?: number | null; ruleId?: string | null },
  auth: Auth,
  baseVersion?: number | null,
): Promise<ResultUnit> {
  const headers: Record<string, string> = { 'Content-Type': 'application/json', ...authHeaders(auth) };
  if (baseVersion !== undefined) headers[BASE_VERSION_HEADER] = baseVersion === null ? 'none' : String(baseVersion);
  const init: RequestInit = { method: 'PUT', headers, body: JSON.stringify(body) };
  let res: Response;
  try {
    res = await fetch(unitPath(id, unitId), { cache: 'no-store', ...init });
  } catch {
    throw new ApiError(0, '無法連線雲端，請檢查網路');
  }
  if (res.status === 409) {
    let unit: ResultUnit | null = null;
    try {
      unit = ((await res.json()) as { unit?: ResultUnit | null }).unit ?? null;
    } catch {
      // 回應不是 JSON：當作雲端沒有內容
    }
    throw new ResultConflictError(unit);
  }
  if (!res.ok) {
    let message = `雲端暫時出了問題，請稍後再試（代碼 ${res.status}）`;
    try {
      const b = (await res.json()) as { message?: string };
      if (b?.message) message = b.message;
    } catch {
      // 回應不是 JSON
    }
    throw new ApiError(res.status, message);
  }
  try {
    return ((await res.json()) as { unit: ResultUnit }).unit;
  } catch {
    throw new ApiError(res.status, '雲端回應格式錯誤');
  }
}

/** 公布／取消公布（管理者） */
export async function publishResultUnit(id: string, unitId: string, published: boolean, auth: string | Auth): Promise<ResultUnit> {
  const res = await request<{ unit: ResultUnit }>(`${unitPath(id, unitId)}/publish`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', ...authHeaders(asAuth(auth)) },
    body: JSON.stringify({ published }),
  });
  return res.unit;
}

/** 上傳照片（JPEG、PNG、WebP，≤ 1.5 MB；請先縮小），回傳照片 id 與單位的版本（舊版伺服器沒有版本 = null） */
export async function uploadResultPhoto(id: string, unitId: string, blob: Blob, auth: Auth): Promise<{ id: string; unitUpdatedAt: number | null }> {
  const res = await request<{ id: string; unitUpdatedAt?: number }>(`${unitPath(id, unitId)}/photos`, {
    method: 'POST',
    headers: { 'Content-Type': blob.type || 'image/jpeg', ...authHeaders(auth) },
    body: blob,
  });
  return { id: res.id, unitUpdatedAt: typeof res.unitUpdatedAt === 'number' ? res.unitUpdatedAt : null };
}

export async function deleteResultPhoto(id: string, photoId: string, auth: Auth): Promise<void> {
  await request(`${projectPath(id)}/photos/${encodeURIComponent(photoId)}`, { method: 'DELETE', headers: authHeaders(auth) });
}

/** 已公布單位的照片網址（可以直接放進 <img>）；未公布的要用 fetchPhotoBlob 帶密碼讀 */
export const photoUrl = (id: string, photoId: string) => `${projectPath(id)}/photos/${encodeURIComponent(photoId)}`;

/** 讀照片內容（未公布的照片要帶記錄組或管理者密碼） */
export async function fetchPhotoBlob(id: string, photoId: string, auth?: Auth): Promise<Blob> {
  const res = await apiFetch(photoUrl(id, photoId), { headers: authHeaders(auth) });
  if (res.status === 429) throw await responseError(res);
  if (!res.ok) throw new ApiError(res.status, res.status === 404 ? '找不到這張照片' : `讀取照片失敗，請稍後再試（代碼 ${res.status}）`);
  try {
    return await res.blob();
  } catch (err) {
    throw bodyError(err, res.status, '讀取照片失敗');
  }
}

// ---- 清除全部成績（管理者；見 worker/resultClear.ts） ----

export interface ResultClearRecord {
  id: number;
  /** clear = 清除全部成績；undo = 復原時先收起來的成績 */
  kind: 'clear' | 'undo';
  createdAt: number;
  unitCount: number;
  photoCount: number;
  restoredAt: number | null;
}

export interface ResultClearStatus {
  units: number;
  published: number;
  withMarks: number;
  photos: number;
  lastClear: ResultClearRecord | null;
}

/** 清除時要輸入的確認文字（和 worker 相同） */
export const CLEAR_RESULTS_CONFIRM = '清除全部成績';

export function fetchResultClearStatus(id: string, token: string): Promise<ResultClearStatus> {
  return request(`${projectPath(id)}/results/clear`, { headers: authHeader(token) });
}

/** 封存後清除全部成績與成績單照片 */
export function clearAllResults(id: string, confirm: string, token: string): Promise<{ clearId: number | null; units: number; photos: number }> {
  return request(`${projectPath(id)}/results/clear`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', ...authHeader(token) },
    body: JSON.stringify({ confirm }),
  });
}

/** 復原上一次清除 */
export function undoClearResults(
  id: string,
  token: string,
): Promise<{ restoredId: number; units: number; photos: number; setAside: { id: number; units: number; photos: number } | null }> {
  return request(`${projectPath(id)}/results/clear/undo`, { method: 'POST', headers: authHeader(token) });
}

/** 記錄組密碼是否已設定（管理者） */
export async function getRecordPasswordMeta(id: string, token: string): Promise<{ set: boolean; updatedAt: number | null }> {
  return request(`${projectPath(id)}/record-password`, { headers: authHeader(token) });
}

/** 設定記錄組密碼（6～64 字）；null = 停用（管理者） */
export async function setRecordPassword(id: string, password: string | null, token: string): Promise<{ set: boolean; updatedAt: number | null }> {
  return request(`${projectPath(id)}/record-password`, {
    method: 'PUT',
    headers: { 'Content-Type': 'application/json', ...authHeader(token) },
    body: JSON.stringify({ password }),
  });
}

// ---- 獎狀名單連結（給印獎狀的老師；產生、換新、停用限管理者） ----

export interface AwardLinkMeta {
  enabled: boolean;
  updatedAt: number | null;
}

/** 獎狀名單連結的狀態（管理者；不含連結代碼） */
export function getAwardLinkMeta(id: string, token: string): Promise<AwardLinkMeta> {
  return request(`${projectPath(id)}/award-link`, { headers: authHeader(token) });
}

/** 產生或換一個獎狀名單連結（舊連結馬上失效）；連結代碼只有這次拿得到 */
export function createAwardLink(id: string, token: string): Promise<AwardLinkMeta & { token: string }> {
  return request(`${projectPath(id)}/award-link`, { method: 'POST', headers: authHeader(token) });
}

/** 停用獎狀名單連結 */
export function disableAwardLink(id: string, token: string): Promise<AwardLinkMeta> {
  return request(`${projectPath(id)}/award-link`, { method: 'DELETE', headers: authHeader(token) });
}

/** 讀獎狀名單（印獎狀的老師打開連結時；連結代碼放標頭） */
export function fetchAwardList(id: string, awardToken: string): Promise<AwardListData> {
  return request(`${projectPath(id)}/award-list`, { headers: { [AWARD_TOKEN_HEADER]: awardToken } });
}

/** 檢查記錄組密碼；對 → true，錯 → false（連不上等其他錯誤照樣丟出） */
export async function checkRecordPassword(id: string, password: string): Promise<boolean> {
  if (!password) return false;
  try {
    await request(`${projectPath(id)}/record-check`, { headers: authHeaders({ record: password }) });
    return true;
  } catch (err) {
    if (err instanceof ApiError && err.status === 401) return false;
    throw err;
  }
}

// ---- 場地地圖（場地地圖、檢錄處地圖）、賽程的檢錄處地圖；所有人都能看，上傳、刪除限管理者 ----

/** 圖片屬於哪個場地或賽程 */
export type ImageTarget = { owner: 'venue'; id: string; kind: VenueImageKind } | { owner: 'event'; id: string; kind: EventImageKind };

const imagePath = (projectId: string, t: ImageTarget) =>
  `${projectPath(projectId)}/${t.owner === 'venue' ? 'venue-images' : 'event-images'}/${encodeURIComponent(t.id)}/${t.kind}`;

/** 圖片網址（可以直接放進 <img>）；帶更新時間，換圖後不會看到舊的快取 */
export const imageUrl = (projectId: string, t: ImageTarget, updatedAt: number) => `${imagePath(projectId, t)}?v=${updatedAt}`;

/** 這個專案有哪些地圖（場地的、賽程的） */
export async function fetchVenueImages(id: string): Promise<{ images: VenueImageMeta[]; eventImages: EventImageMeta[]; baseMaps: BaseMapMeta[] }> {
  const res = await request<{ images?: VenueImageMeta[]; eventImages?: EventImageMeta[]; baseMaps?: BaseMapMeta[] }>(`${projectPath(id)}/venue-images`);
  const list = <T,>(v: T[] | undefined) => (Array.isArray(v) ? v : []);
  return { images: list(res.images), eventImages: list(res.eventImages), baseMaps: list(res.baseMaps) };
}

/** 上傳或取代地圖（JPEG、PNG、WebP，≤ 1.5 MB；請先縮小），回傳更新時間 */
export async function uploadImage(id: string, t: ImageTarget, blob: Blob, token: string): Promise<number> {
  const res = await request<{ image: { updatedAt: number } }>(imagePath(id, t), {
    method: 'PUT',
    headers: { 'Content-Type': blob.type || 'image/jpeg', ...authHeader(token) },
    body: blob,
  });
  return res.image.updatedAt;
}

export async function deleteImage(id: string, t: ImageTarget, token: string): Promise<void> {
  await request(imagePath(id, t), { method: 'DELETE', headers: authHeader(token) });
}

// ---- 道次表／選手名單附件（R2；src/worker/attachments.ts） ----

/** 附件上傳的逾時：PDF 最大 8 MB，手機網路慢時 30 秒不夠 */
export const ATTACHMENT_UPLOAD_TIMEOUT_MS = 120_000;

/** 上傳一個附件（圖片或 PDF；不能覆蓋），回傳 R2 的 key（<專案>/<附件 id>） */
export async function uploadAttachment(projectId: string, attId: string, blob: Blob, name: string, token: string): Promise<string> {
  const url = `${projectPath(projectId)}/attachments/${encodeURIComponent(attId)}?name=${encodeURIComponent(name)}`;
  const signal = typeof AbortSignal !== 'undefined' && typeof AbortSignal.timeout === 'function' ? AbortSignal.timeout(ATTACHMENT_UPLOAD_TIMEOUT_MS) : undefined;
  const res = await request<{ key: string }>(url, {
    method: 'PUT',
    headers: { 'Content-Type': blob.type || 'application/octet-stream', ...authHeader(token) },
    body: blob,
    ...(signal ? { signal } : {}),
  });
  return res.key;
}

// ---- 校園地圖（底圖） ----

const baseMapPath = (projectId: string, mapId: string) => `${projectPath(projectId)}/base-maps/${encodeURIComponent(mapId)}`;

/** 校園地圖網址（帶更新時間，換圖後不會看到舊的快取） */
export const baseMapUrl = (projectId: string, mapId: string, updatedAt: number) => `${baseMapPath(projectId, mapId)}?v=${updatedAt}`;

/** 上傳或取代校園地圖；name = undefined 時保留原名稱 */
export async function uploadBaseMap(projectId: string, mapId: string, blob: Blob, token: string, name?: string): Promise<BaseMapMeta> {
  const q = name === undefined ? '' : `?name=${encodeURIComponent(name)}`;
  const res = await request<{ map: BaseMapMeta }>(`${baseMapPath(projectId, mapId)}${q}`, {
    method: 'PUT',
    headers: { 'Content-Type': blob.type || 'image/jpeg', ...authHeader(token) },
    body: blob,
  });
  return res.map;
}

export async function renameBaseMap(projectId: string, mapId: string, name: string, token: string): Promise<void> {
  await request(baseMapPath(projectId, mapId), {
    method: 'PATCH',
    headers: { 'Content-Type': 'application/json', ...authHeader(token) },
    body: JSON.stringify({ name }),
  });
}

export async function deleteBaseMap(projectId: string, mapId: string, token: string): Promise<void> {
  await request(baseMapPath(projectId, mapId), { method: 'DELETE', headers: authHeader(token) });
}

/** 新的校園地圖 id */
export const newMapId = () => `map-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`;

/** 後台「系統 → 用量」：Cloudflare 免費額度用了多少、線上人數（管理者；Worker 快取 5 分鐘） */
export function fetchUsage(projectId: string, token: string): Promise<UsageReport> {
  return request(`${projectPath(projectId)}/usage`, { headers: authHeader(token) });
}

/** 後台「AI 小助手」：說要改什麼 → 回傳提案（還沒存；管理者確認後用一般存檔寫入） */
export function askAssistant(projectId: string, token: string, message: string): Promise<AssistantProposal> {
  return request(`${projectPath(projectId)}/assistant`, {
    method: 'POST',
    headers: { ...authHeader(token), 'Content-Type': 'application/json' },
    body: JSON.stringify({ message }),
  });
}

// ---- 練習場（正式專案的副本，見 src/worker/practice.ts） ----

export interface PracticeInfo {
  practiceId: string;
  exists: boolean;
  /** 上次建立／重設的時間 */
  copiedAt: number | null;
}

export interface PracticeCopyResult {
  practiceId: string;
  copiedAt: number;
  counts: Record<string, number>;
}

/** 練習場是否已建立（officialId = 正式專案代碼；管理者） */
export function fetchPracticeInfo(officialId: string, token: string): Promise<PracticeInfo> {
  return request(`${projectPath(officialId)}/practice`, { headers: authHeader(token) });
}

/** 把正式專案複製到練習場（取代練習場原本的資料；成績不複製；管理者） */
export function resetPractice(officialId: string, token: string): Promise<PracticeCopyResult> {
  return request(`${projectPath(officialId)}/practice`, { method: 'POST', headers: authHeader(token) });
}

/** 一鍵備份：雲端存一份（賽程、名單、抽籤、成績），回傳這一份的資訊（管理者） */
export async function createBackup(projectId: string, token: string, reason: BackupReason = 'manual'): Promise<BackupMeta> {
  const res = await request<{ backup: BackupMeta }>(`${projectPath(projectId)}/backups`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', ...authHeader(token) },
    body: JSON.stringify({ reason }),
  });
  return res.backup;
}

/** 雲端最近的備份（新的在前；管理者） */
export async function listBackups(projectId: string, token: string): Promise<BackupMeta[]> {
  return (await request<{ backups: BackupMeta[] }>(`${projectPath(projectId)}/backups`, { headers: authHeader(token) })).backups;
}

/** 下載某一份備份的內容（文字） */
export async function fetchBackupText(projectId: string, token: string, name: string): Promise<string> {
  const res = await apiFetch(`${projectPath(projectId)}/backups/${encodeURIComponent(name)}`, { headers: authHeader(token) });
  if (!res.ok) throw await responseError(res);
  return res.text();
}

/** 公布／取消公布決賽道次（管理者；決賽抽籤確認後，導師才看得到組道） */
export async function publishFinalLanesApi(id: string, unitId: string, published: boolean, auth: string | Auth): Promise<ResultUnit> {
  const res = await request<{ unit: ResultUnit }>(`${unitPath(id, unitId)}/lanes`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', ...authHeaders(asAuth(auth)) },
    body: JSON.stringify({ published }),
  });
  return res.unit;
}

// ---- 賽前準備（各組待辦、組別密碼） ----

export interface PrepTodosResponse {
  todos: PrepTodo[];
  /** 我是誰：admin、組別 id；null = 只能看 */
  who: PrepActor | null;
}

/** 各組待辦（要管理者、記錄組或組別密碼；密碼不對丟出 ApiError(401)） */
export async function fetchPrepTodos(id: string, auth: Auth): Promise<PrepTodosResponse> {
  return request(`${projectPath(id)}/prep-todos`, { headers: authHeaders(auth) });
}

/** 做一個動作（新增、打勾、修改、刪除），回傳雲端最新的清單 */
export async function putPrepOp(id: string, auth: Auth, op: PrepOp): Promise<PrepTodosResponse> {
  return request(`${projectPath(id)}/prep-todos`, {
    method: 'PUT',
    headers: { 'Content-Type': 'application/json', ...authHeaders(auth) },
    body: JSON.stringify(op),
  });
}

/** 各組是否設定了密碼（限管理者） */
export async function fetchPrepPasswords(id: string, token: string): Promise<Record<string, { set: boolean; updatedAt: number }>> {
  const res = await request<{ groups: Record<string, { set: boolean; updatedAt: number }> }>(`${projectPath(id)}/prep-passwords`, {
    headers: authHeader(token),
  });
  return res.groups ?? {};
}

/** 設定或停用某一組的密碼（限管理者；null = 停用） */
export async function putPrepPassword(id: string, token: string, groupId: string, password: string | null): Promise<void> {
  await request(`${projectPath(id)}/prep-passwords/${encodeURIComponent(groupId)}`, {
    method: 'PUT',
    headers: { 'Content-Type': 'application/json', ...authHeader(token) },
    body: JSON.stringify({ password }),
  });
}

// ---- 各組改自己頁面上的設定（P6；見 shared/staffJobs.ts 的 JOB_SETTINGS） ----

/** 改幾個設定（null = 清掉），回傳新的版本號 */
export async function patchProjectSettings(id: string, auth: Auth, settings: Record<string, unknown>): Promise<number> {
  const res = await request<{ updatedAt: number }>(`${projectPath(id)}/settings`, {
    method: 'PATCH',
    headers: { 'Content-Type': 'application/json', ...authHeaders(auth) },
    body: JSON.stringify({ settings }),
  });
  return res.updatedAt;
}

// ---- 頒獎進度（P11；見 shared/awardProgress.ts） ----

export async function fetchAwardProgress(id: string, auth: Auth): Promise<AwardProgress> {
  const res = await request<{ units: AwardProgress }>(`${projectPath(id)}/award-progress`, { headers: authHeaders(auth) });
  return res.units ?? {};
}

export async function putAwardOp(id: string, auth: Auth, op: AwardOp): Promise<AwardProgress> {
  const res = await request<{ units: AwardProgress }>(`${projectPath(id)}/award-progress`, {
    method: 'PUT',
    headers: { 'Content-Type': 'application/json', ...authHeaders(auth) },
    body: JSON.stringify(op),
  });
  return res.units ?? {};
}
