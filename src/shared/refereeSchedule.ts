// 裁判看自己的賽程：年級賽程的「年級」選「裁判」，第二個選單改成裁判姓名，
// 列出這位裁判負責的項目（不分年級），每項標出他的職務。
// 姓名從賽程的裁判欄拆出來：一格可以寫好幾個人（「敏欽/世乙」「姿惠、柔婷」），括號是註記（「家銘(確認道次與紀錄)」）。
import { dayInRange, type GradeDay } from './gradeSchedule';
import { eventsOfDay } from './schedule';
import { staffGroupOf, type StaffGroup } from './staff';
import type { Day, ScheduleEvent } from './types';

/** 年級選單裡「裁判」選項的值（不會和受眾積木 id 撞到） */
export const REFEREE_AUDIENCE = '__referee__';

/** 一格裁判姓名拆成好幾個人：{ name, note }；分隔方式與篩選晶片相同（頓號、逗號、斜線、空白），「x2」這類人數註記略過 */
export function parseRefereeNames(text: string | undefined): { name: string; note: string }[] {
  if (!text) return [];
  const out: { name: string; note: string }[] = [];
  for (const part of text.split(/[、,，/｜\s]+(?![^(（]*[)）])/)) {
    const note = [...part.matchAll(/[(（](.*?)[)）]/g)]
      .map((m) => m[1].trim())
      .filter(Boolean)
      .join('、');
    const name = part.replace(/[(（].*?[)）]/g, '').trim();
    if (name.length < 2 || name.length > 6 || name.startsWith('x')) continue;
    out.push({ name, note });
  }
  return out;
}

const collator = new Intl.Collator('zh-Hant-TW-u-co-stroke');

/** 所有賽程裡出現過的人員姓名（不重複，依筆畫排序）；group 預設只列老師，'student' 只列學生工作人員 */
export function refereeNames(events: ScheduleEvent[], group: StaffGroup = 'teacher'): string[] {
  const set = new Set<string>();
  for (const ev of events)
    for (const r of ev.referees || [])
      if (staffGroupOf(r) === group) for (const p of parseRefereeNames(r.name)) set.add(p.name);
  return [...set].sort(collator.compare);
}

/** 這位裁判在某個賽程負責什麼：「終點（確認道次與紀錄）」；同一項有好幾個職務時各列一筆 */
export function refereeDuties(ev: ScheduleEvent, name: string): string[] {
  const out: string[] = [];
  for (const r of ev.referees || []) {
    for (const p of parseRefereeNames(r.name)) {
      if (p.name !== name) continue;
      const role = (r.role || '').trim() || '裁判';
      const duty = p.note ? `${role}（${p.note}）` : role;
      if (!out.includes(duty)) out.push(duty);
    }
  }
  return out;
}

/** 依比賽日順序列出這位裁判在範圍內負責的賽程；沒有的日子不列出 */
export function refereeSchedule(
  dates: Day[],
  events: ScheduleEvent[],
  name: string,
  range: string,
): GradeDay[] {
  return dates
    .filter((d) => dayInRange(d, range))
    .map((day) => ({
      day,
      events: eventsOfDay(events, day.id).filter((ev) => refereeDuties(ev, name).length > 0),
    }))
    .filter((g) => g.events.length > 0);
}
