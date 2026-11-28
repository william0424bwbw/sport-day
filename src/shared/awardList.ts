// 「獎狀名單」連結（給印獎狀的老師，不用登入）：伺服器只回傳印獎狀需要的內容。
// 只有已公布的決賽名次（名次、班級、全名或接力隊員、成績、得分）、頒獎梯次的標題與日期、時間、場地；
// 還沒公布的決賽只列項目名稱（標「成績還沒公布」），不帶任何成績或名單。
// 純函式：Worker 讀出賽程、名單、已公布的成績後呼叫；排法和後台的頒獎名單相同（shared/sheets.ts 的 awardBatches）。
import { awardPlacesOf, awardSlotsOf, classesOfGrade, GRADES, meetNameOf, scoringRulesOf } from './competition';
import { meetRecordsOf, recordNearOf } from './meetRecords';
import { resultUnits } from './results';
import type { ResultUnit } from './resultTypes';
import type { RosterEntry } from './roster';
import { awardBatches, type AwardBatch } from './sheets';
import type { Day, ProjectSettings, ScheduleEvent, Venue } from './types';

/** 獎狀名單連結的回應內容 */
export interface AwardListData {
  /** 大會名稱（沒填 = 空字串） */
  meetName: string;
  batches: AwardBatch[];
  /** 最近一次公布的時間（沒有已公布的決賽 = null）；畫面用來判斷有沒有新公布的成績 */
  publishedAt: number | null;
}

export interface AwardListSource {
  events: ScheduleEvent[];
  days: Day[];
  venues: Venue[];
  settings?: ProjectSettings;
  /** 選手名單（全名） */
  entries: RosterEntry[];
  /** 成績；不管傳進來什麼，只用已公布的 */
  units: ResultUnit[];
}

/** 各年級的班級：班級設定 + 名單裡有的班（同後台的 useClassesByGrade） */
function classesByGradeOf(settings: ProjectSettings | undefined, entries: RosterEntry[]): Record<number, string[]> {
  const out: Record<number, string[]> = {};
  for (const g of GRADES) {
    out[g.n] = [...new Set([...classesOfGrade(settings, g.n), ...entries.filter((e) => e.grade === g.n).map((e) => e.classCode)])].sort();
  }
  return out;
}

/** 整理成獎狀名單：只留下畫面要用的欄位（頒獎梯次的檢錄時間、檢錄地點不帶） */
export function awardListOf(src: AwardListSource): AwardListData {
  const published = src.units.filter((u) => u.status === 'published');
  const classesByGrade = classesByGradeOf(src.settings, src.entries);
  const batches = awardBatches({
    defs: resultUnits(src.entries, src.events, classesByGrade),
    units: Object.fromEntries(published.map((u) => [u.id, u])),
    entries: src.entries,
    drawCodes: {},
    classesByGrade,
    events: src.events,
    days: src.days,
    venues: src.venues,
    rules: scoringRulesOf(src.settings),
    awardPlaces: awardPlacesOf(src.settings),
    awardSlots: awardSlotsOf(src.settings),
    meetRecords: meetRecordsOf(src.settings),
    recordNear: recordNearOf(src.settings),
  });
  const times = published.map((u) => u.publishedAt).filter((t): t is number => typeof t === 'number');
  return {
    meetName: meetNameOf(src.settings),
    batches: batches.map((b) => ({
      title: b.title,
      event: b.event && { ...b.event, checkIn: null, checkInPlace: '' },
      units: b.units.map((u) => ({
        unitId: u.unitId,
        label: u.label,
        published: u.published,
        rows: u.published
          ? u.rows.map((r) => ({ place: r.place, classCode: r.classCode, name: r.name, members: r.members, mark: r.mark, points: r.points, ...(r.record ? { record: r.record } : {}) }))
          : [],
      })),
    })),
    publishedAt: times.length ? Math.max(...times) : null,
  };
}

/** 獎狀名單的網址（給印獎狀的老師）：/award-list?project=…&t=… */
export function awardListUrl(origin: string, projectId: string, token: string): string {
  const q = new URLSearchParams({ project: projectId, t: token });
  return `${origin}/award-list?${q.toString()}`;
}

/** 從網址讀出專案代碼與連結代碼；格式不對 = null */
export function parseAwardListUrl(search: string): { projectId: string; token: string } | null {
  const q = new URLSearchParams(search);
  const projectId = q.get('project') ?? '';
  const token = q.get('t') ?? '';
  if (!/^[A-Za-z0-9_-]{1,64}$/.test(projectId) || !AWARD_TOKEN_RE.test(token)) return null;
  return { projectId, token };
}

/** 連結代碼的格式（base64url，至少 22 個字 ≈ 128 位元） */
export const AWARD_TOKEN_RE = /^[A-Za-z0-9_-]{22,128}$/;

/** 連結代碼放在這個標頭（不放網址，伺服器的紀錄裡不會留下） */
export const AWARD_TOKEN_HEADER = 'X-Award-Token';
