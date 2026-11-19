import { useEffect, useState } from 'react';
import { nowMinutes } from '@shared/time';
import { isSimClock, useSession } from '../stores/session';

/** 目前時間（分鐘）：正式模式用真實時間；練習場的模擬模式用 session.clock.simMin。每 15 秒更新 */
export function useNowMin(): number {
  const sim = useSession(isSimClock);
  const simMin = useSession((s) => s.clock.simMin);
  const [real, setReal] = useState(() => nowMinutes());
  useEffect(() => {
    const t = setInterval(() => setReal(nowMinutes()), 15_000);
    return () => clearInterval(t);
  }, []);
  return sim ? simMin : real;
}
