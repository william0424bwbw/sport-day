// 年級賽程：選一個受眾 → 選範圍（比賽日分類）→ 依日期分組列出該受眾的賽程。
// 手機、電腦的「年級賽程」畫面與之後的簡易賽程表輸出共用。
import { eventsOfDay, matchesFilter } from './schedule';
import type { Day, ScheduleEvent } from './types';

/** 年級選單的「全部項目」：不分受眾列出所有賽程（讓家長看整天的全校賽程、印全校賽程表） */
export const ALL_AUDIENCE = '__all__';

/** 範圍：全部比賽日，或某個比賽日分類（例如「會前賽」「運動會正式賽」） */
export const ALL_RANGE = '全部';

export interface GradeDay {
  day: Day;
  events: ScheduleEvent[];
}

/** 某一天是否在範圍內 */
export function dayInRange(day: Day, range: string): boolean {
  return range === ALL_RANGE || (day.category || '') === range;
}

/**
 * 依比賽日順序列出某受眾在範圍內的賽程；沒有相關賽程的日子不列出。
 * 受眾判斷與篩選相同（沒指定受眾、或含「全校」的賽程每個年級都看得到）；
 * audienceId 為 ALL_AUDIENCE 時不分受眾全部列出。
 */
export function gradeSchedule(dates: Day[], events: ScheduleEvent[], audienceId: string, range: string): GradeDay[] {
  const all = audienceId === ALL_AUDIENCE;
  return dates
    .filter((d) => dayInRange(d, range))
    .map((day) => ({ day, events: eventsOfDay(events, day.id).filter((ev) => all || matchesFilter(ev, { grade: audienceId })) }))
    .filter((g) => g.events.length > 0);
}

/** 範圍選項：「全部」加上比賽日出現過的分類（依比賽日順序，不重複；沒有分類的不另列） */
export function rangeOptions(dates: Day[]): string[] {
  const out = [ALL_RANGE];
  for (const d of dates) if (d.category && !out.includes(d.category)) out.push(d.category);
  return out;
}
