// 成績「像不像」這個項目（2026-11-29 使用者要求）：格式照項目預設判斷，不讓使用者逐項設定；
// 打出來的成績不在這個項目常見的範圍，就提醒，能猜到的話給一個建議（例：大隊接力打 4.20 → 是不是 4:20？）。
// 只提醒，不擋存檔（紙本真的就是這樣寫時，照樣可以存）。沒列在下面的項目不檢查。
import { BIG_RELAY, CLASS_RELAY } from './draw';
import { formatMark, itemKind, parseMark } from './results';

/** 常見範圍（徑賽：秒；田賽：公尺）。範圍刻意放寬，只抓明顯打錯的 */
export const MARK_RANGES: Readonly<Record<string, readonly [number, number]>> = {
  '60M': [6, 20],
  '100M': [10, 35],
  '4×100接力': [45, 150],
  [CLASS_RELAY]: [60, 900],
  [BIG_RELAY]: [60, 1200],
  立定跳遠: [0.5, 3.5],
  跳遠: [1, 6.5],
  跳高: [0.5, 2],
  壘球擲遠: [3, 90],
  網球擲遠: [3, 80],
};

export interface MarkWarning {
  /** 給人看的提醒 */
  message: string;
  /** 建議改成的寫法（猜不到 = undefined） */
  fix?: string;
}

const rangeText = (item: string, [lo, hi]: readonly [number, number]) =>
  itemKind(item) === 'field'
    ? `${lo}～${hi} 公尺`
    : lo >= 60
      ? `${lo / 60}～${hi / 60} 分鐘`
      : `${lo}～${hi} 秒`;

/** 檢查一格成績；看不懂、空白、在範圍內、沒有範圍的項目 = null */
export function markWarning(item: string, raw: string): MarkWarning | null {
  const range = MARK_RANGES[item];
  if (!range) return null;
  const value = parseMark(item, raw);
  if (value === null || value === 'invalid') return null;
  const [lo, hi] = range;
  const inRange = (v: number) => v >= lo && v <= hi;
  const s = String(raw).trim();
  // 用「分:秒」記的項目（對列接力、大隊接力）只打數字 420：會當成 420 秒，很可能是 4 分 20 秒，在範圍內也提醒
  const bare = itemKind(item) === 'track' && hi >= 60 && s.match(/^(\d{1,2})(\d{2})$/);
  if (bare && Number(bare[2]) < 60 && inRange(Number(bare[1]) * 60 + Number(bare[2]))) {
    const fix = `${Number(bare[1])}:${bare[2]}`;
    return { message: `「${s}」會當成 ${s} 秒（${formatMark(item, value)}）。是不是 ${fix}？`, fix };
  }
  if (inRange(value)) return null;
  let fix: string | undefined;
  if (itemKind(item) === 'track') {
    // 4.20 → 4:20；420 → 4:20（分和秒之間少打冒號）
    const m = s.match(/^(\d{1,2})[.](\d{2})$/) ?? s.match(/^(\d{1,2})(\d{2})$/);
    if (m && Number(m[2]) < 60 && inRange(Number(m[1]) * 60 + Number(m[2]))) fix = `${Number(m[1])}:${m[2]}`;
  } else if (/^\d{2,3}$/.test(s) && inRange(Number(s) / 100)) {
    // 345 → 3.45（公分少打單位）
    fix = (Number(s) / 100).toFixed(2);
  }
  const shown = formatMark(item, value);
  const unit = itemKind(item) === 'field' ? ' 公尺' : value < 60 ? ' 秒' : '';
  return {
    message: `「${s}」會當成 ${shown}${unit}，不像${item}的成績（通常 ${rangeText(item, range)}）${fix ? `。是不是 ${fix}？` : '，請再確認。'}`,
    fix,
  };
}
