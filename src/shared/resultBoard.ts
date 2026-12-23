// 成績公告與總錦標（年級畫面的「成績」「總錦標」）：只看已公布的單位。純函式，前端與測試共用。
import { GRADES, gradeOfClass, tiedPoints, type AwardPlacesConfig, type ScoringRule } from './competition';
import { isWholeClassRelay } from './draw';
import { awardPlacesOfUnit, capRanks, classPoints, compareRows, displayMark, placeLimitOfUnit, qualifiers, rankClasses, rankRows, ruleFor, sortByRank, tieCounts, type ClassRank, type UnitDef } from './results';
import { DEFAULT_QUALIFY_N, parseUnitId, STATUS_LABELS, type ResultRow, type ResultUnit } from './resultTypes';
import { scheduleEventOfUnit } from './sheets';
import { closeRaceKeys, nearRecord, recordResults, type MeetRecord, type NearLevel, type RecordNearConfig, type RecordResult } from './meetRecords';
import type { Day, ScheduleEvent } from './types';

/** 年級畫面的三種模式：賽程、成績公告、總錦標 */
export type GradeMode = 'schedule' | 'results' | 'champion';

export const GRADE_MODES: { id: GradeMode; label: string }[] = [
  { id: 'schedule', label: '賽程' },
  { id: 'results', label: '成績' },
  { id: 'champion', label: '總錦標' },
];

/** 網址 ?view= 的值 → 模式（看不懂回傳 null） */
export function parseGradeMode(v: string | null | undefined): GradeMode | null {
  return v === 'results' || v === 'champion' || v === 'schedule' ? v : null;
}

const gradeChar = (grade: number) => GRADES.find((g) => g.n === grade)?.label[0] ?? String(grade);

/**
 * 比賽單位定義：名單、賽程算出來的 defs，加上 defs 裡沒有的單位（名單或賽程後來改了，已公布的成績還是要看得到）。
 * 補上的決賽：同一年級、項目、性別有預賽時標「決賽」。
 */
export function boardDefs(defs: UnitDef[], units: ResultUnit[]): UnitDef[] {
  const out = [...defs];
  const ids = new Set(defs.map((d) => d.id));
  const allIds = new Set([...ids, ...units.map((u) => u.id)]);
  for (const u of units) {
    if (ids.has(u.id)) continue;
    const p = parseUnitId(u.id);
    if (!p) continue;
    const base = isWholeClassRelay(p.item) ? `${gradeChar(p.grade)}年級 ${p.item}` : `${gradeChar(p.grade)}${p.gender} ${p.item}`;
    const hasHeat = allIds.has(`${p.grade}-${p.item}-${p.gender}-heat`);
    const label = p.round === 'heat' ? `${base} 預賽` : hasHeat ? `${base} 決賽` : base;
    out.push({ id: u.id, grade: p.grade, item: p.item, gender: p.gender, round: p.round, label });
    ids.add(u.id);
  }
  return out;
}

export interface BoardUnit {
  def: UnitDef;
  unit: ResultUnit;
}

/** 一個年級已公布的單位，最新公布的在前 */
export function publishedOfGrade(defs: UnitDef[], units: ResultUnit[], grade: number): BoardUnit[] {
  const byId = new Map(units.filter((u) => u.status === 'published').map((u) => [u.id, u]));
  return boardDefs(defs, [...byId.values()])
    .filter((d) => d.grade === grade && byId.has(d.id))
    .map((def) => ({ def, unit: byId.get(def.id)! }))
    .sort((a, b) => (b.unit.publishedAt ?? 0) - (a.unit.publishedAt ?? 0) || a.def.id.localeCompare(b.def.id));
}

export interface BoardRow {
  key: string;
  classCode: string;
  /** 名次；null = 沒有名次（棄權、犯規、沒有成績） */
  place: number | null;
  tie: boolean;
  /** 顯示用成績（田賽可能是空白）；有狀態時是狀態（棄權…） */
  mark: string;
  /** 預賽：晉級決賽 */
  qualified: boolean;
  /** 決賽：這個名次的得分（不在得分名次內 = null） */
  points: number | null;
  /** 破大會紀錄、平大會紀錄（P10） */
  record?: RecordResult;
  /** 逼近、接近大會紀錄（11/29） */
  near?: NearLevel;
  /** 激戰：和前後名次差距很小（11/29） */
  close?: boolean;
}

export interface BoardTable {
  /** 先列出的：決賽的得分名次、預賽的晉級者 */
  main: BoardRow[];
  /** 其他（可以展開） */
  rest: BoardRow[];
  /**
   * 導師畫面（有設定看得到的名次）：rest 是「全部選手」，依成績記錄表的順序（組道、班級、編號），
   * 每個人都有成績，只有勾選的名次才標名次（例如第 8 號是第 1 名，就在第 8 號那一列標第 1 名）
   */
  restIsAll: boolean;
}

/**
 * 一個已公布單位的公告表格（決賽：名次 1～頒獎名單取的名次數（awardPlacesOfUnit，預設 = 積分規則名次數）；預賽：晉級者）。
 * 超過積分規則名次數的名次 points = null（不得分，但列在前面）。
 * publicPlaces = 老師看得到的名次（null = 全部，例如管理者）：
 *   上段：決賽列勾選的名次；預賽列晉級者。
 *   下段（restIsAll）：全部選手依成績記錄表的順序，都有成績；只有勾選的名次標名次，其他不標。
 */
export function boardTable(
  def: UnitDef,
  unit: ResultUnit,
  rules: ScoringRule[],
  awardPlaces?: AwardPlacesConfig,
  publicPlaces: readonly number[] | null = null,
  /** 這個項目的大會紀錄（P10）；沒有 = 不標 */
  meetRecord: MeetRecord | null = null,
  /** 接近大會紀錄的標準（沒有 = 預設 1%、3%） */
  recordNear?: RecordNearConfig,
): BoardTable {
  const recs = recordResults(def.item, unit.rows, meetRecord);
  const within = (r: BoardRow) => publicPlaces === null || (r.place !== null && publicPlaces.includes(r.place));
  // 決賽名次只排到得獎名次（設定可打開；見 placeLimitOfUnit）
  const ranks = capRanks(rankRows(def.item, unit.rows), placeLimitOfUnit(def, unit, rules, awardPlaces));
  const sorted = sortByRank(unit.rows, ranks);
  const mark = (r: ResultRow) => (r.status ? STATUS_LABELS[r.status] : r.mark.trim() ? displayMark(def.item, r.mark) : '');
  const close = closeRaceKeys(
    def.item,
    unit.rows.filter((r) => !r.status).map((r) => ({ key: r.key, mark: r.mark, place: ranks[r.key].place })),
  );
  const base = (r: ResultRow) => {
    const near = recs[r.key] || r.status ? null : nearRecord(def.item, r.mark, meetRecord, recordNear);
    return {
      key: r.key,
      classCode: r.classCode,
      place: ranks[r.key].place,
      tie: ranks[r.key].tie,
      mark: mark(r),
      ...(recs[r.key] ? { record: recs[r.key] } : {}),
      ...(near ? { near } : {}),
      ...(close.has(r.key) ? { close: true } : {}),
    };
  };

  // 下段（沒得名、沒晉級的）一律照成績記錄表的順序（組道、班級、編號），不照成績（使用者 11/23、12/14）
  const sheetIndex = new Map([...unit.rows].sort(compareRows).map((r, i) => [r.key, i]));
  const inSheetOrder = (rows: BoardRow[]) => [...rows].sort((a, b) => (sheetIndex.get(a.key) ?? 0) - (sheetIndex.get(b.key) ?? 0));

  // 導師畫面：下段是全部選手（成績記錄表的順序），沒勾的名次不標
  const shown = publicPlaces === null ? null : new Set(publicPlaces);
  const allInSheetOrder = (qualifiedKeys: Set<string>): BoardRow[] =>
    [...unit.rows].sort(compareRows).map((r) => {
      const b = base(r);
      const visible = b.place !== null && shown?.has(b.place);
      // 沒勾的名次不標名次，也不標「激戰」（不然看得出名次）
      const { close: _close, ...rest } = b;
      return { ...rest, ...(visible && _close ? { close: true } : {}), place: visible ? b.place : null, tie: false, qualified: qualifiedKeys.has(r.key), points: null };
    });

  if (def.round === 'heat') {
    const q = new Set(qualifiers(def.item, unit.rows, unit.qualifyN ?? DEFAULT_QUALIFY_N).qualified);
    const rows = sorted.map((r) => ({ ...base(r), qualified: q.has(r.key), points: null }));
    // 沒晉級的不顯示名次（使用者 12/14：避免小朋友互相比較；晉級照全部名次算）
    const noPlace = (r: BoardRow): BoardRow => (r.qualified ? r : (({ close: _close, ...rest }) => ({ ...rest, place: null, tie: false }))(r));
    if (shown) return { main: rows.filter((r) => r.qualified), rest: allInSheetOrder(q).map(noPlace), restIsAll: true };
    return { main: rows.filter((r) => r.qualified), rest: inSheetOrder(rows.filter((r) => !r.qualified && within(r))).map(noPlace), restIsAll: false };
  }
  const rule = ruleFor(def, unit, rules);
  const places = awardPlacesOfUnit(def, unit, rules, awardPlaces);
  const tied = tieCounts(ranks);
  const rows = sorted.map((r) => {
    const place = ranks[r.key].place;
    return { ...base(r), qualified: false, points: place !== null && place <= rule.points.length ? tiedPoints(rule.points, place, tied[place]) : null };
  });
  if (shown) return { main: rows.filter((r) => r.place !== null && shown.has(r.place)), rest: allInSheetOrder(new Set()), restIsAll: true };
  const listed = (r: BoardRow) => r.place !== null && r.place <= places && within(r);
  return { main: rows.filter(listed), rest: inSheetOrder(rows.filter((r) => !listed(r) && within(r))), restIsAll: false };
}

/** 冠軍、亞軍、季軍、殿軍（有得分才給；同名次同稱號） */
export function championTitle(c: Pick<ClassRank, 'rank' | 'points'>): string | null {
  if (c.points <= 0) return null;
  return ['冠軍', '亞軍', '季軍', '殿軍'][c.rank - 1] ?? null;
}

export interface ChampionBoard {
  /** 這個年級的全部班級（含 0 分），依名次 */
  ranking: ClassRank[];
  /** 已公布的決賽數 */
  published: number;
  /** 決賽總數 */
  total: number;
}

/** 一個年級的總錦標：只算已公布的決賽；班級 = classes（班級設定、名單）∪ 有得分的班，沒得分的也列（0 分） */
export function championBoard(grade: number, defs: UnitDef[], units: ResultUnit[], rules: ScoringRule[], classes: string[]): ChampionBoard {
  const published = units.filter((u) => u.status === 'published');
  const finals = boardDefs(defs, published).filter((d) => d.grade === grade && d.round === 'final');
  const map: Record<string, { points: number; gold: number; silver: number; bronze: number }> = {};
  for (const c of classes) if (gradeOfClass(c) === grade) map[c] = { points: 0, gold: 0, silver: 0, bronze: 0 };
  Object.assign(map, classPoints(finals, published, rules));
  const pubIds = new Set(published.map((u) => u.id));
  return { ranking: rankClasses(grade, map), published: finals.filter((d) => pubIds.has(d.id)).length, total: finals.length };
}

/** 「剛剛更新」「3 分鐘前更新」「1 小時前更新」 */
export function updatedAgo(now: number, at: number | null): string {
  if (at === null) return '還沒有讀取';
  const min = Math.floor(Math.max(0, now - at) / 60_000);
  if (min < 1) return '剛剛更新';
  if (min < 60) return `${min} 分鐘前更新`;
  return `${Math.floor(min / 60)} 小時前更新`;
}

export interface BoardDayGroup {
  /** 比賽日；找不到對應賽程的單位放在最後的「其他」（null） */
  day: Day | null;
  units: BoardUnit[];
}

/**
 * 已公布的單位依比賽日分組（成績記錄表同一套賽程對應：scheduleEventOfUnit）：
 * 最新公布的在最上面（使用者 12/23：大隊接力剛公布，要滑到最底下才看得到）：
 * 同一天的項目、各比賽日（依該日最新的公布時間）都由新到舊。
 * 公布時間相同或沒有時間的，維持賽程順序放後面（比賽日依設定的順序，同一天依開始時間，對不到賽程的「其他」最後）。
 */
export function groupByDay(list: BoardUnit[], defs: UnitDef[], events: ScheduleEvent[], days: Day[]): BoardDayGroup[] {
  const allDefs = boardDefs(defs, list.map((x) => x.unit));
  const dayIndex = new Map(days.map((d, i) => [d.id, i]));
  const placed = list.map((x) => {
    const ev = scheduleEventOfUnit(x.def, { defs: allDefs, events, days });
    const di = ev ? dayIndex.get(ev.dateId) : undefined;
    return { x, di: di ?? Infinity, start: ev && di !== undefined ? ev.startMin : Infinity };
  });
  placed.sort((a, b) => a.di - b.di || a.start - b.start || a.x.def.id.localeCompare(b.x.def.id));
  const groups: BoardDayGroup[] = [];
  for (const p of placed) {
    const day = p.di === Infinity ? null : days[p.di];
    const last = groups[groups.length - 1];
    if (last && last.day?.id === day?.id) last.units.push(p.x);
    else groups.push({ day, units: [p.x] });
  }
  // 依公布時間由新到舊（sort 是穩定排序：同時間的維持上面的賽程順序；沒有時間的放後面）
  const time = (x: BoardUnit) => x.unit.publishedAt ?? -Infinity;
  const newestFirst = (a: number, b: number) => (a === b ? 0 : b > a ? 1 : -1);
  for (const g of groups) g.units.sort((a, b) => newestFirst(time(a), time(b)));
  const groupTime = (g: BoardDayGroup) => (g.units.length ? time(g.units[0]) : -Infinity);
  groups.sort((a, b) => newestFirst(groupTime(a), groupTime(b)));
  return groups;
}

/** 最新公布的單位 id（沒有公布時間時 null） */
export function newestUnitId(list: BoardUnit[]): string | null {
  let best: BoardUnit | null = null;
  for (const x of list) if (x.unit.publishedAt !== null && (!best || x.unit.publishedAt > (best.unit.publishedAt ?? 0))) best = x;
  return best?.def.id ?? null;
}
