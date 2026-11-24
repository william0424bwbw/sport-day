// 公告（跑馬燈）：管理者在設定裡新增，存在專案設定 settings.announcements，所有人畫面最上方顯示。
// 主要用途：通知「某項目成績、複賽名單出來了，到哪裡查看」。
// 每則公告可以指定「點了去哪裡」（年級賽程、賽程清單或外部網址）與顯示多久（時間到自動消失）。
// 樣式：電腦版黃色跑馬燈、手機版黃色公告條（2026-11-19 改成都用黃底）。
// 可以預約：指定開始時間（startAt），時間到才顯示；顯示多久從開始時間算。
import type { ProjectSettings } from './types';

/** 站內頁面：年級賽程、賽程清單、成績公告、總錦標（後兩個是年級畫面的「成績」「總錦標」） */
export type InternalLink = 'grade' | 'agenda' | 'results' | 'champion';
export const INTERNAL_LINKS: readonly InternalLink[] = ['grade', 'agenda', 'results', 'champion'];
export const isInternalLink = (link: string): link is InternalLink => (INTERNAL_LINKS as readonly string[]).includes(link);

/** 點公告要去的地方：站內頁面或 http(s) 網址；空字串 = 不能點 */
export type AnnouncementLink = '' | InternalLink | string;

export interface Announcement {
  id: string;
  text: string;
  link?: AnnouncementLink;
  /** 預約：從這個時間開始顯示（毫秒，epoch）；沒有 = 發布後立刻顯示 */
  startAt?: number;
  /** 顯示到這個時間（毫秒，epoch）；沒有 = 一直顯示，直到管理者刪除 */
  until?: number;
  /** 建立時間（毫秒）；新的排前面 */
  createdAt: number;
  /** 成績公布後按「發公告」產生的：哪一個成績單位（P9；後台標「已發公告」） */
  unitId?: string;
}

/** 成績公布的公告文字（P9：按「發公告」時先帶好，可以再改） */
export function resultAnnouncementText(label: string, round: 'heat' | 'final'): string {
  return round === 'heat'
    ? `${label}成績公布了，晉級決賽名單請到「成績公告」查看`
    : `${label}成績公布了，請到「成績公告」查看`;
}

/** 這個成績單位發過的公告（新的在前） */
export const announcementsOfUnit = (list: Announcement[], unitId: string): Announcement[] => list.filter((a) => a.unitId === unitId);

export const ANNOUNCEMENT_LINKS: { id: string; label: string }[] = [
  { id: 'grade', label: '年級賽程' },
  { id: 'agenda', label: '賽程清單' },
  { id: 'results', label: '成績公告' },
  { id: 'champion', label: '總錦標' },
  { id: '', label: '不用連結' },
  { id: 'url', label: '外部網址（例如成績表）' },
];

/** 顯示多久（分鐘）；0 = 一直顯示 */
export const ANNOUNCEMENT_DURATIONS: { minutes: number; label: string }[] = [
  { minutes: 30, label: '30 分鐘' },
  { minutes: 60, label: '1 小時' },
  { minutes: 120, label: '2 小時' },
  { minutes: 240, label: '4 小時' },
  { minutes: 24 * 60, label: '1 天' },
  { minutes: 3 * 24 * 60, label: '3 天' },
  { minutes: 0, label: '一直顯示，直到刪除' },
];
export const DEFAULT_DURATION_MINUTES = 120;

export const MAX_ANNOUNCEMENT_LENGTH = 120;

const isAnnouncement = (a: unknown): a is Announcement =>
  Boolean(a) &&
  typeof (a as Announcement).id === 'string' &&
  typeof (a as Announcement).text === 'string' &&
  typeof (a as Announcement).createdAt === 'number';

/** 設定裡的全部公告（格式不對的略過），新的在前 */
export function announcementsOf(settings: ProjectSettings | undefined): Announcement[] {
  const list = Array.isArray(settings?.announcements) ? (settings.announcements as unknown[]) : [];
  return list.filter(isAnnouncement).sort((a, b) => b.createdAt - a.createdAt);
}

/** 現在要顯示的公告：有內容、已到開始時間（預約）、還沒過期 */
export function activeAnnouncements(list: Announcement[], now: number): Announcement[] {
  return list.filter((a) => a.text.trim() && announcementState(a, now) === 'active');
}

/** 公告的狀態：預約中（還沒到開始時間）、顯示中、已過期 */
export function announcementState(a: Announcement, now: number): 'scheduled' | 'active' | 'expired' {
  if (a.until !== undefined && a.until <= now) return 'expired';
  if (a.startAt !== undefined && a.startAt > now) return 'scheduled';
  return 'active';
}

/** 從現在起顯示幾分鐘 → 結束時間；0 = 不設結束時間 */
export function untilFromDuration(now: number, minutes: number): number | undefined {
  return minutes > 0 ? now + minutes * 60_000 : undefined;
}

/** 外部網址只接受 http(s)，避免 javascript: 之類的連結 */
export function isSafeUrl(link: string): boolean {
  return /^https?:\/\/\S+$/i.test(link.trim());
}
