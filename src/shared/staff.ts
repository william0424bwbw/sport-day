// 工作人員分組與分工沿用。
// - 每一列人員（ev.referees）分兩組：裁判（預設，沒有 group）或公差（group: 'student'，學生工作人員）。
//   公差在編輯畫面另外一區、詳細賽程列在「志工與公差」，不會出現在裁判名單、裁判分工表。
// - 分工沿用（ev.staffFrom = 另一個賽程的 id）：例如四～六年級大隊接力沿用三年級的分工，
//   人員列表會跟著來源一起變（存檔時複製一份，其他畫面照常讀 ev.referees）。
// group、staffFrom 都不是資料表欄位，存在 extra（見 worker/db.ts）。
import type { Referee, ScheduleEvent } from './types';

export type StaffGroup = 'teacher' | 'student';

export const STAFF_GROUP_LABEL: Record<StaffGroup, string> = { teacher: '裁判', student: '公差' };

export const staffGroupOf = (r: Referee): StaffGroup => (r.group === 'student' ? 'student' : 'teacher');

/** 有填職務或姓名的列 */
const filled = (r: Referee) => Boolean((r.role || '').trim() || (r.name || '').trim());

/** 老師（裁判分工） */
export function teacherRows(ev: Pick<ScheduleEvent, 'referees'>): Referee[] {
  return (ev.referees || []).filter((r) => filled(r) && staffGroupOf(r) === 'teacher');
}

/** 學生工作人員 */
export function studentRows(ev: Pick<ScheduleEvent, 'referees'>): Referee[] {
  return (ev.referees || []).filter((r) => filled(r) && staffGroupOf(r) === 'student');
}

/** 一列存成 group：老師不寫 group（舊資料都是老師） */
export function withGroup(r: Referee, group: StaffGroup): Referee {
  const { group: _old, ...rest } = r;
  return group === 'student' ? { ...rest, group: 'student' } : rest;
}

/** 沿用的來源：存在、不是自己、本身沒有再沿用別人（只沿用一層） */
export function staffSource(ev: ScheduleEvent, events: ScheduleEvent[]): ScheduleEvent | null {
  const id = typeof ev.staffFrom === 'string' ? ev.staffFrom : '';
  if (!id || id === ev.id) return null;
  const src = events.find((e) => e.id === id);
  return src && !src.staffFrom ? src : null;
}

/** 可以被沿用的賽程：有填人員、本身沒有沿用別人 */
export function staffSourceOptions(events: ScheduleEvent[], selfId: string | null): ScheduleEvent[] {
  return events.filter((e) => e.id !== selfId && !e.staffFrom && (e.referees || []).some(filled));
}

const sameRows = (a: Referee[], b: Referee[]) => JSON.stringify(a) === JSON.stringify(b);

/**
 * 把沿用分工的賽程人員更新成來源的人員；沒有變動時回傳原本的陣列（不會多寫資料）。
 * 來源被刪掉時保留最後一次的人員。
 */
export function syncStaff(events: ScheduleEvent[]): ScheduleEvent[] {
  let changed = false;
  const next = events.map((ev) => {
    const src = staffSource(ev, events);
    if (!src || sameRows(ev.referees || [], src.referees || [])) return ev;
    changed = true;
    return { ...ev, referees: (src.referees || []).map((r) => ({ ...r })) };
  });
  return changed ? next : events;
}
