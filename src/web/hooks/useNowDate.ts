import { simDateTime } from '@shared/simClock';
import { isSimClock, useSession } from '../stores/session';
import { useNow } from './useNow';

/**
 * 現在的日期時間（判斷「今天是哪一個比賽日」用）：練習場開了模擬時間時用模擬日期＋模擬時間
 * （沒設模擬日期 = 今天），否則用真實時間（每分鐘更新）。
 */
export function useNowDate(): Date {
  const sim = useSession(isSimClock);
  const simDate = useSession((s) => s.clock.simDate);
  const simMin = useSession((s) => s.clock.simMin);
  const now = useNow(60_000);
  return sim ? simDateTime(simDate, simMin, new Date(now)) : new Date(now);
}
