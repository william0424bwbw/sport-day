// 大隊接力播報卡（2026-11-29 使用者要求）：比賽進行中，司令台主持人照著念「第 1 道 紅棒・黃衣 601」炒熱氣氛。
// 道次來自抽籤分組（大隊接力那一格的組道），顏色來自抽籤分組頁輸入的棒子／號碼衣（settings.bigRelay）。
import { BIG_RELAY, drawId, parseDrawCode } from './draw';
import type { BigRelayGrade } from './competition';
import { dayRelation, type DayLike } from './meetDate';
import type { ScheduleEvent } from './types';

export interface BigRelayLine {
  classCode: string;
  heat: number | null;
  /** 沒抽道次 = null（排在最後） */
  lane: number | null;
  baton: string;
  bib: string;
}

/** 一個年級的出場順序：依組、道排；沒抽道次的班排在最後（依班級） */
export function bigRelayLineup(
  classes: readonly string[],
  codes: Record<string, string>,
  setting: BigRelayGrade | undefined,
): BigRelayLine[] {
  const lines = classes.map((cls) => {
    const c = parseDrawCode(codes[drawId(cls, BIG_RELAY, '全', 1)] ?? '');
    const pos = c && c !== 'invalid' ? c : null;
    const color = setting?.colors[cls];
    return {
      classCode: cls,
      heat: pos?.heat ?? null,
      lane: pos?.lane ?? null,
      baton: color?.baton ?? '',
      bib: color?.bib ?? '',
    };
  });
  return lines.sort(
    (a, b) =>
      (a.lane === null ? 1 : 0) - (b.lane === null ? 1 : 0) ||
      (a.heat ?? 0) - (b.heat ?? 0) ||
      (a.lane ?? 0) - (b.lane ?? 0) ||
      a.classCode.localeCompare(b.classCode),
  );
}

/** 全形空白：念的時候停頓 */
const GAP = '　';

/** 念的那一句：第 1 組第 3 道 紅棒・黃衣 601 */
export function bigRelayLineText(l: BigRelayLine, withHeat: boolean): string {
  const pos =
    l.lane === null
      ? '（還沒抽道次）'
      : `${withHeat && l.heat !== null ? `第 ${l.heat} 組` : ''}第 ${l.lane} 道`;
  const colors = [l.baton && `${l.baton}棒`, l.bib && `${l.bib}衣`].filter(Boolean).join('・');
  return `${pos}${GAP}${colors ? `${colors}${GAP}` : ''}${l.classCode}`;
}

/**
 * 現在正在比（或 10 分鐘內就要開始）的大隊接力：回傳那個賽程；沒有 = null。
 * 只看今天的比賽日（12/14 的賽程在 12/7 不算）。
 */
export function liveBigRelayEvent(
  events: readonly ScheduleEvent[],
  days: readonly DayLike[],
  nowMin: number,
  now: Date,
): ScheduleEvent | null {
  const today = new Set(days.filter((d) => dayRelation(d, now) === 'today').map((d) => d.id));
  return (
    events.find(
      (ev) =>
        (ev.title ?? '').includes(BIG_RELAY) &&
        !/親師|趣味|頒獎|典禮/.test(ev.title ?? '') &&
        today.has(ev.dateId) &&
        nowMin >= ev.startMin - 10 &&
        nowMin <= ev.endMin,
    ) ?? null
  );
}
