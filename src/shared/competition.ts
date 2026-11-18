// 競賽資料：班級、積分規則（之後還有競賽項目、選手名單、成績）。
// 班級數與積分規則存在專案設定（settings.classCounts、settings.scoringRules），不需要 migration。
// 班級一律用三碼表示：年級 + 兩位數班號，例如 601、510。舊檔案裡的各種寫法用 normalizeClass 統一。
import type { ProjectSettings } from './types';

export interface Grade {
  /** 1～6 */
  n: number;
  /** 一年級…六年級（同時也是受眾積木的 id） */
  label: string;
}

const DIGITS = '一二三四五六';
export const GRADES: Grade[] = [...DIGITS].map((d, i) => ({ n: i + 1, label: `${d}年級` }));

/** 一個年級最多幾班 */
export const MAX_CLASSES = 30;

/** 年級 + 班號 → 三碼班級，例如 (6, 1) → 601 */
export const classCode = (grade: number, no: number) => `${grade}${String(no).padStart(2, '0')}`;

/** 三碼班級的年級，例如 601 → 6 */
export const gradeOfClass = (code: string) => Number(code.slice(0, -2));

/** 各年級班級數（沒設定過 = 0，表示還沒設定） */
export function classCountsOf(settings: ProjectSettings | undefined): Record<number, number> {
  const raw = settings?.classCounts;
  const out: Record<number, number> = {};
  for (const g of GRADES) {
    const v = raw && typeof raw === 'object' ? (raw as Record<string, unknown>)[String(g.n)] : undefined;
    out[g.n] = typeof v === 'number' && Number.isInteger(v) && v >= 0 ? Math.min(v, MAX_CLASSES) : 0;
  }
  return out;
}

/** 某年級的全部班級（三碼） */
export function classesOfGrade(settings: ProjectSettings | undefined, grade: number): string[] {
  const count = classCountsOf(settings)[grade] ?? 0;
  return Array.from({ length: count }, (_, i) => classCode(grade, i + 1));
}

const CN_NUM: Record<string, number> = { 一: 1, 二: 2, 三: 3, 四: 4, 五: 5, 六: 6, 七: 7, 八: 8, 九: 9, 十: 10 };

/** 「1」「01」「十一」「十」→ 數字 */
function parseNo(s: string): number | null {
  if (/^\d+$/.test(s)) return Number(s);
  if (/^十[一二三四五六七八九]?$/.test(s)) return 10 + (s.length > 1 ? CN_NUM[s[1]] : 0);
  if (/^[二三]十[一二三四五六七八九]?$/.test(s)) return CN_NUM[s[0]] * 10 + (s.length > 2 ? CN_NUM[s[2]] : 0);
  if (s.length === 1 && CN_NUM[s]) return CN_NUM[s];
  return null;
}

/**
 * 各種班級寫法 → 三碼班級；看不懂時回傳 null。
 *   601、6年01班、6年1班、六年1班、六年01班、一年02班、六年一班、6-1、6年級1班
 */
export function normalizeClass(input: string): string | null {
  const s = String(input ?? '').replace(/\s/g, '');
  if (!s) return null;
  // 三碼數字：601、510
  let m = s.match(/^([1-6])(\d{2})$/);
  if (m) return Number(m[2]) > 0 ? s : null;
  // 年級 + 班號：6年01班、六年1班、6年級1班、6-1、6年1
  m = s.match(/^([1-6一二三四五六])(?:年級?|-|－)([0-9]{1,2}|[一二三四五六七八九十]{1,3})班?$/);
  if (!m) return null;
  const grade = /\d/.test(m[1]) ? Number(m[1]) : CN_NUM[m[1]];
  const no = parseNo(m[2]);
  if (!grade || !no || no > MAX_CLASSES) return null;
  return classCode(grade, no);
}

// ---- 積分規則 ----

export interface ScoringRule {
  id: string;
  label: string;
  /** 第 1 名、第 2 名…的分數 */
  points: number[];
}

/** 學校積分辦法（107 週年校慶運動會競賽規則）：沒設定過時的預設值 */
export const DEFAULT_SCORING_RULES: ScoringRule[] = [
  { id: 'individual6', label: '個人項目（取前六名）', points: [7, 5, 4, 3, 2, 1] },
  { id: 'individual4', label: '個人項目（取前四名）', points: [5, 3, 2, 1] },
  { id: 'team4', label: '團體項目（取前四名）', points: [10, 6, 4, 2] },
];

/** 同分時的比法（固定，顯示在設定頁） */
export const TIEBREAK_NOTE = '學年總積分相同時，依金牌、銀牌、銅牌的順序比牌數，多者勝。';

export const MAX_PLACES = 12;

const isRule = (r: unknown): r is ScoringRule =>
  Boolean(r) &&
  typeof (r as ScoringRule).id === 'string' &&
  typeof (r as ScoringRule).label === 'string' &&
  Array.isArray((r as ScoringRule).points) &&
  (r as ScoringRule).points.every((p) => typeof p === 'number' && p >= 0);

export function scoringRulesOf(settings: ProjectSettings | undefined): ScoringRule[] {
  const list = settings?.scoringRules;
  if (!Array.isArray(list)) return DEFAULT_SCORING_RULES;
  return list.filter(isRule);
}

/** 「7,5,4,3,2,1」「7 5 4」「7、5、4」→ [7,5,4]；有看不懂的回傳 null */
export function parsePoints(text: string): number[] | null {
  const parts = text
    .split(/[\s,，、.．/]+/)
    .map((p) => p.trim())
    .filter(Boolean);
  if (parts.length === 0 || parts.length > MAX_PLACES) return null;
  const nums = parts.map(Number);
  return nums.every((n) => Number.isFinite(n) && n >= 0 && n <= 1000) ? nums : null;
}
