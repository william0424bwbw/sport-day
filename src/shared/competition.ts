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
  /** 預設套用這條規則的項目（例：跳高、跳遠用前四名）；沒列到的項目：團體 team4、個人 individual6（見 shared/results.ts ruleFor） */
  items?: string[];
}

/** 學校積分辦法（107 週年校慶運動會競賽規則）：沒設定過時的預設值 */
export const DEFAULT_SCORING_RULES: ScoringRule[] = [
  { id: 'individual6', label: '個人項目（取前六名）', points: [7, 5, 4, 3, 2, 1] },
  { id: 'individual4', label: '個人項目（取前四名）', points: [5, 3, 2, 1], items: ['跳高', '跳遠'] },
  { id: 'team4', label: '團體項目（取前四名）', points: [10, 6, 4, 2] },
];

/**
 * 同名次的分數：把並列者佔掉的名次分數加起來平均分攤（使用者 12/17）。
 * 例：5-3-2-1 三人並列第 1 → (5+3+2)/3 ≈ 3.33；三人並列第 2 → (3+2+1)/3 = 2。超出規則的名次算 0 分。不先進位。
 */
export function tiedPoints(points: number[], place: number, count: number): number {
  const n = Math.max(1, count);
  let sum = 0;
  for (let i = 0; i < n; i++) sum += points[place - 1 + i] ?? 0;
  return sum / n;
}

/** 分數顯示：最多到小數第 2 位，不補 0（3.33、2、3.5） */
export function formatPoints(n: number): string {
  return String(Math.round(n * 100) / 100);
}

/** 比較積分用：去掉浮點誤差（10/3 加三次不會變 9.9999…） */
export function samePoints(a: number, b: number): boolean {
  return Math.abs(a - b) < 1e-6;
}

/** 同分時的比法（固定，顯示在設定頁） */
export const TIEBREAK_NOTE = '學年總積分相同時，依金牌、銀牌、銅牌的順序比牌數，多者勝。';

export const MAX_PLACES = 12;

const isRule = (r: unknown): r is ScoringRule =>
  Boolean(r) &&
  typeof (r as ScoringRule).id === 'string' &&
  typeof (r as ScoringRule).label === 'string' &&
  Array.isArray((r as ScoringRule).points) &&
  (r as ScoringRule).points.every((p) => typeof p === 'number' && p >= 0) &&
  ((r as ScoringRule).items === undefined || (Array.isArray((r as ScoringRule).items) && (r as ScoringRule).items!.every((x) => typeof x === 'string')));

export function scoringRulesOf(settings: ProjectSettings | undefined): ScoringRule[] {
  const list = settings?.scoringRules;
  if (!Array.isArray(list)) return DEFAULT_SCORING_RULES;
  return list.filter(isRule);
}

// ---- 頒獎名單取前幾名 ----

/** 頒獎名單最多取幾名（設定的上限） */
export const MAX_AWARD_PLACES = 20;

/**
 * 頒獎名單（和成績公告的名次表）取前幾名（settings.awardPlaces）。沒設定的層級往下一層找：
 *   項目（byItem，例如「壘球擲遠」）→ 積分規則（byRule，規則 id）→ 全部項目（all）→ 該項目積分規則的名次數（預設）。
 * 只影響「列出幾名」，不影響積分：超過積分規則名次數的名次得 0 分。
 */
export interface AwardPlacesConfig {
  all?: number;
  byRule: Record<string, number>;
  byItem: Record<string, number>;
  /** true = 名次不限（成績登錄可以排到最後一名）；沒有 = 鎖定：決賽名次只排到得獎名次（見 shared/results.ts placeLimitOfUnit） */
  unlocked?: boolean;
}

const isPlaces = (v: unknown): v is number => typeof v === 'number' && Number.isInteger(v) && v >= 1 && v <= MAX_AWARD_PLACES;

function placesMap(raw: unknown): Record<string, number> {
  const out: Record<string, number> = {};
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return out;
  for (const [k, v] of Object.entries(raw as Record<string, unknown>)) if (k && isPlaces(v)) out[k] = v;
  return out;
}

/** 頒獎名單取前幾名的設定；不合格的值略過（= 沒設定） */
export function awardPlacesOf(settings: ProjectSettings | undefined): AwardPlacesConfig {
  const raw = settings?.awardPlaces;
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return { byRule: {}, byItem: {} };
  const r = raw as Record<string, unknown>;
  return {
    ...(isPlaces(r.all) ? { all: r.all } : {}),
    byRule: placesMap(r.byRule),
    byItem: placesMap(r.byItem),
    ...(r.unlocked === true ? { unlocked: true } : {}),
  };
}

/** 設定 → 存進 settings 的值（都沒設定 = undefined，settings 不留這個屬性） */
export function awardPlacesSetting(c: AwardPlacesConfig): Partial<AwardPlacesConfig> | undefined {
  const out: Partial<AwardPlacesConfig> = {};
  if (c.all !== undefined) out.all = c.all;
  if (Object.keys(c.byRule).length) out.byRule = c.byRule;
  if (Object.keys(c.byItem).length) out.byItem = c.byItem;
  if (c.unlocked) out.unlocked = true;
  return Object.keys(out).length ? out : undefined;
}

/** 某項目、某積分規則的頒獎名單取前幾名：項目 → 規則 → 全部 → 規則的名次數 */
export function awardPlacesFor(c: AwardPlacesConfig | undefined, item: string, rule: Pick<ScoringRule, 'id' | 'points'>): number {
  return c?.byItem[item] ?? c?.byRule[rule.id] ?? c?.all ?? rule.points.length;
}

/** 頒獎梯次手動指定的「其他」 */
export const AWARD_OTHER = 'other';

/** 頒獎梯次手動指定：比賽單位 id → 頒獎賽程 id 或 AWARD_OTHER；不合格的值略過 */
export function awardSlotsOf(settings: ProjectSettings | undefined): Record<string, string> {
  const raw = settings?.awardSlots;
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return {};
  const out: Record<string, string> = {};
  for (const [k, v] of Object.entries(raw as Record<string, unknown>)) if (k && typeof v === 'string' && v) out[k] = v;
  return out;
}

/** 大隊接力一班的顏色（沒填 = 空字串） */
export interface BigRelayColors {
  baton: string;
  bib: string;
}

/** 大隊接力一個年級的設定：每班幾人（沒填 null）、各班棒子／號碼衣顏色 */
export interface BigRelayGrade {
  count: number | null;
  colors: Record<string, BigRelayColors>;
}

export const BIG_RELAY_COLOR_MAX = 12;
export const BIG_RELAY_COUNT_MAX = 60;

/** 大隊接力設定（settings.bigRelay）：年級 → 設定；不合格的值略過，顏色都沒填的班不列 */
export function bigRelayOf(settings: ProjectSettings | undefined): Record<number, BigRelayGrade> {
  const raw = settings?.bigRelay;
  const out: Record<number, BigRelayGrade> = {};
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return out;
  const text = (v: unknown) => (typeof v === 'string' ? v.trim().slice(0, BIG_RELAY_COLOR_MAX) : '');
  for (const [k, v] of Object.entries(raw as Record<string, unknown>)) {
    const grade = Number(k);
    if (!GRADES.some((g) => g.n === grade) || !v || typeof v !== 'object') continue;
    const r = v as { count?: unknown; colors?: unknown };
    const count = typeof r.count === 'number' && Number.isInteger(r.count) && r.count >= 1 && r.count <= BIG_RELAY_COUNT_MAX ? r.count : null;
    const colors: Record<string, BigRelayColors> = {};
    if (r.colors && typeof r.colors === 'object' && !Array.isArray(r.colors)) {
      for (const [cls, c] of Object.entries(r.colors as Record<string, unknown>)) {
        if (!c || typeof c !== 'object') continue;
        const baton = text((c as { baton?: unknown }).baton);
        const bib = text((c as { bib?: unknown }).bib);
        if (baton || bib) colors[cls] = { baton, bib };
      }
    }
    if (count !== null || Object.keys(colors).length) out[grade] = { count, colors };
  }
  return out;
}

/** 一個年級的大隊接力設定 → 存進 settings.bigRelay 的格式（空的欄位不存） */
export function bigRelaySetting(g: BigRelayGrade): { count?: number; colors?: Record<string, { baton?: string; bib?: string }> } {
  const colors: Record<string, { baton?: string; bib?: string }> = {};
  for (const [cls, c] of Object.entries(g.colors)) {
    const baton = c.baton.trim().slice(0, BIG_RELAY_COLOR_MAX);
    const bib = c.bib.trim().slice(0, BIG_RELAY_COLOR_MAX);
    if (baton || bib) colors[cls] = { ...(baton && { baton }), ...(bib && { bib }) };
  }
  return { ...(g.count !== null && { count: g.count }), ...(Object.keys(colors).length && { colors }) };
}

/** 老師畫面的顏色短句：{紅, 黃} → ['紅棒', '黃衣']（已經寫「棒」「衣」的不重複加） */
export function bigRelayColorTexts(c: BigRelayColors | undefined): string[] {
  if (!c) return [];
  const add = (v: string, suffix: string) => (v ? (v.endsWith(suffix) ? v : `${v}${suffix}`) : '');
  return [add(c.baton, '棒'), add(c.bib, '衣')].filter(Boolean);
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

// ---- 成績記錄表的大會名稱、田賽規則 ----

export const MEET_NAME_MAX = 40;
export const FIELD_RULE_TEXT_MAX = 60;

/** 成績記錄表標題前面的大會名稱（settings.meetName，例「107週年校慶運動會」）；沒填 = 空字串 */
export function meetNameOf(settings: ProjectSettings | undefined): string {
  const v = settings?.meetName;
  return typeof v === 'string' ? v.trim().slice(0, MEET_NAME_MAX) : '';
}

/** 有田賽記錄表規則的項目（後台「設定 → 田賽記錄表規則」一個項目一格） */
export const FIELD_RULE_ITEMS = ['立定跳遠', '跳遠', '網球擲遠', '壘球擲遠', '跳高'] as const;

/** 各田賽項目自訂的規則文字（settings.fieldRuleTexts）；空的、不合格的略過 */
export function fieldRuleTextsOf(settings: ProjectSettings | undefined): Record<string, string> {
  const raw = settings?.fieldRuleTexts;
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return {};
  const out: Record<string, string> = {};
  for (const [k, v] of Object.entries(raw as Record<string, unknown>)) {
    const text = typeof v === 'string' ? v.trim().slice(0, FIELD_RULE_TEXT_MAX) : '';
    if (k && text) out[k] = text;
  }
  return out;
}

/** 田賽記錄表規則的預設文字：擲遠「熱身試擲1次，正式比賽擲3次，取{N}名。」，跳遠類「…試跳…」，跳高只寫取幾名 */
export function defaultFieldRuleText(item: string): string {
  if (item.includes('擲')) return '熱身試擲1次，正式比賽擲3次，取{N}名。';
  if (item === '跳高') return '取{N}名。';
  return '熱身試跳1次，正式比賽跳3次，取{N}名。';
}

/** 田賽記錄表的規則文字：自訂的（沒填用預設），{N} 換成取幾名 */
export function fieldRuleText(item: string, places: number, custom: Record<string, string> = {}): string {
  return (custom[item] || defaultFieldRuleText(item)).replace(/\{N\}/g, String(places));
}

/** 分隊接力（例 4×100 接力）號碼背心顏色的長度上限、筆數上限 */
export const RELAY_BIB_MAX = 12;
export const RELAY_BIBS_LIMIT = 600;

/**
 * 分隊接力（例 4×100 接力）各隊號碼背心顏色（settings.relayBibs，抽籤分組輸入）：抽籤格 id（例 601-4×100接力-女-1）→ 顏色。
 * 和大隊接力的背心分開（使用者 12/7：400 接力是不同的背心）。不合格、空白的略過。
 */
export function relayBibsOf(settings: ProjectSettings | undefined): Record<string, string> {
  const raw = settings?.relayBibs;
  const out: Record<string, string> = {};
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return out;
  for (const [id, v] of Object.entries(raw as Record<string, unknown>)) {
    const color = typeof v === 'string' ? v.trim().slice(0, RELAY_BIB_MAX) : '';
    if (color) out[id] = color;
  }
  return out;
}
