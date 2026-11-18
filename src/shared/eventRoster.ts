// 賽程 ↔ 選手名單：一筆賽程包含哪些競賽項目、哪些年級、哪個性別，用來在「每個項目下面」列出參賽選手。
// 依標題關鍵字與受眾自動判斷（例：「五年級 壘球擲遠 (女＋男)」→ 五年級壘球擲遠男女；
// 「五、六年級女子組 跳高決賽」→ 五六年級跳高女；「100M + 60M 徑賽決賽」→ 各年級 100M、60M）。
// 對列接力、大隊接力、全員賽跑、頒獎、典禮等全班或全校參加的活動不列名單。
import { guessAudienceIds, hasAudience } from './blocks';
import { GRADES } from './competition';
import { RELAY_ITEM, type Gender, type RosterEntry } from './roster';
import type { ScheduleEvent } from './types';

export interface EventRosterMatch {
  /** 項目（統一名稱，見 ITEM_NAMES） */
  items: string[];
  /** 年級（null = 有報這個項目的年級都算） */
  grades: number[] | null;
  /** 性別（null = 男女都有） */
  gender: Gender | null;
  /** 決賽、而且前面有預賽：名單要等預賽成績公布才知道 */
  waitsForHeats: boolean;
}

/** 全班或全校參加、不列個人名單的活動 */
const NO_ROSTER_RE = /頒獎|典禮|開幕|閉幕|預演|對列|大隊|全員|趣味|進場|親師/;

/** 標題 → 項目 */
export function itemsInTitle(title: string): string[] {
  let t = (title || '').toUpperCase().replace(/\s/g, '');
  const items: string[] = [];
  if (t.includes('立定跳遠')) {
    items.push('立定跳遠');
    t = t.replaceAll('立定跳遠', '');
  }
  if (t.includes('網球')) items.push('網球擲遠');
  if (t.includes('壘球')) items.push('壘球擲遠');
  if (t.includes('跳高')) items.push('跳高');
  if (t.includes('跳遠')) items.push('跳遠');
  // 接力：400M 接力、4×100、4X100、400 公尺接力（對列、大隊接力已在前面排除）
  if (/(400M?|4[X×*]100M?|400公尺)接力|4[X×*]100/.test(t)) items.push(RELAY_ITEM);
  else {
    if (/(^|[^0-9])60(M|公尺)/.test(t)) items.push('60M');
    if (/(^|[^0-9])100(M|公尺)/.test(t)) items.push('100M');
  }
  return items;
}

const gradeNumber = (audienceId: string): number | null => {
  const g = GRADES.find((x) => x.label === audienceId);
  return g ? g.n : null;
};

/** 這筆賽程要列哪些選手；不列名單的活動回傳 null */
export function eventRosterMatch(ev: ScheduleEvent, allEvents: ScheduleEvent[] = []): EventRosterMatch | null {
  const title = ev.title || '';
  if (NO_ROSTER_RE.test(title)) return null;
  const items = itemsInTitle(title);
  if (items.length === 0) return null;

  const ids = hasAudience(ev) && ev.audienceIds.length ? ev.audienceIds : guessAudienceIds(title);
  const grades = ids.map(gradeNumber).filter((n): n is number => n !== null);

  const t = title.replace(/\s/g, '');
  const gender: Gender | null = /女子|女生|女組/.test(t) && !/男/.test(t) ? '女' : /男子|男生|男組/.test(t) && !/女/.test(t) ? '男' : null;

  // 決賽：同一個項目另外有「預賽」時，決賽名單要等預賽成績
  const waitsForHeats =
    /決賽/.test(t) &&
    allEvents.some((o) => o.id !== ev.id && /預賽/.test(o.title || '') && itemsInTitle(o.title || '').some((i) => items.includes(i)));

  return { items, grades: grades.length ? [...new Set(grades)].sort() : null, gender, waitsForHeats };
}

/** 名單裡屬於這筆賽程的選手（可以只看某一班） */
export function entriesForEvent(entries: RosterEntry[], match: EventRosterMatch, classCode?: string | null): RosterEntry[] {
  return entries.filter(
    (e) =>
      match.items.includes(e.item) &&
      (match.grades === null || match.grades.includes(e.grade)) &&
      (match.gender === null || e.gender === match.gender) &&
      (!classCode || e.classCode === classCode),
  );
}

/** 選手在名單上的位置說明：「60M 男 1」「4×100接力 女 候補1」 */
export function entryLabel(e: RosterEntry): string {
  return `${e.item} ${e.gender}${e.reserve ? ` 候補${e.slot - 4}` : ` ${e.slot}`}`;
}
