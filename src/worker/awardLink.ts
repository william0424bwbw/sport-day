// 「獎狀名單」連結（給印獎狀的老師，見 docs/guide/card-competition.md）：
// 管理者產生一個隨機的連結代碼；拿到連結的人不用登入，只能看已公布決賽的頒獎名單（有全名）。
// 代碼存在 project_secrets（name = award_link，值 = SHA-256(`{專案}:award:{代碼}`)），資料庫裡沒有原本的代碼；
// 換一個連結 = 蓋掉舊的雜湊（舊連結馬上失效）；停用 = 刪掉這一列。讀取名單不寫入 D1。
import { awardListOf, AWARD_TOKEN_RE, type AwardListData } from '../shared/awardList.ts';
import type { ResultUnit } from '../shared/resultTypes.ts';
import { normalizeDay, normalizeEvent } from '../shared/schedule.ts';
import type { Day, ProjectSettings, ScheduleEvent, Venue } from '../shared/types.ts';
import { readProject } from './db.ts';
import { readResults, safeEqual } from './results.ts';
import { readRoster } from './roster.ts';

/** 在 project_secrets 的名稱 */
export const AWARD_LINK_SECRET = 'award_link';

/** 連結代碼的長度（位元組）：18 位元組 = 144 位元，base64url 24 個字 */
const TOKEN_BYTES = 18;

/** 新的連結代碼（crypto.getRandomValues，base64url） */
export function newAwardToken(): string {
  const bytes = crypto.getRandomValues(new Uint8Array(TOKEN_BYTES));
  let bin = '';
  for (const b of bytes) bin += String.fromCharCode(b);
  return btoa(bin).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

async function hashAwardToken(projectId: string, token: string): Promise<string> {
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(`${projectId}:award:${token}`));
  return [...new Uint8Array(digest)].map((b) => b.toString(16).padStart(2, '0')).join('');
}

export interface AwardLinkMeta {
  /** 有沒有可以用的連結 */
  enabled: boolean;
  /** 產生（或換新）的時間 */
  updatedAt: number | null;
}

/** 連結的狀態（管理者看；不含代碼，代碼只在產生時回傳一次） */
export async function getAwardLinkMeta(db: D1Database, projectId: string): Promise<AwardLinkMeta> {
  const row = await db
    .prepare('SELECT updated_at FROM project_secrets WHERE project_id = ?1 AND name = ?2')
    .bind(projectId, AWARD_LINK_SECRET)
    .first<{ updated_at: number }>();
  return { enabled: Boolean(row), updatedAt: row?.updated_at ?? null };
}

/** 產生新的連結（已經有的話換掉，舊連結馬上失效）；回傳代碼（只有這一次拿得到） */
export async function createAwardLink(db: D1Database, projectId: string, now = Date.now()): Promise<{ token: string } & AwardLinkMeta> {
  const token = newAwardToken();
  await db
    .prepare(
      `INSERT INTO project_secrets (project_id, name, value, updated_at) VALUES (?1, ?2, ?3, ?4)
       ON CONFLICT (project_id, name) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at`,
    )
    .bind(projectId, AWARD_LINK_SECRET, await hashAwardToken(projectId, token), now)
    .run();
  return { token, enabled: true, updatedAt: now };
}

/** 停用連結 */
export async function disableAwardLink(db: D1Database, projectId: string): Promise<void> {
  await db.prepare('DELETE FROM project_secrets WHERE project_id = ?1 AND name = ?2').bind(projectId, AWARD_LINK_SECRET).run();
}

/** 連結代碼是否正確（格式不對、沒有連結、已停用 = 不對） */
export async function checkAwardToken(db: D1Database, projectId: string, token: string): Promise<boolean> {
  if (!AWARD_TOKEN_RE.test(token)) return false;
  const row = await db
    .prepare('SELECT value FROM project_secrets WHERE project_id = ?1 AND name = ?2')
    .bind(projectId, AWARD_LINK_SECRET)
    .first<{ value: string }>();
  if (!row) return false;
  return safeEqual(await hashAwardToken(projectId, token), row.value);
}

/** 獎狀名單的內容：只讀已公布的成績（readResults 的 includeDrafts = false），名單用全名 */
export async function readAwardList(db: D1Database, projectId: string): Promise<AwardListData | null> {
  const project = await readProject(db, projectId);
  if (!project) return null;
  const [roster, results] = await Promise.all([readRoster(db, projectId, false), readResults(db, projectId, false)]);
  // 和前端載入賽程時一樣補齊欄位（shared/schedule.ts）
  const venues = project.venues as unknown as Venue[];
  return awardListOf({
    events: (project.events as unknown as ScheduleEvent[]).map((e) => normalizeEvent(e, venues[0]?.id)),
    days: (project.dates as unknown as Day[]).map((d) => normalizeDay(d)),
    venues,
    settings: project.settings as ProjectSettings | undefined,
    entries: roster.entries,
    units: results.units as ResultUnit[],
  });
}
