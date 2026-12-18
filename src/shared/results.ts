// 成績登錄的計算（純函式，前端、Worker 共用；設計見 docs/results.md 的「計算」）
//   成績寫法 → 數值、排名（同分、棄權、手動名次）、預賽晉級、比賽單位清單、預設名單、頒獎與班級積分。
import { awardPlacesFor, DEFAULT_SCORING_RULES, GRADES, gradeOfClass, samePoints, tiedPoints, type AwardPlacesConfig, type ScoringRule } from './competition';
import { BIG_RELAY, bigRelayGrades, CLASS_RELAY, classRelayGrades, drawId, drawIdOfEntry, fieldOrderNo, parseDrawCode } from './draw';
import { eventRosterMatch } from './eventRoster';
import { RELAY_ITEM, type RosterEntry } from './roster';
import { DEFAULT_QUALIFY_N, RESULT_ITEMS, unitIdOf, type ResultGender, type ResultRow, type ResultUnit, type Round } from './resultTypes';
import type { ScheduleEvent } from './types';

// ---- 項目種類 ----

const TRACK_ITEMS = new Set<string>(['60M', '100M', RELAY_ITEM, CLASS_RELAY, BIG_RELAY]);

/** 徑賽（時間越少越好）或田賽（距離、高度越大越好） */
export const itemKind = (item: string): 'track' | 'field' => (TRACK_ITEMS.has(item) ? 'track' : 'field');

/** 團體項目（一班一列）：4×100接力、對列接力、大隊接力（積分預設「團體項目」） */
export const isTeamItem = (item: string) => item === RELAY_ITEM || item === CLASS_RELAY || item === BIG_RELAY;

// ---- 成績寫法 ----

/** 全形數字、符號 → 半形；去掉空白 */
function normalizeMark(raw: string): string {
  return String(raw ?? '')
    .replace(/[０-９]/g, (d) => String.fromCharCode(d.charCodeAt(0) - 0xfee0))
    .replace(/[．。]/g, '.')
    .replace(/[：]/g, ':')
    .replace(/\s/g, '')
    .toLowerCase();
}

/** 避免 0.1 + 0.2 這類小數誤差 */
const round3 = (n: number) => Math.round(n * 1000) / 1000;

/**
 * 成績原字 → 數值（徑賽：秒；田賽：公尺）。空白回傳 null；看不懂回傳 'invalid'。
 *   徑賽：8.53、8"53、8''53、8秒53、1:05.3、1'05"3、1分05秒3
 *   田賽：3.45、3m45、3公尺45、345cm、345公分
 */
export function parseMark(item: string, raw: string): number | null | 'invalid' {
  let s = normalizeMark(raw);
  if (!s) return null;
  if (itemKind(item) === 'track') {
    s = s
      .replace(/''|[″“”〞]|秒/g, '"')
      .replace(/[′‘’]|分/g, "'")
      .replace(/"$/, '');
    // 分:秒（1:05.3、1'05"3）
    let m = s.match(/^(\d{1,2})[:'](\d{1,2})(?:[."](\d+))?$/);
    if (m) {
      const sec = Number(`${m[2]}.${m[3] ?? '0'}`);
      if (sec >= 60) return 'invalid';
      return round3(Number(m[1]) * 60 + sec);
    }
    // 秒（8.53、8"53）
    m = s.match(/^(\d{1,3})(?:[."](\d+))?$/);
    if (m) {
      const v = Number(`${m[1]}.${m[2] ?? '0'}`);
      return v > 0 ? round3(v) : 'invalid';
    }
    return 'invalid';
  }
  s = s.replace(/公尺|米/g, 'm').replace(/公分/g, 'cm');
  let m = s.match(/^(\d{1,4}(?:\.\d+)?)cm$/);
  if (m) return round3(Number(m[1]) / 100);
  // 3m45：m 後面是公分（3m5 = 3.05）
  m = s.match(/^(\d{1,2})m(\d{1,2})?$/);
  if (m) return round3(Number(m[1]) + Number(m[2] ?? 0) / 100);
  m = s.match(/^(\d{1,3}(?:\.\d+)?)m?$/);
  if (m) return round3(Number(m[1]));
  return 'invalid';
}

/** 數值 → 顯示用寫法（徑賽 8.53、1:05.30；田賽 3.45） */
export function formatMark(item: string, value: number): string {
  if (itemKind(item) === 'field' || value < 60) return value.toFixed(2);
  const min = Math.floor(value / 60);
  const sec = round3(value - min * 60);
  return `${min}:${sec.toFixed(2).padStart(5, '0')}`;
}

/** 成績原字 → 顯示用寫法；看不懂就原樣 */
export function displayMark(item: string, raw: string): string {
  const v = parseMark(item, raw);
  return typeof v === 'number' ? formatMark(item, v) : raw;
}

// ---- 排名 ----

export interface RowRank {
  /** 名次；null = 不排名（棄權、犯規、還沒有成績、看不懂） */
  place: number | null;
  /** 和別人同名次 */
  tie: boolean;
  /** true = 依成績自動排；false = 手動指定 */
  auto: boolean;
}

/** 成績比較：越好越前面 */
const better = (item: string) => (a: number, b: number) => (itemKind(item) === 'track' ? a - b : b - a);

/**
 * 一個單位（或合併的幾組）的名次。
 *   1. 有手填 place 的列以手填為準（auto = false），不論成績、狀態。
 *   2. 其他有成績、沒有 status 的列依成績排序；同成績同名次（1、2、2、4），tie = true。
 *   3. 自動名次從 1 開始往下排，遇到已被手填佔走的名次就跳過：
 *      例 A、B 同為 8.0，C 8.5；管理者手填 A=1、B=2 → C 自動排第 3。
 *      一組同分佔掉「名次 + 人數」個位置（2、2 之後是 4），跳過只看該組的起始名次。
 *   4. 兩列手填同一個名次時，兩列都標 tie。
 */
export function rankRows(item: string, rows: ResultRow[]): Record<string, RowRank> {
  const out: Record<string, RowRank> = {};
  const manual = rows.filter((r) => r.place !== null && Number.isInteger(r.place) && r.place > 0);
  const manualCount = new Map<number, number>();
  for (const r of manual) manualCount.set(r.place!, (manualCount.get(r.place!) ?? 0) + 1);
  for (const r of rows) out[r.key] = { place: null, tie: false, auto: true };
  for (const r of manual) out[r.key] = { place: r.place, tie: (manualCount.get(r.place!) ?? 0) > 1, auto: false };

  const cmp = better(item);
  const scored = rows
    .filter((r) => !manual.includes(r) && !r.status)
    .map((r) => ({ r, v: parseMark(item, r.mark) }))
    .filter((x): x is { r: ResultRow; v: number } => typeof x.v === 'number')
    .sort((a, b) => cmp(a.v, b.v));

  let next = 1;
  for (let i = 0; i < scored.length; ) {
    let j = i;
    while (j < scored.length && scored[j].v === scored[i].v) j++;
    while (manualCount.has(next)) next++;
    for (let k = i; k < j; k++) out[scored[k].r.key] = { place: next, tie: j - i > 1, auto: true };
    next += j - i;
    i = j;
  }
  return out;
}

/** 依名次排序（沒名次的放最後，再依組、道、key） */
export function sortByRank(rows: ResultRow[], ranks: Record<string, RowRank>): ResultRow[] {
  const p = (r: ResultRow) => ranks[r.key]?.place ?? Infinity;
  return [...rows].sort((a, b) => p(a) - p(b) || compareRows(a, b));
}

// ---- 預賽晉級 ----

/** 同名次時依「分組先後」排：第 1 組在前（沒有組別的排最後），同一組依原本順序 */
export function byHeatOrder<T extends { heat: number | null }>(rows: readonly T[]): T[] {
  return rows
    .map((r, i) => ({ r, i }))
    .sort((a, b) => (a.r.heat ?? Infinity) - (b.r.heat ?? Infinity) || a.i - b.i)
    .map((x) => x.r);
}

/**
 * 全部小組合併，取名次最好的 n 名。
 * 第 n 名和第 n+1 名同名次時，依學校競賽規則「擇優時成績相同者，依分組先後順序排定」：
 * 前面組別的人先進決賽，補滿 n 名。
 *   tieAtCutoff：還沒決定、不算晉級的人（依規則都排得出來，所以現在一律是空的；保留給呼叫的地方判斷）
 *   tieByHeat：最後一個名額同分、依分組先後決定的所有人（畫面提醒管理者確認）
 * 管理者手填不同名次後就不再同分。
 */
export function qualifiers(
  item: string,
  heatRows: ResultRow[],
  n: number = DEFAULT_QUALIFY_N,
): { qualified: string[]; tieAtCutoff: string[]; tieByHeat: string[] } {
  const ranks = rankRows(item, heatRows);
  const ranked = sortByRank(
    heatRows.filter((r) => ranks[r.key].place !== null),
    ranks,
  );
  if (ranked.length <= n) return { qualified: ranked.map((r) => r.key), tieAtCutoff: [], tieByHeat: [] };
  const cutoff = ranks[ranked[n - 1].key].place!;
  if (ranks[ranked[n].key].place !== cutoff) return { qualified: ranked.slice(0, n).map((r) => r.key), tieAtCutoff: [], tieByHeat: [] };
  const better = ranked.filter((r) => ranks[r.key].place! < cutoff);
  const tied = byHeatOrder(ranked.filter((r) => ranks[r.key].place === cutoff));
  return {
    qualified: [...better, ...tied.slice(0, n - better.length)].map((r) => r.key),
    tieAtCutoff: [],
    tieByHeat: tied.map((r) => r.key),
  };
}

// ---- 比賽單位 ----

export interface UnitDef {
  id: string;
  grade: number;
  item: string;
  gender: ResultGender;
  round: Round;
  /** 六男 60M 預賽、五女 壘球擲遠、三年級 大隊接力 */
  label: string;
}

const gradeChar = (grade: number) => GRADES.find((g) => g.n === grade)?.label[0] ?? String(grade);
const ITEM_ORDER = new Map<string, number>(RESULT_ITEMS.map((n, i) => [n, i]));
/** 統一排序：年級 → 項目 → 女生 → 男生 → 預賽 → 決賽（檢錄名單、記錄表、成績登錄都一樣；見 docs/results.md） */
const GENDER_ORDER: Record<ResultGender, number> = { 女: 0, 男: 1, 全: 2 };

/** 賽程裡有沒有這個年級、項目（、性別）的預賽 */
function hasHeatEvent(events: ScheduleEvent[], grade: number, item: string, gender: ResultGender): boolean {
  return events.some((ev) => {
    if (!/預賽/.test(ev.title || '')) return false;
    const m = eventRosterMatch(ev);
    return Boolean(m && m.items.includes(item) && (m.grades === null || m.grades.includes(grade)) && (m.gender === null || m.gender === gender));
  });
}

/**
 * 所有比賽單位：名單上（不含候補）有人報的年級＋項目＋性別，加上賽程有大隊接力的年級。
 * 徑賽在賽程有這個年級的預賽時分 heat、final 兩個單位；田賽、大隊接力只有 final。
 * classesByGrade 有給某年級但是空的（沒有班級）時不列那個年級的大隊接力。
 */
export function resultUnits(entries: RosterEntry[], events: ScheduleEvent[], classesByGrade: Record<number, string[]>): UnitDef[] {
  const defs: UnitDef[] = [];
  const seen = new Set<string>();
  for (const e of entries) {
    if (e.reserve) continue;
    const k = `${e.grade}-${e.item}-${e.gender}`;
    if (seen.has(k)) continue;
    seen.add(k);
    const base = `${gradeChar(e.grade)}${e.gender} ${e.item}`;
    if (itemKind(e.item) === 'track' && hasHeatEvent(events, e.grade, e.item, e.gender)) {
      defs.push({ id: unitIdOf(e.grade, e.item, e.gender, 'heat'), grade: e.grade, item: e.item, gender: e.gender, round: 'heat', label: `${base} 預賽` });
      defs.push({ id: unitIdOf(e.grade, e.item, e.gender, 'final'), grade: e.grade, item: e.item, gender: e.gender, round: 'final', label: `${base} 決賽` });
    } else {
      defs.push({ id: unitIdOf(e.grade, e.item, e.gender, 'final'), grade: e.grade, item: e.item, gender: e.gender, round: 'final', label: base });
    }
  }
  for (const item of [CLASS_RELAY, BIG_RELAY]) {
    for (const grade of item === BIG_RELAY ? bigRelayGrades(events) : classRelayGrades(events)) {
      const classes = classesByGrade[grade];
      if (classes && classes.length === 0) continue;
      defs.push({ id: unitIdOf(grade, item, '全', 'final'), grade, item, gender: '全', round: 'final', label: `${gradeChar(grade)}年級 ${item}` });
    }
  }
  return defs.sort(
    (a, b) =>
      a.grade - b.grade ||
      (ITEM_ORDER.get(a.item) ?? 99) - (ITEM_ORDER.get(b.item) ?? 99) ||
      GENDER_ORDER[a.gender] - GENDER_ORDER[b.gender] ||
      (a.round === b.round ? 0 : a.round === 'heat' ? -1 : 1),
  );
}

// ---- 預設名單 ----

/** 列的順序：組、道（沒有的放後面），再依班級、key */
export function compareRows(a: ResultRow, b: ResultRow): number {
  const n = (x: number | null) => x ?? Infinity;
  return n(a.heat) - n(b.heat) || n(a.lane) - n(b.lane) || a.classCode.localeCompare(b.classCode) || a.key.localeCompare(b.key);
}

const emptyRow = (key: string, classCode: string, code: string | undefined): ResultRow => {
  const c = parseDrawCode(code ?? '');
  const d = c && c !== 'invalid' ? c : null;
  return { key, classCode, heat: d?.heat ?? null, lane: d?.lane ?? null, mark: '', status: '', place: null };
};

/**
 * 單位還沒有成績時的列：
 *   個人項目：名單上這個年級、項目、性別的每位選手（不含候補），key = 名單 id
 *   4×100接力：有報名的每一班，key = 班級-項目-性別
 *   大隊接力：classes 的每一班
 *   對列接力：classes 的每一班，不抽籤，道次 = 班級順序（第幾欄）
 * 組、道來自抽籤（沒抽或看不懂 = null）。
 */
export function defaultRows(def: UnitDef, entries: RosterEntry[], drawCodes: Record<string, string>, classes: string[]): ResultRow[] {
  let rows: ResultRow[];
  if (def.item === BIG_RELAY) {
    rows = classes.map((cls) => emptyRow(`${cls}-${BIG_RELAY}-全`, cls, drawCodes[drawId(cls, BIG_RELAY, '全', 1)]));
  } else if (def.item === CLASS_RELAY) {
    // 不抽籤：一班一欄，依班級順序（第幾欄 = lane）
    rows = classes.map((cls, i) => ({ ...emptyRow(`${cls}-${CLASS_RELAY}-全`, cls, undefined), lane: i + 1 }));
  } else {
    const own = entries.filter((e) => !e.reserve && e.grade === def.grade && e.item === def.item && e.gender === def.gender);
    if (def.item === RELAY_ITEM) {
      const gender = def.gender as '男' | '女';
      const cls = [...new Set(own.map((e) => e.classCode))];
      rows = cls.map((c) => emptyRow(`${c}-${RELAY_ITEM}-${gender}`, c, drawCodes[drawId(c, RELAY_ITEM, gender, 1)]));
    } else {
      rows = own.map((e) => {
        // 田賽：依班級順序的編號（不抽籤）
        const no = fieldOrderNo(e);
        if (no !== null) return { ...emptyRow(e.id, e.classCode, undefined), lane: no };
        const id = drawIdOfEntry(e);
        return emptyRow(e.id, e.classCode, id ? drawCodes[id] : undefined);
      });
    }
  }
  return rows.sort(compareRows);
}

/** 決賽名單 = 預賽的晉級者（依預賽名次；組、道等決賽再排） */
export function finalRowsFromHeat(item: string, heatUnit: ResultUnit): ResultRow[] {
  const { qualified } = qualifiers(item, heatUnit.rows, heatUnit.qualifyN ?? DEFAULT_QUALIFY_N);
  const byKey = new Map(heatUnit.rows.map((r) => [r.key, r]));
  return qualified.map((key) => ({ key, classCode: byKey.get(key)!.classCode, heat: null, lane: null, mark: '', status: '', place: null }));
}

// ---- 編輯畫面、列印表格的起始內容 ----

/** 有填成績或狀態 */
export const rowFilled = (r: ResultRow) => Boolean(r.mark.trim() || r.status || r.place !== null);

export const heatIdOf = (def: Pick<UnitDef, 'grade' | 'item' | 'gender'>) => unitIdOf(def.grade, def.item, def.gender, 'heat');

/** 決賽有沒有預賽 */
export const finalHasHeat = (def: UnitDef, defs: UnitDef[]) => def.round === 'final' && defs.some((d) => d.id === heatIdOf(def));

export interface BaseRows {
  rows: ResultRow[];
  qualifyN: number;
  /** 給記錄組的提醒（決賽名單還不能產生等） */
  note: string | null;
}

/** 編輯畫面（和成績記錄表）一開始的內容：存過的成績 → 決賽依預賽晉級者 → 名單 */
export function baseRowsOf(
  def: UnitDef,
  defs: UnitDef[],
  units: Record<string, ResultUnit>,
  entries: RosterEntry[],
  drawCodes: Record<string, string>,
  classes: string[],
): BaseRows {
  const saved = units[def.id];
  const qualifyN = saved?.qualifyN ?? DEFAULT_QUALIFY_N;
  if (saved && saved.rows.length) return { rows: saved.rows, qualifyN, note: null };
  if (finalHasHeat(def, defs)) {
    const heat = units[heatIdOf(def)];
    if (!heat || !heat.rows.some(rowFilled)) {
      return { rows: [], qualifyN, note: '預賽成績還沒輸入。預賽儲存後，決賽名單會依晉級的選手自動列出。' };
    }
    const q = qualifiers(def.item, heat.rows, heat.qualifyN ?? DEFAULT_QUALIFY_N);
    const rows = finalRowsFromHeat(def.item, heat);
    const note = q.tieAtCutoff.length
      ? `預賽最後一個晉級名額有 ${q.tieAtCutoff.length} 人同分，還沒列進決賽名單；請管理者在預賽指定名次後再回來。`
      : q.tieByHeat.length
        ? `預賽最後一個晉級名額有 ${q.tieByHeat.length} 人同分，已依分組先後（前面的組先）排定，請確認。`
        : null;
    return { rows, qualifyN, note };
  }
  return { rows: defaultRows(def, entries, drawCodes, classes), qualifyN, note: null };
}

// ---- 預賽更正後的決賽名單（N4） ----

export interface FinalRosterDiff {
  /** 預賽晉級、但決賽名單裡沒有的（key） */
  added: string[];
  /** 決賽名單裡有、已經不晉級、而且還沒有決賽成績的（可以直接移除） */
  removable: string[];
  /** 決賽名單裡有、已經不晉級、但已經有決賽成績的（不自動刪，請管理者決定） */
  keptWithResults: string[];
}

/**
 * 比對「目前預賽的晉級者」與「決賽名單」。
 *   預賽最後一個名額同分（tieAtCutoff）的人還沒決定，不算新增也不算移除。
 *   預賽還沒有任何成績、或決賽名單是空的（還沒產生）→ null（不用比對）。
 *   一致 → null。
 */
export function finalRosterDiff(item: string, heatUnit: ResultUnit | undefined, finalRows: ResultRow[]): FinalRosterDiff | null {
  if (!heatUnit || !heatUnit.rows.some(rowFilled) || finalRows.length === 0) return null;
  const { qualified, tieAtCutoff } = qualifiers(item, heatUnit.rows, heatUnit.qualifyN ?? DEFAULT_QUALIFY_N);
  const inFinal = new Set(finalRows.map((r) => r.key));
  const keep = new Set([...qualified, ...tieAtCutoff]);
  const added = qualified.filter((k) => !inFinal.has(k));
  const gone = finalRows.filter((r) => !keep.has(r.key));
  const removable = gone.filter((r) => !rowFilled(r)).map((r) => r.key);
  const keptWithResults = gone.filter(rowFilled).map((r) => r.key);
  return added.length || removable.length || keptWithResults.length ? { added, removable, keptWithResults } : null;
}

/**
 * 依預賽晉級者更新決賽名單：保留原本的列（已排的組道、已輸入的成績都不動），
 * 移除不再晉級而且沒有成績的人，新晉級的人加在最後（組道空白）。
 * 不再晉級但已經有成績的人留著（finalRosterDiff 的 keptWithResults），由管理者決定。
 */
export function updateFinalRoster(item: string, heatUnit: ResultUnit, finalRows: ResultRow[]): ResultRow[] {
  const diff = finalRosterDiff(item, heatUnit, finalRows);
  if (!diff) return finalRows;
  const remove = new Set(diff.removable);
  const heatByKey = new Map(heatUnit.rows.map((r) => [r.key, r]));
  return [
    ...finalRows.filter((r) => !remove.has(r.key)),
    ...diff.added.map((key): ResultRow => ({ key, classCode: heatByKey.get(key)!.classCode, heat: null, lane: null, mark: '', status: '', place: null })),
  ];
}

/** 已存的決賽名單和預賽晉級者不一致的決賽（成績記錄表列印前提醒用） */
export function staleFinals(defs: UnitDef[], units: Record<string, ResultUnit>): { def: UnitDef; diff: FinalRosterDiff }[] {
  const out: { def: UnitDef; diff: FinalRosterDiff }[] = [];
  for (const def of defs) {
    if (!finalHasHeat(def, defs)) continue;
    const saved = units[def.id];
    if (!saved?.rows.length) continue;
    const diff = finalRosterDiff(def.item, units[heatIdOf(def)], saved.rows);
    if (diff) out.push({ def, diff });
  }
  return out;
}

/** 列印前的紅色提醒文字；都一致 = null。onlyIds = 只看這些單位（defs 仍要給全部，才知道哪些決賽有預賽） */
export function staleFinalNotice(defs: UnitDef[], units: Record<string, ResultUnit>, onlyIds?: string[]): string | null {
  const list = staleFinals(defs, units).filter((s) => !onlyIds || onlyIds.includes(s.def.id));
  if (!list.length) return null;
  return `預賽成績改過，這些決賽名單和預賽晉級者不一致：${list.map((s) => s.def.label).join('、')}。請到「成績登錄」打開決賽，按「更新決賽名單」後再印。`;
}

// ---- 存檔衝突時合併（N3） ----

/** 兩列的輸入（成績、狀態、名次）是否相同 */
const sameInput = (a: ResultRow, b: ResultRow) => a.mark.trim() === b.mark.trim() && a.status === b.status && a.place === b.place;

/**
 * 存檔時發現別人剛存過（409）：以雲端那份為底，把這台的輸入補上。
 *   這台有輸入、雲端是空的 → 用這台的。
 *   兩邊都有而且不同 → 用這台的，key 放進 differ（畫面標黃色讓人確認）。
 *   雲端沒排組道、這台有排 → 用這台的組道。
 *   這台有、雲端沒有的列：有輸入的才加在最後（雲端整份是空的時全部用這台的）。
 */
export function mergeResultRows(cloud: ResultRow[], mine: ResultRow[]): { rows: ResultRow[]; differ: string[] } {
  if (!cloud.length) return { rows: mine, differ: [] };
  const mineByKey = new Map(mine.map((r) => [r.key, r]));
  const differ: string[] = [];
  const rows = cloud.map((c) => {
    const m = mineByKey.get(c.key);
    if (!m) return c;
    let r = c;
    if (rowFilled(m) && !sameInput(c, m)) {
      if (rowFilled(c)) differ.push(c.key);
      r = { ...r, mark: m.mark, status: m.status, place: m.place };
    }
    if (c.lane === null && m.lane !== null) r = { ...r, heat: m.heat, lane: m.lane };
    return r;
  });
  const cloudKeys = new Set(cloud.map((r) => r.key));
  for (const m of mine) if (!cloudKeys.has(m.key) && rowFilled(m)) rows.push(m);
  return { rows, differ };
}

// ---- 計分與頒獎 ----

/**
 * 單位用的計分規則：單位指定的 → 規則「適用項目」有這個項目的（例：跳高、跳遠 → 個人前四名 5-3-2-1；12/18 修正）
 *   → 團體 team4、個人 individual6 → 第一條規則
 */
export function ruleFor(def: Pick<UnitDef, 'item'>, unit: Pick<ResultUnit, 'ruleId'> | null, rules: ScoringRule[]): ScoringRule {
  const byId = (id: string | null | undefined) => (id ? rules.find((r) => r.id === id) : undefined);
  return (
    byId(unit?.ruleId) ??
    rules.find((r) => r.items?.includes(def.item)) ??
    byId(isTeamItem(def.item) ? 'team4' : 'individual6') ??
    rules[0] ??
    DEFAULT_SCORING_RULES[0]
  );
}

export interface Award {
  place: number;
  rowKey: string;
  classCode: string;
  /** 顯示用成績 */
  mark: string;
  points: number;
}

/**
 * 決賽名次最多排到第幾名（12/14 使用者：前 6 名自動算或手動調，第 7 名以後不排名次，老師手動也不能填）。
 *   = 得獎名次和積分規則名次數取大的（積分要用到的名次一定要有）；管理者打開「名次不限」（awardPlaces.unlocked）= null。
 *   同分照常並列，再看名次有沒有超過：第 5 名兩人並列 → 下一位是第 7 名 → 不排（沒有第 6 名）；
 *   第 3 名三人並列 → 下一位第 6 名照排；第 6 名三人並列 → 三個都是第 6 名。
 * 預賽不限（晉級要用全部名次）。
 */
export function placeLimitOfUnit(
  def: Pick<UnitDef, 'item' | 'round'>,
  unit: Pick<ResultUnit, 'ruleId'> | null,
  rules: ScoringRule[],
  config?: AwardPlacesConfig,
): number | null {
  if (def.round !== 'final' || config?.unlocked) return null;
  return Math.max(ruleFor(def, unit, rules).points.length, awardPlacesOfUnit(def, unit, rules, config));
}

/** 超過 limit 的名次拿掉（不排名次）；limit = null 不限 */
export function capRanks(ranks: Record<string, RowRank>, limit: number | null): Record<string, RowRank> {
  if (limit === null) return ranks;
  const out: Record<string, RowRank> = {};
  for (const [k, v] of Object.entries(ranks)) out[k] = v.place !== null && v.place > limit ? { ...v, place: null, tie: false } : v;
  return out;
}

/**
 * 頒獎名單（和成績公告）列到第幾名：settings.awardPlaces 的項目 → 積分規則 → 全部 → 單位積分規則的名次數（見 awardPlacesFor）。
 * config 沒給 = 跟積分規則的名次數一樣。
 */
export function awardPlacesOfUnit(
  def: Pick<UnitDef, 'item'>,
  unit: Pick<ResultUnit, 'ruleId'> | null,
  rules: ScoringRule[],
  config?: AwardPlacesConfig,
): number {
  return awardPlacesFor(config, def.item, ruleFor(def, unit, rules));
}

/**
 * 得獎名單（決賽單位用）：名次 1～places（沒給 = 規則的分數個數；積分一律用這個）。
 * 同名次的每一列都列入，分數是並列者佔掉的名次分數平均分攤（tiedPoints，使用者 12/17），
 * 例：5-3-2-1 三人並列第 1 各得 (5+3+2)/3，下一位是第 4 名。
 * places 超過規則的分數個數時，多出來的名次得 0 分（只列在頒獎名單上）。
 */
export function awards(def: Pick<UnitDef, 'item'>, unit: Pick<ResultUnit, 'ruleId' | 'rows'>, rules: ScoringRule[], places?: number): Award[] {
  const rule = ruleFor(def, unit, rules);
  const limit = places ?? rule.points.length;
  const ranks = rankRows(def.item, unit.rows);
  const tied = tieCounts(ranks);
  return sortByRank(unit.rows, ranks)
    .filter((r) => {
      const p = ranks[r.key].place;
      return p !== null && p <= limit;
    })
    .map((r) => {
      const place = ranks[r.key].place!;
      return { place, rowKey: r.key, classCode: r.classCode, mark: displayMark(def.item, r.mark), points: tiedPoints(rule.points, place, tied[place]) };
    });
}

/** 每個名次有幾列（同名次平均分攤分數用） */
export function tieCounts(ranks: Record<string, { place: number | null }>): Record<number, number> {
  const out: Record<number, number> = {};
  for (const { place } of Object.values(ranks)) if (place !== null) out[place] = (out[place] ?? 0) + 1;
  return out;
}

export interface ClassScore {
  points: number;
  gold: number;
  silver: number;
  bronze: number;
}

/**
 * 各班積分與獎牌數：只算已公布的決賽單位。
 * 同名次平均分攤分數（見 awards）；獎牌每一列都給那個名次的牌。
 */
export function classPoints(defs: UnitDef[], units: ResultUnit[], rules: ScoringRule[]): Record<string, ClassScore> {
  const out: Record<string, ClassScore> = {};
  const byId = new Map(units.map((u) => [u.id, u]));
  for (const def of defs) {
    if (def.round !== 'final') continue;
    const unit = byId.get(def.id);
    if (!unit || unit.status !== 'published') continue;
    for (const a of awards(def, unit, rules)) {
      const s = (out[a.classCode] ??= { points: 0, gold: 0, silver: 0, bronze: 0 });
      s.points += a.points;
      if (a.place === 1) s.gold++;
      else if (a.place === 2) s.silver++;
      else if (a.place === 3) s.bronze++;
    }
  }
  return out;
}

export interface ClassRank extends ClassScore {
  classCode: string;
  /** 名次（積分、金銀銅牌都一樣時同名次） */
  rank: number;
}

/** 一個年級的總錦標排名：積分 → 金牌 → 銀牌 → 銅牌（TIEBREAK_NOTE），都一樣同名次 */
export function rankClasses(grade: number, pointsMap: Record<string, ClassScore>): ClassRank[] {
  const cmp = (a: ClassScore, b: ClassScore) => (samePoints(a.points, b.points) ? 0 : b.points - a.points) || b.gold - a.gold || b.silver - a.silver || b.bronze - a.bronze;
  const list = Object.entries(pointsMap)
    .filter(([cls]) => gradeOfClass(cls) === grade)
    .map(([classCode, s]) => ({ classCode, ...s }))
    .sort((a, b) => cmp(a, b) || a.classCode.localeCompare(b.classCode));
  const out: ClassRank[] = [];
  list.forEach((c, i) => out.push({ ...c, rank: i > 0 && cmp(list[i - 1], c) === 0 ? out[i - 1].rank : i + 1 }));
  return out;
}
