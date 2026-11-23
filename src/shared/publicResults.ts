// 老師（一般人）查成績看到第幾名（settings.resultsPublicPlaces；純函式，Worker 與測試共用；設計見 docs/results.md「老師看到的名次」）
// 管理者、紀錄組看得到全部；一般人讀成績時，Worker 先用 capPublicUnits 把名次以後的成績拿掉，不是只在畫面上藏起來。
//   決賽：第 1～N 名完整（成績、狀態、名次）。
//         N 名以後、但還在積分名次或頒獎名單名次內的：只留名次（成績、狀態清空），總錦標、本班得獎才算得對。
//         其他人：成績、狀態、名次都清空（組道留著，年級賽程的「本班晉級決賽」還要用）。
//   預賽：晉級的人（含最後一個名額同分的）一定完整（決賽名單要用），沒晉級的只留前 N 名。
import { awardPlacesOf, scoringRulesOf, type AwardPlacesConfig, type ScoringRule } from './competition';
import { awardPlacesOfUnit, qualifiers, rankRows, ruleFor } from './results';
import { DEFAULT_QUALIFY_N, parseUnitId, type ResultRow, type ResultUnit } from './resultTypes';
import type { ProjectSettings } from './types';

/** 沒設定時老師看到前幾名 */
export const DEFAULT_PUBLIC_PLACES = 6;
/** 設定的上限 */
export const MAX_PUBLIC_PLACES = 50;
/** 畫面上的選項（'all' = 全部名次） */
export const PUBLIC_PLACE_OPTIONS: (number | 'all')[] = [3, 4, 5, 6, 8, 10, 'all'];

/** 老師看到前幾名；null = 全部名次 */
export function publicPlacesOf(settings: ProjectSettings | undefined): number | null {
  const v = settings?.resultsPublicPlaces;
  if (v === 'all') return null;
  return typeof v === 'number' && Number.isInteger(v) && v >= 1 && v <= MAX_PUBLIC_PLACES ? v : DEFAULT_PUBLIC_PLACES;
}

/** 拿掉成績、狀態、名次（組道、班級留著） */
const blank = (r: ResultRow): ResultRow => ({ ...r, mark: '', status: '', place: null });

/** 一個已公布單位給一般人的內容（cap = 前幾名；見檔案開頭） */
export function capPublicUnit(unit: ResultUnit, cap: number, rules: ScoringRule[], awardPlaces?: AwardPlacesConfig): ResultUnit {
  const p = parseUnitId(unit.id);
  if (!p) return { ...unit, rows: unit.rows.map(blank) };
  const ranks = rankRows(p.item, unit.rows);
  const placeOf = (r: ResultRow) => ranks[r.key]?.place ?? null;

  if (p.round === 'heat') {
    const q = qualifiers(p.item, unit.rows, unit.qualifyN ?? DEFAULT_QUALIFY_N);
    const keep = new Set([...q.qualified, ...q.tieAtCutoff]);
    const rows = unit.rows.map((r) => {
      const place = placeOf(r);
      return keep.has(r.key) || (place !== null && place <= cap) ? r : blank(r);
    });
    return { ...unit, rows };
  }

  const rule = ruleFor({ item: p.item }, unit, rules);
  const placeOnly = Math.max(rule.points.length, awardPlacesOfUnit({ item: p.item }, unit, rules, awardPlaces));
  const rows = unit.rows.map((r): ResultRow => {
    const place = placeOf(r);
    if (place === null) return blank(r);
    if (place <= cap) return r;
    // 只留名次：存成手動名次，前端算出來的名次一樣
    if (place <= placeOnly) return { ...r, mark: '', status: '', place };
    return blank(r);
  });
  return { ...unit, rows };
}

/** 一般人讀成績：已公布的單位依設定拿掉名次以後的成績；cap = null（全部名次）原樣 */
export function capPublicUnits(units: ResultUnit[], settings: ProjectSettings | undefined): ResultUnit[] {
  const cap = publicPlacesOf(settings);
  if (cap === null) return units;
  const rules = scoringRulesOf(settings);
  const awardPlaces = awardPlacesOf(settings);
  return units.map((u) => (u.status === 'published' ? capPublicUnit(u, cap, rules, awardPlaces) : u));
}
