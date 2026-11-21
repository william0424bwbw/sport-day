// 決賽抽籤（純函式，前端與測試共用；設計見 docs/results.md「決賽抽籤與公布道次」）
// 預賽成績公布後，組長（管理者）在決賽的成績登錄畫面按「決賽抽籤」：
//   系統把決賽名單（預賽晉級者）隨機分到各組、各道（和抽籤分組的「電腦抽」同一套分組方式：
//   人數超過一組的道數就分多組、平均分、前面的組多一人）→ 管理者確認、可重抽或手動改 → 按「公布決賽道次」才公開給導師。
import { heatLaneSlots, MAX_LANES, shuffle } from './draw';
import { compareRows, rowFilled } from './results';
import type { ResultRow, ResultUnit } from './resultTypes';

/**
 * 決賽抽籤：把決賽名單洗亂後依序分組、分道，回傳排好組道的列（依組、道排序；成績、狀態、名次不動）。
 * 只有一組時不寫組（heat = null，畫面寫「第3道」）；分多組時寫組（「第2組第3道」）。
 */
export function drawFinalLanes(rows: ResultRow[], lanes: number, random: () => number = Math.random): ResultRow[] {
  const n = Math.max(1, Math.min(MAX_LANES, Math.floor(lanes) || 1));
  const order = shuffle(rows, random);
  const slots = heatLaneSlots(order.length, n, random);
  const oneHeat = slots.every((s) => s.heat === 1);
  return order
    .map((r, i) => {
      const s = slots[i];
      return { ...r, heat: s && !oneHeat ? s.heat : null, lane: s ? s.lane : null };
    })
    .sort(compareRows);
}

/**
 * 不能抽籤的原因（可以抽 = null）：
 *   決賽成績已公布、已經有決賽成績（避免抽籤蓋掉比賽後的紀錄；要改道次請直接在表格修改）、還沒有決賽名單。
 */
export function finalDrawBlocked(unit: Pick<ResultUnit, 'status'> | undefined, rows: ResultRow[]): string | null {
  if (unit?.status === 'published') return '決賽成績已經公布，不能再抽籤。';
  if (rows.some(rowFilled)) return '已經有決賽成績，不能再抽籤（會打亂已經比完的紀錄）。要改道次請直接在表格的「組-道」修改。';
  if (rows.length === 0) return '還沒有決賽名單：預賽成績儲存後才能抽籤。';
  return null;
}

export interface FinalLaneIssues {
  /** 還沒有道次的人（key） */
  missing: string[];
  /** 和別人同一組同一道的人（key） */
  duplicate: string[];
}

/** 公布道次前的檢查：有人沒有道次、兩個人在同一組同一道（沒寫組當作第 1 組） */
export function finalLaneIssues(rows: ResultRow[]): FinalLaneIssues {
  const missing = rows.filter((r) => r.lane === null || !(r.lane > 0)).map((r) => r.key);
  const seen = new Map<string, string[]>();
  for (const r of rows) {
    if (r.lane === null || !(r.lane > 0)) continue;
    const at = `${r.heat ?? 1}-${r.lane}`;
    seen.set(at, [...(seen.get(at) ?? []), r.key]);
  }
  const duplicate = [...seen.values()].filter((keys) => keys.length > 1).flat();
  return { missing, duplicate };
}

/** 決賽道次是不是公開給所有人：決賽成績已公布，或管理者按了「公布決賽道次」 */
export const finalLanesPublic = (unit: Pick<ResultUnit, 'status' | 'lanesPublishedAt'> | undefined): boolean =>
  Boolean(unit && (unit.status === 'published' || unit.lanesPublishedAt));

/** 抽籤展示的一步：揭曉一位（一隊）的組道 */
export interface FinalDrawStep {
  key: string;
  classCode: string;
  /** null = 只有一組 */
  heat: number | null;
  lane: number;
}

/**
 * 抽籤展示（投影用）：結果在動畫開始前就用 drawFinalLanes 決定好，動畫只是呈現。
 * rows = 排好組道的列（存檔用）；steps = 依原本名單順序（預賽名次）一位一位揭曉的順序。
 */
export function finalDrawShow(
  rows: ResultRow[],
  lanes: number,
  random: () => number = Math.random,
): { rows: ResultRow[]; steps: FinalDrawStep[] } {
  const drawn = drawFinalLanes(rows, lanes, random);
  const byKey = new Map(drawn.map((r) => [r.key, r]));
  const steps: FinalDrawStep[] = [];
  for (const r of rows) {
    const d = byKey.get(r.key);
    if (d && d.lane !== null) steps.push({ key: r.key, classCode: r.classCode, heat: d.heat, lane: d.lane });
  }
  return { rows: drawn, steps };
}

/** 組道的文字：第2組第3道、第3道 */
export const finalLaneText = (heat: number | null, lane: number | null): string =>
  lane === null ? '—' : heat !== null ? `第${heat}組第${lane}道` : `第${lane}道`;
