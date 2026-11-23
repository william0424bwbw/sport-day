// 決賽排道的方式（純函式，前端與測試共用；設計見 docs/results.md「決賽依預賽名次排道」）
// 預賽只抽籤；決賽有兩種排道方式（settings.finalLaneRule）：
//   rank（預設）：依預賽名次排道，跑得快的放中間，例「第 1 名→第 3 道、第 2 名→第 4 道…」，順序由管理者自己輸入、可以臨時改
//   draw：沿用「決賽抽籤」（電腦隨機分道、抽籤展示）
// 兩種方式排好後，都要管理者按「公布決賽道次」導師才看得到。
import { MAX_LANES } from './draw';
import { compareRows, rankRows, rowFilled } from './results';
import type { ResultRow, ResultUnit } from './resultTypes';
import type { ProjectSettings } from './types';

export type FinalLaneMode = 'rank' | 'draw';

export interface FinalLaneRule {
  mode: FinalLaneMode;
  /** 第 1 名、第 2 名…排第幾道（每一道只能用一次） */
  order: number[];
}

/** 預設：第1名→3道、第2名→4道、第3名→2道、第4名→5道、第5名→1道、第6名→6道 */
export const DEFAULT_LANE_ORDER: readonly number[] = [3, 4, 2, 5, 6, 1];

/** 排道規則最多幾個名次（= 最多幾道） */
export const MAX_RULE_LANES = MAX_LANES;

/** 排道順序有問題時的說明（沒問題 = null）：至少 1 個名次、道次是 1～12 的整數、每一道只能用一次 */
export function laneOrderError(order: unknown): string | null {
  if (!Array.isArray(order) || order.length === 0) return '至少要排 1 個名次。';
  if (order.length > MAX_RULE_LANES) return `最多 ${MAX_RULE_LANES} 個名次。`;
  for (const [i, v] of order.entries()) {
    if (typeof v !== 'number' || !Number.isInteger(v) || v < 1 || v > MAX_RULE_LANES) return `第 ${i + 1} 名的道次要是 1～${MAX_RULE_LANES}。`;
  }
  const seen = new Map<number, number>();
  for (const [i, v] of (order as number[]).entries()) {
    const first = seen.get(v);
    if (first !== undefined) return `第 ${first + 1} 名和第 ${i + 1} 名都排在第 ${v} 道，每一道只能用一次。`;
    seen.set(v, i);
  }
  return null;
}

/** 設定裡的排道方式；沒設定或不合格的部分用預設（依名次、3 4 2 5 1 6） */
export function finalLaneRuleOf(settings: ProjectSettings | undefined): FinalLaneRule {
  const raw = settings?.finalLaneRule;
  const r = raw && typeof raw === 'object' && !Array.isArray(raw) ? (raw as { mode?: unknown; order?: unknown }) : {};
  const mode: FinalLaneMode = r.mode === 'draw' ? 'draw' : 'rank';
  const order = laneOrderError(r.order) === null ? [...(r.order as number[])] : [...DEFAULT_LANE_ORDER];
  return { mode, order };
}

/** 規則的文字：第1名→3道、第2名→4道… */
export const laneOrderText = (order: readonly number[]): string => order.map((lane, i) => `第${i + 1}名→${lane}道`).join('、');

export interface RankLanesResult {
  /** 排好組道的列（依組、道排序；成績、狀態、名次不動） */
  rows: ResultRow[];
  /** 預賽同名次的人（每一組是一群 key）：依決賽名單原本的順序排，請管理者確認 */
  ties: string[][];
  /** 在預賽找不到名次的人（key）：排在最後 */
  unranked: string[];
}

/**
 * 依預賽名次排決賽道次：
 *   1. 決賽名單依預賽名次排（同名次依競賽規則「依分組先後順序排定」：預賽前面組別的先，同一組再依決賽名單原本的順序；ties 列出來提醒）。
 *   2. 人數不超過規則的名次數：一組，第 1 名排 order[0] 道、第 2 名排 order[1] 道…（heat = null）。
 *   3. 人數超過：平均分成幾組（前面的組多一人），第 1 組是名次最前面的，每組再依規則排道。
 */
export function rankFinalLanes(item: string, heatRows: ResultRow[], finalRows: ResultRow[], order: readonly number[]): RankLanesResult {
  const lanes = laneOrderError(order) === null ? order : DEFAULT_LANE_ORDER;
  const ranks = rankRows(item, heatRows);
  const placeOf = (key: string) => ranks[key]?.place ?? null;
  const heatOf = new Map(heatRows.map((r) => [r.key, r.heat ?? Infinity]));
  const sorted = finalRows
    .map((r, i) => ({ r, i, p: placeOf(r.key), h: heatOf.get(r.key) ?? Infinity }))
    .sort((a, b) => (a.p ?? Infinity) - (b.p ?? Infinity) || a.h - b.h || a.i - b.i);

  const byPlace = new Map<number, string[]>();
  for (const x of sorted) if (x.p !== null) byPlace.set(x.p, [...(byPlace.get(x.p) ?? []), x.r.key]);
  const ties = [...byPlace.values()].filter((keys) => keys.length > 1);
  const unranked = sorted.filter((x) => x.p === null).map((x) => x.r.key);

  const n = sorted.length;
  const heats = Math.max(1, Math.ceil(n / lanes.length));
  const base = Math.floor(n / heats);
  const extra = n % heats;
  const out: ResultRow[] = [];
  let k = 0;
  for (let h = 0; h < heats; h++) {
    const size = base + (h < extra ? 1 : 0);
    for (let j = 0; j < size; j++, k++) {
      out.push({ ...sorted[k].r, heat: heats > 1 ? h + 1 : null, lane: lanes[j] });
    }
  }
  return { rows: out.sort(compareRows), ties, unranked };
}

/**
 * 不能依名次排道的原因（可以排 = null）：決賽成績已公布、已經有決賽成績（避免蓋掉比賽後的紀錄）、還沒有決賽名單、沒有預賽成績。
 */
export function rankLanesBlocked(unit: Pick<ResultUnit, 'status'> | undefined, rows: ResultRow[], heatUnit: Pick<ResultUnit, 'rows'> | undefined): string | null {
  if (unit?.status === 'published') return '決賽成績已經公布，不能重新排道。';
  if (rows.some(rowFilled)) return '已經有決賽成績，不能重新排道（會打亂已經比完的紀錄）。要改道次請直接在表格的「組-道」修改。';
  if (rows.length === 0) return '還沒有決賽名單：預賽成績儲存後才能排道。';
  if (!heatUnit || !heatUnit.rows.some(rowFilled)) return '預賽還沒有成績，不能依名次排道。';
  return null;
}
