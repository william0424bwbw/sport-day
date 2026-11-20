import { dayRelation, nowMinForDay, type DayRelation } from '@shared/meetDate';
import { useProject } from '../stores/project';
import { isSimClock, useSession } from '../stores/session';
import { useNow } from './useNow';
import { useNowMin } from './useNowMin';

/** 這個比賽日和今天的關係（練習場的模擬時間一律當作今天） */
export function useDayRelation(dayId: string | null | undefined): DayRelation {
  const day = useProject((s) => s.dates.find((d) => d.id === dayId));
  const sim = useSession(isSimClock);
  const now = useNow(60_000);
  if (sim || !day) return 'unknown';
  return dayRelation(day, new Date(now));
}

/**
 * 判斷賽程狀態用的「現在幾分」：比賽日還沒到 → 全部未開始；已經過了 → 全部已結束；今天 → 現在時間。
 * （不看日期的話，12/14 的賽程在 11/20 下午就會顯示「已結束」）
 */
export function useDayNowMin(dayId: string | null | undefined): number {
  const relation = useDayRelation(dayId);
  return nowMinForDay(relation, useNowMin());
}
