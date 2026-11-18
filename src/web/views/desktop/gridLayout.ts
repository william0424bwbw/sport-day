// 電腦版格狀表的尺寸與座標換算（與舊版相同：每 10 分鐘一格、每格 20px）
import { DAY_END_MIN, DAY_START_MIN, STEP_MINUTES } from '@shared/constants';
import type { ScheduleEvent, Venue } from '@shared/types';

/** 每 10 分鐘的高度（px），1 小時 = 180px（拉高讓 30 分鐘的賽程也放得下時間、項目、裁判三行） */
export const SLOT_HEIGHT = 30;
/** 左側時間軸寬度（px，對應 Tailwind w-16） */
export const TIME_AXIS_WIDTH = 64;
/** 場地欄最小寬度（px） */
export const VENUE_MIN_WIDTH = 145;
/** 新增賽程的預設長度（分鐘，與 createEvent 相同） */
export const NEW_EVENT_MINUTES = 40;

/** 07:00、07:10…16:50，每一列的開始時間 */
export const SLOT_STARTS: number[] = Array.from(
  { length: (DAY_END_MIN - DAY_START_MIN) / STEP_MINUTES },
  (_, i) => DAY_START_MIN + i * STEP_MINUTES,
);

/** 整個時間軸的高度（px） */
export const GRID_HEIGHT = SLOT_STARTS.length * SLOT_HEIGHT;

/** 分鐘 → 距離時間軸頂端的 px */
export function minToY(min: number): number {
  return ((min - DAY_START_MIN) / STEP_MINUTES) * SLOT_HEIGHT;
}

/** 場地欄位的 grid-template-columns（與舊版相同） */
export function venueColumns(count: number): string {
  return `repeat(${Math.max(1, count)}, minmax(${VENUE_MIN_WIDTH}px, 1fr))`;
}

/**
 * 賽程佔用的欄位（舊版：依場地順序取最左到最右，連續橫跨）。
 * 找不到任何場地時放在第一欄。
 */
export function eventColumns(ev: ScheduleEvent, venues: Venue[]): { minCol: number; span: number } {
  const idx = (ev.venueIds || [])
    .map((vid) => venues.findIndex((v) => v.id === vid))
    .filter((i) => i !== -1)
    .sort((a, b) => a - b);
  if (idx.length === 0) return { minCol: 0, span: 1 };
  return { minCol: idx[0], span: idx[idx.length - 1] - idx[0] + 1 };
}

/** 方塊的水平位置（左右各留 5px，與舊版相同） */
export function columnStyle(minCol: number, span: number, count: number): { left: string; width: string } {
  const n = Math.max(1, count);
  const s = Math.max(1, Math.min(span, n - minCol));
  return {
    left: `calc(${(minCol / n) * 100}% + 5px)`,
    width: `calc(${(s / n) * 100}% - 10px)`,
  };
}

// ---- 場地欄寬：依內容自動分配，剛好填滿畫面 ----

/** 沒有相關賽程的場地縮成細條的寬度（px，約 4 個字寬） */
export const COLLAPSED_WIDTH = 56;
/** 一般場地欄的最小寬度（px）；畫面太窄時才會出現水平捲動 */
export const ACTIVE_MIN_WIDTH = 110;
/** 賽程最多的場地，寬度最多是一般場地的幾倍 */
const MAX_WEIGHT = 2;
/** 多幾筆賽程才會到最寬（避免當天只有 2 筆時就變成 2 倍寬） */
const WEIGHT_FULL_AT = 5;

export interface VenueColumn {
  venueId: string;
  /** 縮成細條 */
  collapsed: boolean;
  /** 寬度比重（細條為 0，寬度固定） */
  weight: number;
  /** 這個場地的相關賽程數 */
  count: number;
}

/**
 * 計算每個場地欄的寬度：
 *   - 相關賽程（有篩選時 = 符合篩選的；沒篩選時 = 當天全部）數為 0 的場地縮成細條（使用者手動展開的除外）
 *   - 其他場地依賽程數分配比重：1 筆 = 1，每多 1 筆加一點，WEIGHT_FULL_AT 筆以上 = MAX_WEIGHT
 *   - 全部都沒有相關賽程時，不縮（避免整個畫面都是細條）
 *   - 橫跨大部分場地的全場活動（開幕、閉幕、頒獎典禮）不列入計算：它們照樣畫出來，但不讓每個場地都展開
 */
export function venueLayout(
  venues: Venue[],
  relevant: ScheduleEvent[],
  expanded: ReadonlySet<string> = new Set(),
): VenueColumn[] {
  const counts = new Map<string, number>();
  const wideAt = Math.max(3, Math.ceil(venues.length / 2));
  for (const ev of relevant) {
    const ids = new Set(ev.venueIds || []);
    if (ids.size >= wideAt) continue;
    for (const id of ids) counts.set(id, (counts.get(id) ?? 0) + 1);
  }
  const anyRelevant = venues.some((v) => (counts.get(v.id) ?? 0) > 0);
  return venues.map((v) => {
    const count = counts.get(v.id) ?? 0;
    const collapsed = anyRelevant && count === 0 && !expanded.has(v.id);
    // 依「絕對筆數」：1 筆 = 1 … WEIGHT_FULL_AT 筆以上 = MAX_WEIGHT；手動展開的空場地 = 1
    const weight = collapsed
      ? 0
      : 1 + ((Math.min(Math.max(count, 1), WEIGHT_FULL_AT) - 1) / (WEIGHT_FULL_AT - 1)) * (MAX_WEIGHT - 1);
    return { venueId: v.id, collapsed, weight: Math.round(weight * 100) / 100, count };
  });
}

/** grid-template-columns：細條固定寬、其他依比重分配 */
export function layoutTemplate(cols: VenueColumn[]): string {
  if (cols.length === 0) return '1fr';
  return cols.map((c) => (c.collapsed ? `${COLLAPSED_WIDTH}px` : `minmax(0, ${c.weight}fr)`)).join(' ');
}

/** 整個格狀表的最小寬度（不含時間軸） */
export function layoutMinWidth(cols: VenueColumn[]): number {
  return cols.reduce((sum, c) => sum + (c.collapsed ? COLLAPSED_WIDTH : ACTIVE_MIN_WIDTH), 0);
}

/**
 * 依欄寬計算方塊的水平位置（CSS calc，與 layoutTemplate 一致）：
 *   left = 前面細條總寬 + (前面比重 / 總比重) × (100% − 全部細條總寬)
 */
export function layoutColumnStyle(
  cols: VenueColumn[],
  minCol: number,
  span: number,
): { left: string; width: string } {
  const n = cols.length;
  if (n === 0) return { left: '5px', width: 'calc(100% - 10px)' };
  const start = Math.max(0, Math.min(minCol, n - 1));
  const end = Math.max(start, Math.min(start + Math.max(1, span), n));
  const totalFixed = cols.reduce((s, c) => s + (c.collapsed ? COLLAPSED_WIDTH : 0), 0);
  const totalWeight = cols.reduce((s, c) => s + c.weight, 0) || 1;
  const sum = (from: number, to: number) => {
    let fixed = 0;
    let weight = 0;
    for (let i = from; i < to; i++) {
      if (cols[i].collapsed) fixed += COLLAPSED_WIDTH;
      else weight += cols[i].weight;
    }
    return { fixed, ratio: weight / totalWeight };
  };
  const before = sum(0, start);
  const inside = sum(start, end);
  const flex = `(100% - ${totalFixed}px)`;
  return {
    left: `calc(${before.fixed}px + ${flex} * ${before.ratio.toFixed(6)} + 5px)`,
    width: `calc(${inside.fixed}px + ${flex} * ${inside.ratio.toFixed(6)} - 10px)`,
  };
}

/** 每個場地欄的最大寬度（px）：只有一兩個場地有賽程時，不要撐滿整個畫面 */
export const ACTIVE_MAX_WIDTH = 380;

/** 整個格狀表的最大寬度（不含時間軸）；超過的部分留白在右側 */
export function layoutMaxWidth(cols: VenueColumn[]): number {
  return cols.reduce((sum, c) => sum + (c.collapsed ? COLLAPSED_WIDTH : ACTIVE_MAX_WIDTH), 0);
}
