// API client：與網頁同網域的 /api/...（Worker 提供）

import type { ResultRow, ResultUnit } from '@shared/resultTypes';
import type { RosterEntry } from '@shared/roster';
import type { ProjectData, ProjectResponse } from '@shared/types';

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

async function request<T>(url: string, init?: RequestInit): Promise<T> {
  let res: Response;
  try {
    res = await fetch(url, { cache: 'no-store', ...init });
  } catch {
    throw new ApiError(0, '無法連線雲端，請檢查網路');
  }
  if (!res.ok) {
    let message = `雲端回應錯誤（HTTP ${res.status}）`;
    try {
      const body = (await res.json()) as { message?: string; error?: string };
      if (body?.message) message = body.message;
    } catch {
      // 回應不是 JSON
    }
    throw new ApiError(res.status, message);
  }
  try {
    return (await res.json()) as T;
  } catch {
    throw new ApiError(res.status, '雲端回應格式錯誤');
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

/**
 * 上傳整份賽程（需要管理者密碼），回傳新的版本號。
 * baseVersion = 這台裝置最後一次與雲端一致的版本（null = 雲端還沒有這個專案）。
 * 雲端已被其他裝置更新時丟出 ApiError(409)，伺服器會把這份資料另存到版本紀錄。
 */
export async function putProject(id: string, data: ProjectData, token: string, baseVersion: number | null): Promise<number> {
  const body: ProjectData = { venues: data.venues, dates: data.dates, events: data.events, settings: data.settings ?? {} };
  const res = await request<{ updatedAt: number }>(projectPath(id), {
    method: 'PUT',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${token}`,
      [BASE_VERSION_HEADER]: baseVersion === null ? 'none' : String(baseVersion),
    },
    body: JSON.stringify(body),
  });
  return res.updatedAt;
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
}

const authHeader = (token: string) => ({ Authorization: `Bearer ${token}` });

/** 紀錄組密碼的標頭（值用 encodeURIComponent 編碼，標頭只能放 ASCII） */
export const RECORD_PASSWORD_HEADER = 'X-Record-Password';

/** 身分：管理者密碼、紀錄組密碼（可以都不帶 = 一般人） */
export interface Auth {
  admin?: string;
  record?: string;
}

/** 依身分產生標頭；有管理者密碼就不帶紀錄組密碼 */
export function authHeaders(auth?: Auth): Record<string, string> {
  if (auth?.admin) return authHeader(auth.admin);
  if (auth?.record) return { [RECORD_PASSWORD_HEADER]: encodeURIComponent(auth.record) };
  return {};
}

/** 版本紀錄列表（新的在前） */
export async function fetchSnapshots(id: string, token: string): Promise<SnapshotMeta[]> {
  const res = await request<{ snapshots: SnapshotMeta[] }>(`${projectPath(id)}/snapshots`, { headers: authHeader(token) });
  return Array.isArray(res?.snapshots) ? res.snapshots : [];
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

export interface RosterResponse {
  entries: RosterEntry[];
  importedAt: number | null;
  /** 管理者才有 */
  lastImport?: RosterImportMeta | null;
}

/** 讀名單；帶管理者或紀錄組密碼看全名，其他人依「姓名顯示方式」由伺服器先遮好（字串 = 管理者密碼） */
export async function fetchRoster(id: string, auth?: string | Auth): Promise<RosterResponse> {
  const a = typeof auth === 'string' ? { admin: auth } : auth;
  return request(`${projectPath(id)}/roster`, { headers: authHeaders(a) });
}

/** 依班級整份取代 */
export async function putRoster(
  id: string,
  token: string,
  body: { classes: string[]; entries: RosterEntry[] },
): Promise<{ importId: number; replaced: number; inserted: number }> {
  return request(`${projectPath(id)}/roster`, {
    method: 'PUT',
    headers: { 'Content-Type': 'application/json', ...authHeader(token) },
    body: JSON.stringify(body),
  });
}

/** 復原最近一次匯入 */
export async function undoRosterImport(id: string, token: string): Promise<{ restored: number; classes: string[] }> {
  return request(`${projectPath(id)}/roster/undo`, { method: 'POST', headers: authHeader(token) });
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
}

export async function fetchDraws(id: string, token?: string): Promise<DrawsResponse> {
  return request(`${projectPath(id)}/draws`, token ? { headers: authHeader(token) } : undefined);
}

/** 一個年級整份取代 */
export async function putDraws(
  id: string,
  token: string,
  body: { grade: number; codes: Record<string, string> },
): Promise<{ saved: number; replaced: number }> {
  return request(`${projectPath(id)}/draws`, {
    method: 'PUT',
    headers: { 'Content-Type': 'application/json', ...authHeader(token) },
    body: JSON.stringify(body),
  });
}

export async function undoDrawSave(id: string, token: string): Promise<{ grade: number; restored: number }> {
  return request(`${projectPath(id)}/draws/undo`, { method: 'POST', headers: authHeader(token) });
}

/** 透過伺服器讀 Google 試算表的 CSV（管理者） */
export async function fetchSheetCsv(url: string, token: string): Promise<string> {
  let res: Response;
  try {
    res = await fetch(`/api/sheet?url=${encodeURIComponent(url)}`, { cache: 'no-store', headers: authHeader(token) });
  } catch {
    throw new ApiError(0, '無法連線雲端，請檢查網路');
  }
  if (!res.ok) {
    const body = (await res.json().catch(() => null)) as { message?: string } | null;
    throw new ApiError(res.status, body?.message ?? `讀取失敗（HTTP ${res.status}）`);
  }
  return res.text();
}

// ---- 成績登錄（見 docs/results.md、worker/results.ts） ----

export interface ResultsResponse {
  units: ResultUnit[];
}

const unitPath = (id: string, unitId: string) => `${projectPath(id)}/results/${encodeURIComponent(unitId)}`;

/** 全部成績；一般人只拿到已公布的，紀錄組、管理者拿到全部 */
export async function fetchResults(id: string, auth?: Auth): Promise<ResultsResponse> {
  return request(`${projectPath(id)}/results`, { headers: authHeaders(auth) });
}

/** 寫入一個單位的成績（整份取代 rows）；qualifyN、ruleId 沒帶 = 保留原值。已公布且不是管理者 → ApiError(403) */
export async function putResultUnit(
  id: string,
  unitId: string,
  body: { rows: ResultRow[]; qualifyN?: number | null; ruleId?: string | null },
  auth: Auth,
): Promise<ResultUnit> {
  const res = await request<{ unit: ResultUnit }>(unitPath(id, unitId), {
    method: 'PUT',
    headers: { 'Content-Type': 'application/json', ...authHeaders(auth) },
    body: JSON.stringify(body),
  });
  return res.unit;
}

/** 公布／取消公布（管理者） */
export async function publishResultUnit(id: string, unitId: string, published: boolean, token: string): Promise<ResultUnit> {
  const res = await request<{ unit: ResultUnit }>(`${unitPath(id, unitId)}/publish`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', ...authHeader(token) },
    body: JSON.stringify({ published }),
  });
  return res.unit;
}

/** 上傳照片（JPEG、PNG、WebP，≤ 1.5 MB；請先縮小），回傳照片 id */
export async function uploadResultPhoto(id: string, unitId: string, blob: Blob, auth: Auth): Promise<string> {
  const res = await request<{ id: string }>(`${unitPath(id, unitId)}/photos`, {
    method: 'POST',
    headers: { 'Content-Type': blob.type || 'image/jpeg', ...authHeaders(auth) },
    body: blob,
  });
  return res.id;
}

export async function deleteResultPhoto(id: string, photoId: string, auth: Auth): Promise<void> {
  await request(`${projectPath(id)}/photos/${encodeURIComponent(photoId)}`, { method: 'DELETE', headers: authHeaders(auth) });
}

/** 已公布單位的照片網址（可以直接放進 <img>）；未公布的要用 fetchPhotoBlob 帶密碼讀 */
export const photoUrl = (id: string, photoId: string) => `${projectPath(id)}/photos/${encodeURIComponent(photoId)}`;

/** 讀照片內容（未公布的照片要帶紀錄組或管理者密碼） */
export async function fetchPhotoBlob(id: string, photoId: string, auth?: Auth): Promise<Blob> {
  let res: Response;
  try {
    res = await fetch(photoUrl(id, photoId), { cache: 'no-store', headers: authHeaders(auth) });
  } catch {
    throw new ApiError(0, '無法連線雲端，請檢查網路');
  }
  if (!res.ok) throw new ApiError(res.status, res.status === 404 ? '找不到這張照片' : `讀取照片失敗（HTTP ${res.status}）`);
  return res.blob();
}

/** 紀錄組密碼是否已設定（管理者） */
export async function getRecordPasswordMeta(id: string, token: string): Promise<{ set: boolean; updatedAt: number | null }> {
  return request(`${projectPath(id)}/record-password`, { headers: authHeader(token) });
}

/** 設定紀錄組密碼（4～64 字）；null = 停用（管理者） */
export async function setRecordPassword(id: string, password: string | null, token: string): Promise<{ set: boolean; updatedAt: number | null }> {
  return request(`${projectPath(id)}/record-password`, {
    method: 'PUT',
    headers: { 'Content-Type': 'application/json', ...authHeader(token) },
    body: JSON.stringify({ password }),
  });
}

/** 檢查紀錄組密碼；對 → true，錯 → false（連不上等其他錯誤照樣丟出） */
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
