// 競賽表格（管理者、記錄組用，姓名用全名）：成績記錄表、檢錄名單、頒獎名單、各班參賽名單。
// 純函式：把名單、抽籤、成績、賽程整理成「一張一張的表」，畫面（列印／PDF／圖片）和 Excel（.csv）共用。
// 設計見 docs/results.md 的「列印與匯出」。
import { guessAudienceIds, hasAudience } from './blocks';
import { checkInCopiesOf } from './checkInCopies';
import {
  AWARD_OTHER,
  fieldRuleText,
  formatPoints,
  GRADES,
  type AwardPlacesConfig,
  type BigRelayColors,
  type BigRelayGrade,
  type ScoringRule,
} from './competition';
import { BIG_RELAY, CLASS_RELAY, DEFAULT_LANES, drawId, drawIdOfEntry, type DrawGender, fieldOrderNo, isTeamRelay, isWholeClassRelay } from './draw';
import { eventRosterMatch, itemsInTitle } from './eventRoster';
import {
  awardPlacesOfUnit,
  awards,
  baseRowsOf,
  displayMark,
  finalHasHeat,
  heatIdOf,
  isTeamItem,
  itemKind,
  capRanks,
  placeLimitOfUnit,
  rankRows,
  ruleFor,
  type UnitDef,
} from './results';
import {
  closeRaceKeys,
  compareToRecord,
  meetRecordKey,
  meetRecordLine,
  markWithUnit,
  nearRecord,
  RECORD_LABELS,
  recordResults,
  type MeetRecords,
  type NearLevel,
  type RecordNearConfig,
  type RecordResult,
} from './meetRecords';
// 循環引用（resultBoard 也引用本檔）：只在函式裡呼叫，載入時不會用到
import { championBoard, championTitle } from './resultBoard';
import { STATUS_LABELS, type ResultGender, type ResultRow, type ResultUnit, type Round } from './resultTypes';
import { compareEntries, RELAY_ITEM, type RosterEntry } from './roster';
import { checkInStart } from './schedule';
import { formatRange, minToTime } from './time';
import type { Day, ScheduleEvent, Venue } from './types';
import { checkInPlaceOf } from './venueInfo';

/** 產生表格需要的資料 */
export interface SheetInput {
  defs: UnitDef[];
  units: Record<string, ResultUnit>;
  entries: RosterEntry[];
  drawCodes: Record<string, string>;
  classesByGrade: Record<number, string[]>;
  events: ScheduleEvent[];
  days: Day[];
  venues: Venue[];
  rules: ScoringRule[];
  /** 頒獎名單取前幾名（settings.awardPlaces，見 awardPlacesOf）；沒有 = 跟積分規則的名次數一樣 */
  awardPlaces?: AwardPlacesConfig;
  /** 頒獎梯次手動指定（settings.awardSlots，見 awardSlotsOf）；沒有 = 全部自動 */
  awardSlots?: Record<string, string>;
  /** 大隊接力每班人數、各班顏色（settings.bigRelay，見 bigRelayOf）；沒有 = 都沒填 */
  bigRelay?: Record<number, BigRelayGrade>;
  /** 分隊接力（例 4×100 接力）各隊號碼背心顏色（settings.relayBibs，見 relayBibsOf）：抽籤格 id → 顏色 */
  relayBibs?: Record<string, string>;
  /** 大會名稱（settings.meetName，見 meetNameOf）；成績記錄表標題的開頭，沒有 = 不寫 */
  meetName?: string;
  /** 田賽記錄表自訂規則（settings.fieldRuleTexts，見 fieldRuleTextsOf） */
  fieldRuleTexts?: Record<string, string>;
  /** 抽籤每組幾道（settings.drawLanes，見 lanesOf）；徑賽記錄表至少印這麼多道 */
  lanes?: number;
  /** 大會紀錄（settings.meetRecords，見 meetRecordsOf；P10）：記錄表最下面印一行、頒獎名單標破紀錄 */
  meetRecords?: MeetRecords;
  /** 接近大會紀錄的標準（settings.recordNear，見 recordNearOf）；沒有 = 預設 1%、3% */
  recordNear?: RecordNearConfig;
}

/** Excel（.csv）用的平面表格 */
export interface FlatTable {
  header: string[];
  rows: string[][];
}

// ---- 選手 ----

export interface RowPeople {
  /** 個人項目的姓名（接力、大隊接力 null） */
  name: string | null;
  /** 接力隊員（依名額順序，不含候補） */
  members: string[];
}

/** 一列（名單 id 或班級）→ 選手：個人項目姓名；4×100 接力隊員；大隊接力沒有 */
export function peopleOf(def: Pick<UnitDef, 'item' | 'grade' | 'gender'>, entries: RosterEntry[]): (row: Pick<ResultRow, 'key' | 'classCode'>) => RowPeople {
  const byId = new Map(entries.map((e) => [e.id, e]));
  const members = new Map<string, string[]>();
  if (def.item === RELAY_ITEM) {
    for (const e of [...entries].sort((a, b) => a.slot - b.slot)) {
      if (e.reserve || e.item !== RELAY_ITEM || e.gender !== def.gender || e.grade !== def.grade) continue;
      members.set(e.classCode, [...(members.get(e.classCode) ?? []), e.name]);
    }
  }
  return (row) => {
    if (isWholeClassRelay(def.item)) return { name: null, members: [] };
    if (def.item === RELAY_ITEM) return { name: null, members: members.get(row.classCode) ?? [] };
    return { name: byId.get(row.key)?.name ?? null, members: [] };
  };
}

/** 接力隊的每一位隊員（含候補）：班級 → 依名額排列，slot 寫 1～4、候補1、候補2 */
function relayRunners(def: Pick<UnitDef, 'grade' | 'gender'>, entries: RosterEntry[]): Map<string, { slot: string; name: string }[]> {
  const out = new Map<string, { slot: string; name: string }[]>();
  for (const e of [...entries].sort((a, b) => a.slot - b.slot)) {
    if (e.item !== RELAY_ITEM || e.gender !== def.gender || e.grade !== def.grade) continue;
    const runner = { slot: e.reserve ? `候補${e.slot - 4}` : String(e.slot), name: e.name };
    out.set(e.classCode, [...(out.get(e.classCode) ?? []), runner]);
  }
  return out;
}

// ---- 賽程 ↔ 比賽單位 ----

interface EventUnitMatch {
  items: string[];
  grades: number[] | null;
  gender: '男' | '女' | null;
}

const gradeNumbers = (ev: ScheduleEvent): number[] => {
  const ids = hasAudience(ev) && ev.audienceIds.length ? ev.audienceIds : guessAudienceIds(ev.title || '');
  return [...new Set(ids.map((id) => GRADES.find((g) => g.label === id)?.n).filter((n): n is number => n !== undefined))].sort();
};

/** 賽程包含哪些比賽單位（個人、接力看 eventRosterMatch；大隊接力另外看標題） */
function eventUnitMatch(ev: ScheduleEvent, events: ScheduleEvent[]): EventUnitMatch | null {
  const t = ev.title || '';
  for (const item of [BIG_RELAY, CLASS_RELAY]) {
    if (t.includes(item) && !/親師|趣味|頒獎|典禮/.test(t)) {
      const grades = gradeNumbers(ev);
      return { items: [item], grades: grades.length ? grades : null, gender: null };
    }
  }
  const m = eventRosterMatch(ev, events);
  return m ? { items: m.items, grades: m.grades, gender: m.gender } : null;
}

/** 賽程是哪一輪：標題寫決賽／預賽；都沒寫時有預賽就算預賽（第一場） */
function eventRound(ev: ScheduleEvent, hasHeat: boolean): Round {
  const t = ev.title || '';
  if (/決賽/.test(t)) return 'final';
  if (/預賽/.test(t)) return 'heat';
  return hasHeat ? 'heat' : 'final';
}

const unitInMatch = (def: UnitDef, m: EventUnitMatch) =>
  m.items.includes(def.item) && (m.grades === null || m.grades.includes(def.grade)) && (m.gender === null || def.gender === '全' || def.gender === m.gender);

const hasHeatDef = (def: UnitDef, defs: UnitDef[]) =>
  defs.some((d) => d.round === 'heat' && d.grade === def.grade && d.item === def.item && d.gender === def.gender);

/** 賽程依比賽日順序、再依開始時間排序 */
function sortEvents(events: ScheduleEvent[], days: Day[]): ScheduleEvent[] {
  const dayOrder = new Map(days.map((d, i) => [d.id, i]));
  return [...events].sort((a, b) => (dayOrder.get(a.dateId) ?? 99) - (dayOrder.get(b.dateId) ?? 99) || a.startMin - b.startMin);
}

export interface EventInfo {
  eventId: string;
  /** 比賽日 id */
  dateId: string;
  title: string;
  /** 比賽日名稱，例 12/14 (一) 立定跳遠 */
  day: string;
  /** 08:00–08:30 */
  time: string;
  /** 檢錄開始時間（沒有提早檢錄時 null） */
  checkIn: string | null;
  /** 檢錄地點（沒有 = 空字串；見 shared/venueInfo.ts） */
  checkInPlace: string;
  venue: string;
  /** 檢錄名單要印給誰（一個一份，右上角標示；空陣列 = 印一份、不標；見 shared/checkInCopies.ts） */
  copies: string[];
}

function eventInfo(ev: ScheduleEvent, days: Day[], venues: Venue[]): EventInfo {
  return {
    eventId: ev.id,
    dateId: ev.dateId ?? '',
    title: ev.title || '未命名賽程',
    day: days.find((d) => d.id === ev.dateId)?.label ?? '',
    time: formatRange(ev.startMin, ev.endMin),
    checkIn: (ev.checkInOffsetMin || 0) > 0 ? minToTime(checkInStart(ev)) : null,
    checkInPlace: checkInPlaceOf(ev, venues),
    venue: (ev.venueIds || []).map((id) => venues.find((v) => v.id === id)?.name ?? id).join('、'),
    copies: checkInCopiesOf(ev),
  };
}

/** 比賽單位在賽程上的哪一場（有寫年級的賽程優先，其次依時間；找不到 null） */
export function scheduleEventOfUnit(def: UnitDef, input: Pick<SheetInput, 'defs' | 'events' | 'days'>): ScheduleEvent | null {
  const heat = hasHeatDef(def, input.defs);
  let fallback: ScheduleEvent | null = null;
  for (const ev of sortEvents(input.events, input.days)) {
    const m = eventUnitMatch(ev, input.events);
    if (!m || !unitInMatch(def, m) || eventRound(ev, heat) !== def.round) continue;
    if (m.grades !== null) return ev;
    fallback ??= ev;
  }
  return fallback;
}

/** 比賽單位的賽程資訊（成績記錄表、頒獎名單用） */
export function eventOfUnit(def: UnitDef, input: Pick<SheetInput, 'defs' | 'events' | 'days' | 'venues'>): EventInfo | null {
  const ev = scheduleEventOfUnit(def, input);
  return ev ? eventInfo(ev, input.days, input.venues) : null;
}

// ---- 成績記錄表 ----
// 紙本照學校的表格（標題開頭是大會名稱，例「107週年校慶運動會」）：
//   徑賽（60M、100M、4×100接力、大隊接力）：A4 橫式。一組（預賽）或一個決賽一個區塊，欄 = 道次，
//     列 = 姓名（班級＋姓名）、[決賽：預賽成績]、成績／決賽成績、名次、備註；一張放兩個區塊（同年級同項目的女生組、男生組放一起）。
//   田賽（立定跳遠、網球擲遠、壘球擲遠、跳遠）：A4 直式。標題下一行是規則（熱身試擲1次，正式比賽擲3次，取6名。）＋場地；
//     欄 = 編號｜班級｜參賽者姓名｜○成 ×敗 ×3（裁判只畫成功／失敗）｜成績（灰底，前幾名才量）｜名次｜備註。
//     跳遠照五、六年級紙本：參賽項目｜班級｜姓名｜編號｜第1～3次成績｜最佳成績（灰底）｜名次｜備註。
//   跳高：標題、規則、簽名同田賽；A4 橫式，一個高度一欄（表頭空白現場寫高度，每格三小格寫 ○ ×）＋最佳成績＋名次。

/** track：徑賽；field：田賽（三次試跳／試擲）；high：跳高（只寫最高高度） */
export type RecordSheetKind = 'track' | 'field' | 'high';

export interface RecordSheetRow {
  key: string;
  /** 道次（徑賽，分組時只寫道）或編號（田賽）；空白 = 現場再寫 */
  no: string;
  classCode: string;
  name: string | null;
  members: string[];
  /** 成績（選「填入成績」時才有） */
  mark: string;
  place: string;
  note: string;
}

export interface RecordSheetGroup {
  /** 第 1 組；不分組時 null */
  heat: number | null;
  rows: RecordSheetRow[];
}

/** 徑賽區塊的一欄（一道） */
export interface TrackLane {
  /** 道次；null = 還沒排定（現場寫） */
  lane: number | null;
  key: string;
  /** 空字串 = 空的道 */
  classCode: string;
  name: string | null;
  members: string[];
  /** 決賽：預賽成績（預賽沒有成績時空白） */
  heatMark: string;
  /** 決賽：預賽成績破／平大會紀錄（12/19 使用者：司令台要看得到）；都不是就不放 */
  heatRecord?: RecordResult;
  /** 對列接力：這班的顏色（settings.bigRelay 的 baton）；大隊接力：號碼背心顏色（bib）；沒填空字串；其他項目沒有 */
  color?: string;
  mark: string;
  place: string;
  note: string;
}

/** 徑賽記錄表的一個區塊：一組預賽，或一個決賽 */
export interface TrackBlock {
  unitId: string;
  /** 六年級男生組60公尺 預賽 第1組、六年級女生組60公尺 決賽 */
  title: string;
  /** 不含組別的標題：六年級男生組60公尺 預賽（同一張紙的區塊共用） */
  heading: string;
  gender: ResultGender;
  heat: number | null;
  /** 決賽有預賽：多一列「預賽成績」，成績列叫「決賽成績」 */
  withHeatMark: boolean;
  /** 對列接力：一班一欄（欄頭寫班級＋顏色，沒有「姓名」列；照學校紙本，一個年級一張） */
  byClass?: boolean;
  lanes: TrackLane[];
  event: EventInfo | null;
  /** 提醒（決賽名單還沒產生等） */
  note: string | null;
  /** 區塊最下面「大會紀錄：○○」（P10）；沒有 = null */
  meetRecord?: string | null;
}

export interface RecordSheet {
  unitId: string;
  /**
   * 紙本標題：田賽「107週年校慶運動會壘球擲遠競賽記錄表＿女童六年級組」；
   * 徑賽是整張的標題「107週年校慶運動會60公尺決賽記錄表」（同一張的區塊共用）
   */
  title: string;
  label: string;
  grade: number;
  item: string;
  kind: RecordSheetKind;
  /** 接力、大隊接力 */
  team: boolean;
  event: EventInfo | null;
  /** 田賽、跳高：規則＋場地（熱身試擲1次，正式比賽擲3次，取6名。＋全形空白＋甲場地）；徑賽空字串 */
  rules: string;
  count: number;
  /** 提醒（決賽名單還沒產生等） */
  note: string | null;
  groups: RecordSheetGroup[];
  /** 徑賽：一組（或一個決賽）一個區塊；其他空陣列（還不能印時也是空的） */
  blocks: TrackBlock[];
  /** 還不能印（有預賽的徑賽決賽：預賽還沒公布或決賽還沒排道次）；可以印 = null */
  blocked: RecordBlocked | null;
  /** 最下面一行「大會紀錄：○○」（P10）；沒有紀錄 = null */
  meetRecord: string | null;
}

/** 還不能印的決賽：區塊標題（六年級男生組60公尺 決賽）＋原因（預賽成績還沒公布） */
export interface RecordBlocked {
  title: string;
  reason: string;
}

/** 有預賽的決賽還不能印時，單一項目的提醒 */
export const FINAL_NOT_READY = '決賽名單要等預賽成績公布、排好道次後才能印。';

const laneOnly = (r: ResultRow) => (r.lane === null ? '' : String(r.lane));

const ITEM_FULL: Record<string, string> = {
  '60M': '60公尺',
  '100M': '100公尺',
  [RELAY_ITEM]: '4×100公尺接力',
};
/** 紙本上的項目名稱：60M → 60公尺 */
export const itemFullName = (item: string) => ITEM_FULL[item] ?? item;
const gradeLabel = (grade: number) => GRADES[grade - 1]?.label ?? `${grade}年級`;

/** 空的道（這一道沒有人） */
const emptyLane = (lane: number | null, i: number): TrackLane => ({
  lane,
  key: `empty-${lane ?? 'x'}-${i}`,
  classCode: '',
  name: null,
  members: [],
  heatMark: '',
  mark: '',
  place: '',
  note: '',
});

/**
 * 區塊的欄：第 1 道～第 max(最大道次, 每組道數) 道（沒人的道空白），沒有道次的接在後面（道次現場寫）。
 * 全部都沒有道次時（例如大隊接力還沒抽籤）依順序排、道次空白；整個區塊都是空的時印第 1～N 道。
 */
function laneColumns(rows: TrackLane[], minLanes: number): TrackLane[] {
  if (!rows.some((r) => r.lane !== null)) {
    const n = Math.max(rows.length, minLanes);
    if (rows.every((r) => !r.classCode)) return Array.from({ length: n }, (_, i) => emptyLane(i + 1, i));
    return [...rows, ...Array.from({ length: n - rows.length }, (_, i) => emptyLane(null, i))];
  }
  const byLane = new Map<number, TrackLane>();
  const extra: TrackLane[] = [];
  for (const r of rows) {
    if (r.lane !== null && !byLane.has(r.lane)) byLane.set(r.lane, r);
    else extra.push({ ...r, lane: null });
  }
  const max = Math.max(minLanes, ...byLane.keys());
  return [...Array.from({ length: max }, (_, i) => byLane.get(i + 1) ?? emptyLane(i + 1, i)), ...extra];
}

/**
 * 一個比賽單位的成績記錄表：
 *   起始內容同編輯畫面（存過的 → 決賽依預賽晉級者 → 名單）；徑賽依組分段、組內依道次；田賽依編號。
 *   filled = 填入已登錄的成績和名次。
 *   有預賽的徑賽決賽：預賽公布、決賽存好道次後才能印（blocked 寫原因，blocks 是空的）；能印時帶出預賽成績。
 *   groups 照樣列出名單（檢錄名單也用）。
 */
export function recordSheet(def: UnitDef, input: SheetInput, filled = false): RecordSheet {
  const classes = input.classesByGrade[def.grade] ?? [];
  const base = baseRowsOf(def, input.defs, input.units, input.entries, input.drawCodes, classes);
  const kind: RecordSheetKind = itemKind(def.item) === 'track' ? 'track' : def.item === '跳高' ? 'high' : 'field';
  const people = peopleOf(def, input.entries);
  const ranks = capRanks(rankRows(def.item, base.rows), placeLimitOfUnit(def, input.units[def.id] ?? null, input.rules, input.awardPlaces));
  const withHeat = finalHasHeat(def, input.defs);
  const savedFinal = withHeat ? input.units[def.id] : undefined;
  const fromHeat = withHeat && !savedFinal?.rows.length;
  const heatRows = new Map((withHeat ? (input.units[heatIdOf(def)]?.rows ?? []) : []).map((r) => [r.key, r]));
  const record = input.meetRecords?.[meetRecordKey(def)];
  const meetName = (input.meetName ?? '').trim();
  const event = eventOfUnit(def, input);

  const toRow = (r: ResultRow): RecordSheetRow => {
    const p = people(r);
    const status = r.status ? STATUS_LABELS[r.status] : '';
    const mark = filled ? (r.mark.trim() ? displayMark(def.item, r.mark) : '') : '';
    const place = filled && ranks[r.key]?.place ? String(ranks[r.key].place) : '';
    return {
      key: r.key,
      no: kind === 'track' ? (r.heat === null ? laneOnly(r) : String(r.lane ?? '')) : laneOnly(r),
      classCode: r.classCode,
      name: p.name,
      members: p.members,
      mark: kind === 'track' ? mark : mark || (filled ? status : ''),
      place,
      note: kind === 'track' && filled ? status : '',
    };
  };

  const note = base.note;
  const sorted = [...base.rows].sort((a, b) => {
    if (fromHeat) return 0; // 預賽名次的順序（檢錄名單用；記錄表要等決賽排好道次）
    const n = (x: number | null) => x ?? Infinity;
    return (
      n(a.heat) - n(b.heat) ||
      n(a.lane) - n(b.lane) ||
      a.classCode.localeCompare(b.classCode) ||
      a.key.localeCompare(b.key)
    );
  });
  const raw: { heat: number | null; rows: ResultRow[] }[] = [];
  for (const r of sorted) {
    const heat = kind === 'track' ? r.heat : null;
    const last = raw[raw.length - 1];
    if (last && last.heat === heat) last.rows.push(r);
    else raw.push({ heat, rows: [r] });
  }
  const groups: RecordSheetGroup[] = raw.map((g) => ({ heat: g.heat, rows: g.rows.map(toRow) }));

  const head = `${gradeLabel(def.grade)}${def.gender === '全' ? '' : `${def.gender}生組`}${itemFullName(def.item)}`;
  const round = def.round === 'heat' ? ' 預賽' : withHeat ? ' 決賽' : '';
  const reason = !withHeat
    ? null
    : input.units[heatIdOf(def)]?.status !== 'published'
      ? '預賽成績還沒公布'
      : !savedFinal?.rows.length || savedFinal.rows.some((r) => r.lane === null)
        ? '決賽道次還沒排'
        : null;
  const blocked: RecordBlocked | null = reason ? { title: `${head}${round}`, reason } : null;

  // 徑賽：一組一個區塊（沒有任何列時印一個空白區塊）；還不能印時沒有區塊
  const blocks: TrackBlock[] = [];
  if (kind === 'track' && !blocked) {
    const parts = raw.length ? raw : [{ heat: null, rows: [] as ResultRow[] }];
    const byClass = def.item === CLASS_RELAY;
    // 各班顏色（settings.bigRelay）：對列接力只有一個顏色（存在 baton）；大隊接力印號碼背心顏色（bib，沒填才用棒子顏色）
    const colors = isWholeClassRelay(def.item) ? input.bigRelay?.[def.grade]?.colors : undefined;
    // 分隊接力（4×100）：每一隊自己的背心顏色（settings.relayBibs，依抽籤格 id）
    const bibs = isTeamRelay(def.item) ? (input.relayBibs ?? {}) : undefined;
    const colorOf = (cls: string) => {
      const c = colors?.[cls];
      return (byClass ? c?.baton : c?.bib || c?.baton) ?? '';
    };
    parts.forEach((g, i) => {
      const lanes = g.rows.map((r) => {
        const h = heatRows.get(r.key);
        const heatRecord = h && !h.status ? compareToRecord(def.item, h.mark, record) : null;
        const lane: TrackLane = { ...toRow(r), lane: r.lane, heatMark: h?.mark.trim() ? displayMark(def.item, h.mark) : '', ...(heatRecord && { heatRecord }) };
        // 成績列的 key 是「班級-項目-性別」，抽籤格多一個「-1」
        if (bibs) {
          const bib = bibs[drawId(r.classCode, def.item, def.gender as DrawGender, 1)];
          return bib ? { ...lane, color: bib } : lane;
        }
        return colors ? { ...lane, color: colorOf(r.classCode) } : lane;
      });
      blocks.push({
        unitId: def.id,
        title: `${head}${round}${g.heat !== null ? ` 第${g.heat}組` : ''}`,
        heading: `${head}${round}`,
        gender: def.gender,
        heat: g.heat,
        withHeatMark: withHeat,
        ...(byClass && { byClass }),
        // 對列接力一班一欄，不補空的道
        lanes: byClass ? lanes : laneColumns(lanes, input.lanes ?? DEFAULT_LANES),
        event,
        note: i === 0 ? note : null,
        meetRecord: meetRecordLine(def.item, input.meetRecords?.[meetRecordKey(def)]),
      });
    });
  }

  const places = ruleFor(def, input.units[def.id] ?? null, input.rules).points.length;
  const stage = def.round === 'heat' ? '預賽' : withHeat ? '決賽' : '競賽';
  const genderGroup = def.gender === '女' ? '女童' : def.gender === '男' ? '男童' : '';
  return {
    unitId: def.id,
    title:
      kind === 'track'
        ? `${meetName}${itemFullName(def.item)}${stage}記錄表`
        : `${meetName}${def.item}項目競賽記錄表＿${genderGroup}${gradeLabel(def.grade)}組`,
    label: def.label,
    grade: def.grade,
    item: def.item,
    kind,
    team: isTeamItem(def.item),
    event,
    rules:
      kind === 'track'
        ? ''
        : [fieldRuleText(def.item, places, input.fieldRuleTexts), event?.venue].filter(Boolean).join('　'),
    count: groups.reduce((n, g) => n + g.rows.filter((r) => r.classCode).length, 0),
    note,
    groups,
    blocks,
    blocked,
    meetRecord: meetRecordLine(def.item, input.meetRecords?.[meetRecordKey(def)]),
  };
}

/** 還不能印的決賽 → 一行提醒「還不能印：六年級男生組60公尺 決賽（預賽成績還沒公布）、…」；都能印時 null */
export function blockedNotice(sheets: Pick<RecordSheet, 'blocked'>[]): string | null {
  const list = sheets.flatMap((s) => (s.blocked ? [`${s.blocked.title}（${s.blocked.reason}）`] : []));
  return list.length ? `還不能印：${list.join('、')}` : null;
}

/** 一個年級（或全部）的成績記錄表 */
export function recordSheets(input: SheetInput, grade: number | null, filled = false): RecordSheet[] {
  return input.defs.filter((d) => grade === null || d.grade === grade).map((d) => recordSheet(d, input, filled));
}

/**
 * 照比賽先後排，和檢錄名單同一個順序：比賽日 → 時間 → 同一筆賽程裡照標題寫的項目先後（itemOrder）→ 年級 → 女 → 男。
 * 沒有對到賽程的排最後。
 */
export function recordSheetsBySchedule(sheets: RecordSheet[], input: Pick<SheetInput, 'events' | 'days'>): RecordSheet[] {
  const order = new Map(sortEvents(input.events, input.days).map((ev, i) => [ev.id, { i, ev }]));
  return sheets
    .map((s, k) => {
      const at = s.event ? order.get(s.event.eventId) : undefined;
      return { s, k, at: at?.i ?? Number.MAX_SAFE_INTEGER, item: at ? itemOrder(at.ev, s.item) : 0 };
    })
    .sort((a, b) => a.at - b.at || a.item - b.item || a.k - b.k)
    .map((x) => x.s);
}

/** 田賽試跳／試擲欄的表頭（裁判只畫成功○、失敗×，不寫距離） */
export const TRIAL_HEAD = '○成 ×敗';

/** 跳遠記錄表的三次試跳欄（照學校紙本：每次寫距離，犯規畫 ×） */
export const JUMP_TRIAL_HEADS = ['第1次成績', '第2次成績', '第3次成績'];

/** 跳高記錄表的高度欄數：表頭空白，高度由裁判現場寫（使用者 12/3：各校、各年級高度不同，不預先印）；每格分三小格寫 ○ × */
export const HIGH_JUMP_COLS = 14;

/**
 * 田賽、跳高記錄表的欄位；徑賽區塊的列見 trackRowLabels。
 *   跳遠、跳高照學校紙本（參賽項目｜班級｜姓名｜編號｜…｜最佳成績｜名次）：跳遠三次試跳寫距離，跳高一個高度一欄（表頭空白，現場寫高度）；
 *   其他田賽（立定跳遠、擲遠）：○成 ×敗 三欄。
 */
export function recordColumns(sheet: Pick<RecordSheet, 'kind' | 'item'>): string[] {
  const lead = ['參賽項目', '班級', '姓名', '編號'];
  if (sheet.kind === 'high')
    return [...lead, ...Array<string>(HIGH_JUMP_COLS).fill(''), '最佳成績', '名次'];
  if (sheet.item === '跳遠') return [...lead, ...JUMP_TRIAL_HEADS, '最佳成績', '名次', '備註'];
  return ['編號', '班級', '參賽者姓名', TRIAL_HEAD, TRIAL_HEAD, TRIAL_HEAD, '成績', '名次', '備註'];
}

/** 徑賽區塊的列名（第一列「組別／道次」另外印） */
export function trackRowLabels(block: Pick<TrackBlock, 'withHeatMark' | 'byClass'>): string[] {
  return [...(block.byClass ? [] : ['姓名']), ...(block.withHeatMark ? ['預賽成績', '決賽成績'] : ['成績']), '名次', '備註'];
}

/** 徑賽一張紙最多幾組（照學校紙本：同一性別一張，最多四組） */
export const TRACK_BLOCKS_PER_PAGE = 4;

/** 列印的一張紙：徑賽同一性別一張、最多四組（橫式）；田賽、跳高一個項目一張（直式） */
export type RecordPage =
  | { kind: 'track'; key: string; title: string; heading: string; blocks: TrackBlock[] }
  | { kind: 'sheet'; key: string; sheet: RecordSheet };

const BLOCK_GENDER: Record<ResultGender, number> = { 女: 0, 男: 1, 全: 2 };

/**
 * 成績記錄表 → 一張一張的紙：
 *   徑賽依「年級＋標題」（同項目、同一輪）放在一起，女生組在前、男生組在後；
 *   女生、男生各自一張（不混在同一張），一張最多四組，超過接下一張；
 *   放在這一輪第一次出現的位置。田賽、跳高一個項目一張。還不能印的決賽（blocked）跳過。
 */
export function recordPages(sheets: RecordSheet[]): RecordPage[] {
  const slots: (RecordSheet | string)[] = [];
  const tracks = new Map<string, { title: string; blocks: TrackBlock[] }>();
  for (const s of sheets) {
    if (s.blocked) continue;
    if (s.kind !== 'track') {
      slots.push(s);
      continue;
    }
    const k = `${s.grade}|${s.title}`;
    const g = tracks.get(k);
    if (g) g.blocks.push(...s.blocks);
    else {
      tracks.set(k, { title: s.title, blocks: [...s.blocks] });
      slots.push(k);
    }
  }
  const out: RecordPage[] = [];
  for (const slot of slots) {
    if (typeof slot !== 'string') {
      out.push({ kind: 'sheet', key: slot.unitId, sheet: slot });
      continue;
    }
    const g = tracks.get(slot)!;
    const blocks = g.blocks
      .map((b, i) => ({ b, i }))
      .sort((x, y) => BLOCK_GENDER[x.b.gender] - BLOCK_GENDER[y.b.gender] || x.i - y.i)
      .map((x) => x.b);
    // 依性別（其實是同一個項目單位的標題）分開，每張最多四組
    const byHeading: TrackBlock[][] = [];
    for (const b of blocks) {
      const last = byHeading[byHeading.length - 1];
      if (last && last[0].heading === b.heading && last[0].gender === b.gender) last.push(b);
      else byHeading.push([b]);
    }
    for (const list of byHeading)
      for (let i = 0; i < list.length; i += TRACK_BLOCKS_PER_PAGE)
        out.push({
          kind: 'track',
          key: `${slot}|${list[0].heading}|${i}`,
          title: g.title,
          heading: list[0].heading,
          blocks: list.slice(i, i + TRACK_BLOCKS_PER_PAGE),
        });
  }
  return out;
}

const personText = (r: { name: string | null; members: string[] }) => r.name ?? r.members.join('、');

export function recordTable(sheets: RecordSheet[]): FlatTable {
  const rows: string[][] = [];
  for (const s of sheets) {
    if (s.blocked) continue;
    for (const g of s.groups) {
      for (const r of g.rows) {
        rows.push([s.label, g.heat === null ? '' : `第${g.heat}組`, r.no, r.classCode, personText(r), r.mark, r.place, r.note]);
      }
    }
  }
  return { header: ['項目', '分組', '道次／編號', '班級', '姓名／隊員', '成績', '名次', '備註'], rows };
}

// ---- 檢錄名單 ----

export interface CheckInRow {
  /** 成績列的 key（個人 = 名單 id，例 601-60M-男-1；隊 = 班級）：依班級排列時用 */
  key: string;
  /** 組-道（徑賽）或編號（田賽）；沒抽籤 = 空白 */
  code: string;
  classCode: string;
  /** 姓名（大隊接力、沒有名單的接力隊 null） */
  name: string | null;
  /** 接力棒次：1～4、候補1、候補2；其他項目 null */
  slot: string | null;
  /** 這一隊佔幾列（接力隊第一列 = 隊員數；同一隊後面的列 0；其他 1）：畫面用來合併組道、班級格 */
  span: number;
  /** 大隊接力：這班的棒子／號碼衣顏色；其他項目 null */
  colors: BigRelayColors | null;
  /** 4×100 接力：這一隊的號碼背心顏色（settings.relayBibs；沒填空字串）；其他項目沒有 */
  bib?: string;
  /** 有預賽的決賽：預賽成績（加單位；賽程細節的組別道次顯示，12/19 使用者）；沒有就不放 */
  heatMark?: string;
  /** 預賽成績破／平大會紀錄；都不是就不放 */
  heatRecord?: RecordResult;
}

export interface CheckInGroup {
  /** 六男 60M 預賽 第1組 */
  label: string;
  /** 比賽單位名稱（六男 60M 預賽）：同一單位的各組合併（依班級排列）時用 */
  unit: string;
  /** 第幾組（不分組、依班級合併後 null） */
  heat: number | null;
  /** 組-道或編號 */
  codeLabel: string;
  /** 4×100 接力：一位隊員一列，多「棒次」欄 */
  relay: boolean;
  rows: CheckInRow[];
  /** 人數（接力 = 隊數） */
  count: number;
  note: string | null;
  /** 大隊接力：每班應到幾人（沒填 null）；其他項目 null */
  expected: number | null;
}

/** 班級格裡的一行：組-道（或編號）＋姓名；接力是棒次＋姓名 */
export interface CheckInLine {
  /** 成績列的 key（同 CheckInRow.key）：班級格裡依名額排 */
  key: string;
  /** 組-道或編號（接力是整隊的組道）；沒抽籤 = 空白 */
  code: string;
  /** 接力棒次：1～4、候補1、候補2；其他項目 null */
  slot: string | null;
  /** 姓名（大隊接力、沒有名單的接力隊 null） */
  name: string | null;
}

/** 紙本的一個班級格（一班一個「報到」勾選） */
export interface CheckInClassCell {
  classCode: string;
  /** 這個班在這個項目的選手（沒有人報名 = 空，紙本印「未報名」） */
  lines: CheckInLine[];
  /** 大隊接力：棒子／號碼衣顏色（沒填是空字串）；其他項目 null */
  colors: BigRelayColors | null;
  /** 4×100 接力：這一隊的號碼背心顏色（沒填空字串）；其他項目沒有 */
  bib?: string;
}

/** 紙本的一個區塊（一個年級＋性別）：班級格排成格子，上排 601～605、下排 606～610 */
export interface CheckInBlock {
  /** 六年級 男（一個賽程有多個項目時加項目，例：六年級 男 60M） */
  label: string;
  /** 組-道或編號 */
  codeLabel: string;
  /** 4×100 接力（一位隊員一行，寫棒次） */
  relay: boolean;
  /** 大隊接力（沒有姓名：每班寫組-道、棒子／號碼衣顏色、應到／實到人數） */
  bigRelay: boolean;
  /** 大隊接力每班應到幾人（settings.bigRelay 的人數；沒填 null） */
  expected: number | null;
  /** 對列接力：顏色只有一個（不分棒子、號碼衣） */
  oneColor?: boolean;
  /** 決賽名單還沒產生等提醒（有提醒時沒有班級格） */
  note: string | null;
  cells: CheckInClassCell[];
  /** 人數（接力 = 隊數） */
  count: number;
  /** 個人徑賽、抽好組道的接力／大隊接力：可以改印成「依組道」的分組名單 */
  byHeat: boolean;
  /** 這一區塊的各組名單（依組道印時用；組內依道次） */
  groups: CheckInGroup[];
}

export interface CheckInSheet extends EventInfo {
  /** 分組的平面名單（Excel 用） */
  groups: CheckInGroup[];
  /** 這筆賽程包含哪些比賽單位（印「成績記錄表樣式」的檢錄單用） */
  unitIds: string[];
  /** 紙本：一個年級＋性別一個區塊，一班一格 */
  blocks: CheckInBlock[];
  count: number;
  /** 包含哪些年級（後台挑選要印的檢錄名單用） */
  grades: number[];
}

/** 班級格一排幾格：排成 2 排（超過 12 班 3 排），例：10 班 → 一排 5 格 */
export function checkInGridColumns(cells: number): number {
  if (cells <= 0) return 1;
  const rows = cells > 12 ? 3 : Math.min(2, cells);
  return Math.ceil(cells / rows);
}

/** 檢錄名單區塊順序：年級由小到大，同年級女生在前（二女、二男、三女、三男；照裁判編制） */
const GENDER_ORDER: Record<ResultGender, number> = { 女: 0, 男: 1, 全: 2 };

/**
 * 一筆賽程有好幾個項目時（例「100M + 60M 徑賽決賽」）照標題寫的先後跑：先跑完全部年級的 100M（每個年級女再男），再換 60M
 * （12/7 使用者：跟賽程一樣）。司令台道次介紹、檢錄名單都照這個順序。標題沒寫到的項目排最後。
 */
function itemOrder(ev: ScheduleEvent, item: string): number {
  const i = (ev.title || '').indexOf(item);
  return i < 0 ? Number.MAX_SAFE_INTEGER : i;
}

/** 依 key 排（穩定排序：同一隊的隊員維持棒次順序） */
const byKey = <T extends { key: string }>(list: T[]): T[] => [...list].sort((a, b) => a.key.localeCompare(b.key));

/** 檢錄名單怎麼排：依組道（第 1 組 1-1、1-2…）或依班級（601 王○○ 1-1、601 許○○ 5-2…） */
export type CheckInOrder = 'heat' | 'class';

/**
 * 依班級排列：同一個比賽單位的各組合併成一份，依班級、名額排（接力隊員維持棒次順序）。
 * 依組道時用原本的 groups（一組一份，組內依道次）。
 */
export function checkInGroupsByClass(groups: CheckInGroup[]): CheckInGroup[] {
  const out: CheckInGroup[] = [];
  for (const g of groups) {
    const last = out[out.length - 1];
    if (last && last.unit === g.unit) {
      last.rows.push(...g.rows);
      last.count += g.count;
      last.note = last.note ?? g.note;
    } else out.push({ ...g, label: g.unit, heat: null, rows: [...g.rows] });
  }
  return out.map((g) => ({ ...g, rows: [...g.rows].sort((a, b) => a.classCode.localeCompare(b.classCode) || a.key.localeCompare(b.key)) }));
}

/**
 * 檢錄名單：每筆有名單的賽程一份，依性別 → 年級 → 項目 → 組。
 * 名單同成績記錄表（決賽依預賽晉級者，還沒有時提醒）。dayIds 限定比賽日；grade 限定年級。
 */
export function checkInSheets(input: SheetInput, opts: { dayIds?: string[] | null; grade?: number | null } = {}): CheckInSheet[] {
  const out: CheckInSheet[] = [];
  const dayIds = opts.dayIds ? new Set(opts.dayIds) : null;
  for (const ev of sortEvents(input.events, input.days)) {
    if (dayIds && !dayIds.has(ev.dateId)) continue;
    const m = eventUnitMatch(ev, input.events);
    if (!m) continue;
    const defs = input.defs
      .filter((d) => unitInMatch(d, m) && (opts.grade == null || d.grade === opts.grade) && eventRound(ev, hasHeatDef(d, input.defs)) === d.round)
      .sort((a, b) => itemOrder(ev, a.item) - itemOrder(ev, b.item) || a.grade - b.grade || GENDER_ORDER[a.gender] - GENDER_ORDER[b.gender]);
    if (defs.length === 0) continue;
    const groups: CheckInGroup[] = [];
    const blocks: CheckInBlock[] = [];
    const manyItems = new Set(defs.map((d) => d.item)).size > 1;
    for (const def of defs) {
      const gender = def.gender === '全' ? '' : ` ${def.gender}`;
      const blockLabel = `${GRADES[def.grade - 1]?.label ?? `${def.grade}年級`}${gender}${manyItems ? ` ${def.item}` : ''}`;
      const codeLabel = itemKind(def.item) === 'track' ? '組-道' : '編號';
      // 大隊接力、對列接力（全班參加）：一班一格，寫顏色、應到／實到人數；顏色、人數都在 settings.bigRelay（依年級）
      const bigRelay = isWholeClassRelay(def.item);
      const oneColor = def.item === CLASS_RELAY;
      const relaySet = bigRelay ? input.bigRelay?.[def.grade] : undefined;
      const expected = relaySet?.count ?? null;
      const colorsOf = (cls: string): BigRelayColors | null => (bigRelay ? (relaySet?.colors[cls] ?? { baton: '', bib: '' }) : null);
      // 4×100 接力：每一隊的號碼背心顏色（settings.relayBibs，依抽籤格 id）
      const bibOf = (cls: string): { bib?: string } =>
        isTeamRelay(def.item) ? { bib: (input.relayBibs ?? {})[drawId(cls, def.item, def.gender as DrawGender, 1)] ?? '' } : {};
      const sheet = recordSheet(def, input);
      const track = sheet.kind === 'track';
      const relay = def.item === RELAY_ITEM;
      const runners = relay ? relayRunners(def, input.entries) : null;
      const blank = sheet.groups.every((g) => g.rows.every((r) => !r.classCode));
      if (blank) {
        const note = '預賽成績公布後才有決賽名單。';
        const group: CheckInGroup = { label: def.label, unit: def.label, heat: null, codeLabel, relay, rows: [], count: 0, note, expected };
        groups.push(group);
        blocks.push({ label: blockLabel, codeLabel, relay, bigRelay, oneColor, expected, note, cells: [], count: 0, byHeat: false, groups: [group] });
        continue;
      }
      // 班級格：這個年級的全部班級（沒有人報名的也列）；名單上有、班級設定沒有的接在後面
      const cells = new Map<string, CheckInLine[]>((input.classesByGrade[def.grade] ?? []).map((c) => [c, []]));
      let blockCount = 0;
      const blockGroups: CheckInGroup[] = [];
      const record = input.meetRecords?.[meetRecordKey(def)];
      const heatMarks = new Map(
        (finalHasHeat(def, input.defs) ? (input.units[heatIdOf(def)]?.rows ?? []) : [])
          .filter((r) => r.mark.trim())
          .map((r) => {
            const rec = r.status ? null : compareToRecord(def.item, r.mark, record);
            return [r.key, { heatMark: markWithUnit(def.item, r.mark.trim()), ...(rec && { heatRecord: rec }) }] as const;
          }),
      );
      for (const g of sheet.groups) {
        const rows: CheckInRow[] = [];
        for (const r of g.rows) {
          // 對列接力不抽籤：道次只是班級順序，不印
          const code = def.item === CLASS_RELAY ? '' : track && g.heat !== null && r.no ? `${g.heat}-${r.no}` : r.no;
          const team = runners?.get(r.classCode) ?? [];
          const colors = colorsOf(r.classCode);
          const key = r.key;
          const hm = heatMarks.get(key) ?? {};
          const bib = bibOf(r.classCode);
          if (team.length === 0) rows.push({ key, code, classCode: r.classCode, name: r.name, slot: null, span: 1, colors, ...bib, ...hm });
          else team.forEach((m, i) => rows.push({ key, code, classCode: r.classCode, name: m.name, slot: m.slot, span: i === 0 ? team.length : 0, colors, ...bib, ...(i === 0 ? hm : {}) }));
          const lines = cells.get(r.classCode) ?? [];
          if (team.length === 0) lines.push({ key, code, slot: null, name: r.name });
          else lines.push(...team.map((m) => ({ key, code, slot: m.slot, name: m.name })));
          cells.set(r.classCode, lines);
          blockCount++;
        }
        blockGroups.push({
          label: g.heat === null ? def.label : `${def.label} 第${g.heat}組`,
          unit: def.label,
          heat: g.heat,
          codeLabel: track ? '組-道' : '編號',
          relay,
          rows,
          count: g.rows.length,
          note: null,
          expected,
        });
      }
      groups.push(...blockGroups);
      blocks.push({
        label: blockLabel,
        codeLabel,
        relay,
        bigRelay,
        oneColor,
        expected,
        note: null,
        // 班級格裡依名額排（601 王○○ 5-2、601 許○○ 1-1 → 名額 1 在前）
        cells: [...cells].map(([classCode, lines]) => ({ classCode, lines: byKey(lines), colors: colorsOf(classCode), ...bibOf(classCode) })),
        count: blockCount,
        // 接力、大隊接力抽好組道後也依組道印（12/21 使用者：檢錄單照組別排、要有號碼衣顏色）；對列接力不抽籤，只有班級格
        byHeat: track && !oneColor && (!(relay || bigRelay) || blockGroups.some((g) => g.rows.some((r) => r.code))),
        groups: blockGroups,
      });
    }
    out.push({
      ...eventInfo(ev, input.days, input.venues),
      groups,
      blocks,
      count: groups.reduce((n, g) => n + g.count, 0),
      grades: [...new Set(defs.map((d) => d.grade))].sort((a, b) => a - b),
      unitIds: defs.map((d) => d.id),
    });
  }
  return out;
}

export function checkInTable(sheets: CheckInSheet[], order: CheckInOrder = 'heat'): FlatTable {
  const rows: string[][] = [];
  for (const s of sheets) {
    for (const g of order === 'class' ? checkInGroupsByClass(s.groups) : s.groups) {
      const head = [s.day, s.time, s.checkIn ?? '', s.title, s.venue, g.label];
      if (g.rows.length === 0) rows.push([...head, '', '', '', g.note ?? '', '', '', '', '', '']);
      for (const r of g.rows) {
        // 大隊接力一班一列：顏色、應到人數，實到人數現場寫
        const relay = r.colors ? [r.colors.baton, r.colors.bib, g.expected === null ? '' : String(g.expected), ''] : ['', r.bib ?? '', '', ''];
        rows.push([...head, r.code, r.classCode, r.slot ?? '', r.name ?? '', ...relay, '']);
      }
    }
  }
  return { header: ['日期', '時間', '檢錄', '賽程', '場地', '分組', '組道／編號', '班級', '棒次', '姓名', '棒子顏色', '號碼衣顏色', '應到', '實到', '報到'], rows };
}

// ---- 頒獎名單 ----

export interface AwardRow {
  /** 成績列的 key（頒獎進度記缺席用；獎狀名單連結不送） */
  key?: string;
  place: number;
  classCode: string;
  name: string | null;
  members: string[];
  mark: string;
  points: number;
  /** 破大會紀錄、平大會紀錄（P10） */
  record?: RecordResult;
  /** 逼近、接近大會紀錄（11/29） */
  near?: NearLevel;
  /** 激戰：和前後名次差距很小（11/29） */
  close?: boolean;
}

export interface AwardUnit {
  unitId: string;
  label: string;
  published: boolean;
  rows: AwardRow[];
  /** 「大會紀錄：9.8 秒（保持人）」；沒有紀錄 = null */
  recordLine?: string | null;
}

export interface AwardBatch {
  /** 頒獎梯次的賽程；null = 其他（沒有對到頒獎梯次） */
  event: EventInfo | null;
  title: string;
  units: AwardUnit[];
}

const TRACK_FIELD: Record<string, string[]> = {
  徑賽: ['60M', '100M', RELAY_ITEM],
  田賽: ['立定跳遠', '網球擲遠', '壘球擲遠', '跳高', '跳遠'],
};

/** 頒獎梯次包含哪些單位：標題的項目（沒寫時看「徑賽／田賽」，都沒有 = 這些年級全部）＋受眾年級＋標題性別 */
function awardMatch(ev: ScheduleEvent): { items: string[] | null; grades: number[]; gender: '男' | '女' | null; specific: boolean } | null {
  const t = (ev.title || '').replace(/\s/g, '');
  let items: string[] | null = itemsInTitle(t);
  if (t.includes(BIG_RELAY)) items.push(BIG_RELAY);
  if (t.includes(CLASS_RELAY)) items.push(CLASS_RELAY);
  for (const [k, list] of Object.entries(TRACK_FIELD)) if (t.includes(k) && items.length === 0) items = [...list];
  const specific = items.length > 0;
  if (!specific) items = null;
  const grades = gradeNumbers(ev);
  const gender = /女子|女生|女組/.test(t) && !/男/.test(t) ? '女' : /男子|男生|男組/.test(t) && !/女/.test(t) ? '男' : null;
  if (!specific && grades.length === 0) return null;
  return { items, grades, gender, specific };
}

/** 標題有「頒獎」的賽程（依日期、時間） */
const ceremonyEvents = (input: Pick<SheetInput, 'events' | 'days'>): ScheduleEvent[] =>
  sortEvents(
    input.events.filter((ev) => (ev.title || '').includes('頒獎')),
    input.days,
  );

/** 頒獎梯次的選項（給管理者手動指定用） */
export function awardCeremonies(input: Pick<SheetInput, 'events' | 'days' | 'venues'>): EventInfo[] {
  return ceremonyEvents(input).map((ev) => eventInfo(ev, input.days, input.venues));
}

export interface AwardSlot {
  /** 實際放在哪個頒獎梯次（null = 其他） */
  eventId: string | null;
  /** 自動對到的梯次（null = 其他） */
  autoId: string | null;
  /** 管理者手動指定（且仍有效） */
  manual: boolean;
}

/**
 * 決賽單位 → 頒獎梯次：
 *   管理者手動指定（settings.awardSlots）優先；指定的賽程已刪掉時改回自動。
 *   自動：寫了項目的梯次優先，其次依時間；都沒對到 = 其他。
 */
export function awardSlotResolver(input: Pick<SheetInput, 'events' | 'days' | 'awardSlots'>): (def: UnitDef) => AwardSlot {
  const ceremonies = ceremonyEvents(input)
    .map((ev) => ({ ev, m: awardMatch(ev) }))
    .filter((x): x is { ev: ScheduleEvent; m: NonNullable<ReturnType<typeof awardMatch>> } => x.m !== null);
  const ordered = [...ceremonies.filter((c) => c.m.specific), ...ceremonies.filter((c) => !c.m.specific)];
  const ids = new Set(ceremonyEvents(input).map((ev) => ev.id));
  const manual = input.awardSlots ?? {};
  return (def) => {
    const hit = ordered.find(
      ({ m }) =>
        (m.items === null || m.items.includes(def.item)) &&
        (m.grades.length === 0 || m.grades.includes(def.grade)) &&
        (m.gender === null || def.gender === '全' || def.gender === m.gender),
    );
    const autoId = hit?.ev.id ?? null;
    const pick = manual[def.id];
    if (pick === AWARD_OTHER) return { eventId: null, autoId, manual: true };
    if (pick && ids.has(pick)) return { eventId: pick, autoId, manual: true };
    return { eventId: autoId, autoId, manual: false };
  };
}

/**
 * 頒獎名單：決賽單位（已公布的列出 1～頒獎名單取的名次數（awardPlacesOfUnit，預設 = 積分規則名次數）；還沒公布的列「成績還沒公布」），
 * 依標題有「頒獎」的賽程分梯次（見 awardSlotResolver：手動指定優先，其次自動對）；沒對到的放「其他」。
 */
export function awardBatches(input: SheetInput, opts: { grade?: number | null } = {}): AwardBatch[] {
  const finals = input.defs.filter((d) => d.round === 'final' && (opts.grade == null || d.grade === opts.grade));
  const ceremonies = ceremonyEvents(input);
  const slotOf = awardSlotResolver(input);

  const unitOf = (def: UnitDef): AwardUnit => {
    const unit = input.units[def.id];
    const published = unit?.status === 'published';
    const people = peopleOf(def, input.entries);
    const meetRecord = input.meetRecords?.[meetRecordKey(def)];
    const records = published ? recordResults(def.item, unit.rows, meetRecord) : {};
    const list = published ? awards(def, unit, input.rules, awardPlacesOfUnit(def, unit, input.rules, input.awardPlaces)) : [];
    const close = closeRaceKeys(def.item, list.map((a) => ({ key: a.rowKey, mark: a.mark, place: a.place })));
    return {
      unitId: def.id,
      label: def.label,
      published,
      recordLine: meetRecordLine(def.item, meetRecord),
      rows: list.map((a) => {
        const p = people({ key: a.rowKey, classCode: a.classCode });
        const record = records[a.rowKey];
        const near = record ? null : nearRecord(def.item, a.mark, meetRecord, input.recordNear);
        return {
          key: a.rowKey,
          place: a.place,
          classCode: a.classCode,
          name: p.name,
          members: p.members,
          mark: a.mark,
          points: a.points,
          ...(record ? { record } : {}),
          ...(near ? { near } : {}),
          ...(close.has(a.rowKey) ? { close: true } : {}),
        };
      }),
    };
  };

  const byEvent = new Map<string, AwardUnit[]>();
  const other: AwardUnit[] = [];
  const put = (id: string | null, u: AwardUnit) => {
    if (id) byEvent.set(id, [...(byEvent.get(id) ?? []), u]);
    else other.push(u);
  };
  for (const def of finals) put(slotOf(def).eventId, unitOf(def));
  // 田徑總錦標（使用者 12/15）：每個年級一項，放在最後一個頒獎梯次的最後面（可以手動指定梯次，同其他項目）
  const ids = new Set(ceremonies.map((ev) => ev.id));
  const lastId = ceremonies.at(-1)?.id ?? null;
  for (const u of championUnits(input, finals)) {
    const pick = input.awardSlots?.[u.unitId];
    put(pick === AWARD_OTHER ? null : pick && ids.has(pick) ? pick : lastId, u);
  }
  const out: AwardBatch[] = [];
  for (const ev of ceremonies) {
    const units = byEvent.get(ev.id);
    if (!units) continue;
    const info = eventInfo(ev, input.days, input.venues);
    out.push({ event: info, title: info.title, units });
  }
  if (other.length) out.push({ event: null, title: '其他', units: other });
  return out;
}

/** 田徑總錦標的頒獎項目 id（不是比賽單位，頒獎進度照樣用這個 id 記） */
export const championUnitId = (grade: number) => `champion-${grade}`;
export const CHAMPION_LABEL = '田徑總錦標';

/**
 * 各年級的田徑總錦標：直接用成績公告的「總錦標」（championBoard，同一份計算），只是放進頒獎流程。
 * 這個年級的決賽全部公布後才算公布（published），之前顯示「成績還沒公布」，避免唱到還沒算完的名次。
 * 每一列：名次、班級、name = 冠軍／亞軍…、mark = 積分。
 */
function championUnits(input: SheetInput, finals: UnitDef[]): AwardUnit[] {
  const grades = [...new Set(finals.map((d) => d.grade))].sort((a, b) => a - b);
  const units = Object.values(input.units);
  return grades.map((grade) => {
    const board = championBoard(grade, input.defs, units, input.rules, input.classesByGrade[grade] ?? []);
    const published = board.total > 0 && board.published === board.total;
    return {
      unitId: championUnitId(grade),
      label: `${gradeLabel(grade)} ${CHAMPION_LABEL}`,
      published,
      rows: published
        ? board.ranking.flatMap((c) => {
            const title = championTitle(c);
            return title ? [{ key: `${championUnitId(grade)}-${c.classCode}`, place: c.rank, classCode: c.classCode, name: title, members: [], mark: `${formatPoints(c.points)} 分`, points: 0 }] : [];
          })
        : [],
    };
  });
}

export function awardTable(batches: AwardBatch[]): FlatTable {
  const rows: string[][] = [];
  for (const b of batches) {
    const when = b.event ? `${b.event.day} ${b.event.time}` : '';
    for (const u of b.units) {
      if (!u.published) rows.push([b.title, when, u.label, '', '', '成績還沒公布', '', '']);
      for (const r of u.rows) rows.push([b.title, when, u.label, String(r.place), r.classCode, personText(r), r.record ? `${r.mark}（${RECORD_LABELS[r.record]}）` : r.mark, r.points > 0 ? formatPoints(r.points) : '—']);
    }
  }
  return { header: ['頒獎梯次', '時間', '項目', '名次', '班級', '姓名／隊員', '成績', '得分'], rows };
}

// ---- 頒獎點名卡 ----

/**
 * 頒獎點名卡（12/21 使用者）：一個已公布的決賽項目一張小卡（A4 切 4 張），大字「○年級」＋項目，下面第 1～N 名的班級、姓名。
 * 老師點完名把卡交給第 1 名，帶到司令台後台；後台照卡再點一次。接力（4×100、大隊接力、對列接力）只寫班級。
 */
export interface AwardCard {
  unitId: string;
  grade: number;
  /** 六年級 */
  gradeLabel: string;
  /** 女生組 立定跳遠、大隊接力 */
  itemLabel: string;
  rows: { place: number; classCode: string; name: string | null }[];
  /** 頒獎梯次（印在卡片最下面，小字）；沒有對到頒獎梯次 = 空字串 */
  batch: string;
  /** 梯次的日期時間（沒有 = 空字串） */
  when: string;
}

/** 頒獎點名卡：只有已公布的決賽；依年級 → 賽程順序 → 同一筆賽程照標題項目、女生在前 */
export function awardCards(input: SheetInput, opts: { grade?: number | null } = {}): AwardCard[] {
  const batches = awardBatches(input, opts);
  const defs = new Map(input.defs.map((d) => [d.id, d]));
  const order = new Map(sortEvents(input.events, input.days).map((ev, i) => [ev.id, i]));
  const cards: { card: AwardCard; ev: number; item: number; gender: number }[] = [];
  for (const b of batches) {
    for (const u of b.units) {
      const def = defs.get(u.unitId);
      if (!def || !u.published || u.rows.length === 0) continue;
      const ev = scheduleEventOfUnit(def, input);
      const team = isTeamRelay(def.item) || isWholeClassRelay(def.item);
      const gender = def.gender === '全' ? '' : `${def.gender}生組 `;
      cards.push({
        card: {
          unitId: u.unitId,
          grade: def.grade,
          gradeLabel: gradeLabel(def.grade),
          // 4×100 接力寫短名（卡片窄，「4×100公尺接力」會斷行）
          itemLabel: `${gender}${isTeamRelay(def.item) ? def.item : itemFullName(def.item)}`,
          rows: u.rows.map((r) => ({ place: r.place, classCode: r.classCode, name: team ? null : r.name })),
          batch: b.event ? b.title : '',
          when: b.event ? `${b.event.day} ${b.event.time}`.trim() : '',
        },
        ev: ev ? (order.get(ev.id) ?? Number.MAX_SAFE_INTEGER) : Number.MAX_SAFE_INTEGER,
        item: ev ? itemOrder(ev, def.item) : 0,
        gender: GENDER_ORDER[def.gender],
      });
    }
  }
  return cards
    .sort((a, b) => a.card.grade - b.card.grade || a.ev - b.ev || a.item - b.item || a.gender - b.gender)
    .map((c) => c.card);
}

/** 一張 A4 幾張點名卡（2×2） */
export const AWARD_CARDS_PER_PAGE = 4;

/** 每 4 張卡一頁 */
export function awardCardPages(cards: AwardCard[]): AwardCard[][] {
  const pages: AwardCard[][] = [];
  for (let i = 0; i < cards.length; i += AWARD_CARDS_PER_PAGE) pages.push(cards.slice(i, i + AWARD_CARDS_PER_PAGE));
  return pages;
}

export function awardCardTable(cards: AwardCard[]): FlatTable {
  const rows = cards.flatMap((c) => c.rows.map((r) => [c.gradeLabel, c.itemLabel, String(r.place), r.classCode, r.name ?? '', c.batch, c.when]));
  return { header: ['年級', '項目', '名次', '班級', '姓名', '頒獎梯次', '時間'], rows };
}

// ---- 各班參賽名單 ----

export interface ClassRosterRow {
  classCode: string;
  item: string;
  gender: string;
  /** 1、2；接力候補寫「候補1」 */
  slot: string;
  seat: string;
  name: string;
  /** 第1組第5道寫成 1-5；田賽「編號 7」；沒抽籤空白 */
  code: string;
}

export interface ClassRoster {
  classCode: string;
  rows: ClassRosterRow[];
}

/** 各班參賽名單：班級 → 項目 → 性別 → 名額；grade 限定年級 */
export function classRosters(input: Pick<SheetInput, 'entries' | 'drawCodes'>, grade: number | null = null): ClassRoster[] {
  const out: ClassRoster[] = [];
  for (const e of [...input.entries].filter((x) => grade === null || x.grade === grade).sort(compareEntries)) {
    const id = drawIdOfEntry(e);
    const no = e.reserve ? null : fieldOrderNo(e);
    const row: ClassRosterRow = {
      classCode: e.classCode,
      item: e.item,
      gender: e.gender,
      slot: e.reserve ? `候補${e.slot - 4}` : String(e.slot),
      seat: e.seat ?? '',
      name: e.name,
      code: no !== null ? `編號 ${no}` : id && !e.reserve ? (input.drawCodes[id] ?? '') : '',
    };
    const last = out[out.length - 1];
    if (last && last.classCode === e.classCode) last.rows.push(row);
    else out.push({ classCode: e.classCode, rows: [row] });
  }
  return out;
}

export function classRosterTable(rosters: ClassRoster[]): FlatTable {
  return {
    header: ['班級', '項目', '性別', '名額', '座號', '姓名', '組道／編號'],
    rows: rosters.flatMap((c) => c.rows.map((r) => [r.classCode, r.item, r.gender, r.slot, r.seat, r.name, r.code])),
  };
}
