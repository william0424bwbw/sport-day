// 老師（一般人）查成績看到哪幾個名次（settings.resultsPublicPlaces；純函式，Worker 與測試共用；設計見 docs/results.md「老師看到的名次」）
// 設定可以是：勾選的名次清單（例如 [1,2,3,4,5,6,7]，第 6 名並列時多勾第 7 名）、舊的「前 N 名」數字、或 'all'。
// 管理者、記錄組看得到全部；一般人讀成績時，Worker 先用 capPublicUnits 把名次以後的成績拿掉，不是只在畫面上藏起來。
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
/** 設定的上限（名次最大到幾） */
export const MAX_PUBLIC_PLACES = 50;
/** 畫面上可以勾的名次（第 1～12 名；再後面的用「全部名次」） */
export const PUBLIC_PLACE_CHOICES = Array.from({ length: 12 }, (_, i) => i + 1);
/** 預設勾的名次：第 1～6 名 */
export const DEFAULT_PUBLIC_PLACE_LIST: readonly number[] = Array.from({ length: DEFAULT_PUBLIC_PLACES }, (_, i) => i + 1);

const validPlace = (n: unknown): n is number => typeof n === 'number' && Number.isInteger(n) && n >= 1 && n <= MAX_PUBLIC_PLACES;

/** 老師看得到哪幾個名次（由小到大、不重複）；null = 全部名次 */
export function publicPlacesOf(settings: ProjectSettings | undefined): number[] | null {
  const v = settings?.resultsPublicPlaces;
  if (v === 'all') return null;
  if (validPlace(v)) return Array.from({ length: v }, (_, i) => i + 1);
  if (Array.isArray(v) && v.length > 0 && v.every(validPlace)) return [...new Set(v)].sort((a, b) => a - b);
  return [...DEFAULT_PUBLIC_PLACE_LIST];
}

/** 名次清單的說法：連續從 1 開始 →「前 6 名」，否則「第 1、2、3、5 名」 */
export function publicPlacesText(places: readonly number[]): string {
  const contiguous = places.every((p, i) => p === i + 1);
  return contiguous ? `前 ${places.length} 名` : `第 ${places.join('、')} 名`;
}

/** 拿掉成績、狀態、名次（組道、班級留著） */
const blank = (r: ResultRow): ResultRow => ({ ...r, mark: '', status: '', place: null });

/** 一個已公布單位給一般人的內容（shown = 看得到的名次；見檔案開頭） */
export function capPublicUnit(unit: ResultUnit, shown: readonly number[], rules: ScoringRule[], awardPlaces?: AwardPlacesConfig): ResultUnit {
  const show = new Set(shown);
  const p = parseUnitId(unit.id);
  if (!p) return { ...unit, rows: unit.rows.map(blank) };
  const ranks = rankRows(p.item, unit.rows);
  const placeOf = (r: ResultRow) => ranks[r.key]?.place ?? null;

  if (p.round === 'heat') {
    const q = qualifiers(p.item, unit.rows, unit.qualifyN ?? DEFAULT_QUALIFY_N);
    // 最後一個名額同分的人都完整公開（看得出為什麼是前面組別的晉級）
    const keep = new Set([...q.qualified, ...q.tieAtCutoff, ...q.tieByHeat]);
    const rows = unit.rows.map((r) => {
      const place = placeOf(r);
      return keep.has(r.key) || (place !== null && show.has(place)) ? r : blank(r);
    });
    return { ...unit, rows };
  }

  const rule = ruleFor({ item: p.item }, unit, rules);
  const placeOnly = Math.max(rule.points.length, awardPlacesOfUnit({ item: p.item }, unit, rules, awardPlaces));
  const rows = unit.rows.map((r): ResultRow => {
    const place = placeOf(r);
    if (place === null) return blank(r);
    if (show.has(place)) return r;
    // 只留名次：存成手動名次，前端算出來的名次一樣
    if (place <= placeOnly) return { ...r, mark: '', status: '', place };
    return blank(r);
  });
  return { ...unit, rows };
}

/**
 * 一般人讀成績。2026-11-23 使用者決定：導師要看得到每個學生的成績（本班孩子排第 16 名也要知道成績），
 * 只是名次只標勾選的那幾名（畫面處理，見 resultBoard.ts boardTable 的 restIsAll）。所以伺服器不再拿掉成績，原樣送出。
 * capPublicUnit 保留給之後需要「連成績都不公開」時使用。
 */
export function capPublicUnits(units: ResultUnit[], settings: ProjectSettings | undefined): ResultUnit[] {
  void settings;
  return units;
}

/** 舊版做法：拿掉沒勾的名次的成績（目前沒有使用；見 capPublicUnits） */
export function capPublicUnitsStrict(units: ResultUnit[], settings: ProjectSettings | undefined): ResultUnit[] {
  const cap = publicPlacesOf(settings);
  if (cap === null) return units;
  const rules = scoringRulesOf(settings);
  const awardPlaces = awardPlacesOf(settings);
  return units.map((u) => (u.status === 'published' ? capPublicUnit(u, cap, rules, awardPlaces) : u));
}
