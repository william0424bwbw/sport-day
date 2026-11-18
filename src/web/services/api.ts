// API client：與網頁同網域的 /api/...（Worker 提供）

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

/** 讀名單；帶管理者密碼看全名，其他人依「姓名顯示方式」由伺服器先遮好 */
export async function fetchRoster(id: string, token?: string): Promise<RosterResponse> {
  return request(`${projectPath(id)}/roster`, token ? { headers: authHeader(token) } : undefined);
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
