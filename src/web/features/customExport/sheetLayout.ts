// 自訂匯出的版面微調：字級、紙張方向、縮成一頁、欄寬（拖拉）。
// 只存在這台電腦（localStorage），不寫入資料庫；讀寫失敗時用預設值。
export type FontSize = 'small' | 'medium' | 'large';

export interface SheetLayout {
  font: FontSize;
  landscape: boolean;
  /** 像 Excel 的「調整成一頁」：整張表等比例縮小到一張 A4 */
  fit: boolean;
  /** 欄寬（百分比，總和 100），key 是表頭文字用 | 串起來 */
  widths: Record<string, number[]>;
}

export const DEFAULT_LAYOUT: SheetLayout = { font: 'medium', landscape: false, fit: false, widths: {} };

export const FONT_PX: Record<FontSize, number> = { small: 11, medium: 12, large: 14 };
export const FONT_LABEL: Record<FontSize, string> = { small: '小', medium: '中', large: '大' };

const STORAGE_KEY = 'sport-day:custom-export-layout';

export function loadLayout(): SheetLayout {
  try {
    const raw = JSON.parse(localStorage.getItem(STORAGE_KEY) || 'null');
    if (!raw || typeof raw !== 'object') return DEFAULT_LAYOUT;
    return {
      font: raw.font in FONT_PX ? raw.font : DEFAULT_LAYOUT.font,
      landscape: raw.landscape === true,
      fit: raw.fit === true,
      widths: raw.widths && typeof raw.widths === 'object' ? raw.widths : {},
    };
  } catch {
    return DEFAULT_LAYOUT;
  }
}

export function saveLayout(layout: SheetLayout) {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(layout));
  } catch {
    // 私密視窗等情況存不了，不影響使用
  }
}

export const widthKey = (header: string[]) => header.join('|');

/** 每一欄最窄幾 %（避免拖到看不見） */
export const MIN_COL_PCT = 4;

/**
 * 拖拉第 i 欄的右邊線 deltaPct（%）：第 i 欄變寬、右邊那欄變窄，其他欄不動，總和不變。
 * 最後一欄沒有右邊線，原樣回傳。
 */
export function resizeColumns(widths: number[], i: number, deltaPct: number, min = MIN_COL_PCT): number[] {
  if (i < 0 || i >= widths.length - 1) return widths;
  const pair = widths[i] + widths[i + 1];
  const left = Math.min(Math.max(widths[i] + deltaPct, min), pair - min);
  const next = [...widths];
  next[i] = round(left);
  next[i + 1] = round(pair - left);
  return next;
}

const round = (n: number) => Math.round(n * 100) / 100;

/** 量到的各欄寬度（px）換成百分比 */
export function toPercents(px: number[]): number[] {
  const total = px.reduce((a, b) => a + b, 0);
  if (total <= 0) return px.map(() => round(100 / px.length));
  return px.map((w) => round((w / total) * 100));
}

/** A4 扣掉邊界後的內容區（px）：直式邊界 12mm、橫式 10mm（同 A4Preview 與 @page） */
const MM_PX = 96 / 25.4;
export function pageContentPx(landscape: boolean): { width: number; height: number } {
  return landscape
    ? { width: 277 * MM_PX, height: (190 - 3) * MM_PX }
    : { width: 186 * MM_PX, height: (273 - 3) * MM_PX };
}

/**
 * 縮成一頁的比例：內容用 width/scale 的寬度排版、再縮小 scale 倍，要塞進 height。
 * 變寬後折行變少、高度變矮，所以多算幾次讓比例收斂。measure(寬度) 回傳那個寬度下的高度。
 */
export function fitScale(measure: (width: number) => number, width: number, height: number): { scale: number; height: number } {
  let scale = 1;
  let h = measure(width);
  for (let k = 0; k < 8 && h * scale > height; k++) {
    // 無條件捨去到千分位，確保縮完一定放得下
    scale = Math.floor(Math.min(scale, height / h) * 1000) / 1000;
    h = measure(width / scale);
  }
  return { scale, height: h };
}
