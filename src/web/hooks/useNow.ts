import { useEffect, useState } from 'react';

/** 定時更新的現在時間（毫秒）；公告過期之類不需要很即時的判斷用 */
export function useNow(intervalMs = 30_000): number {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const t = setInterval(() => setNow(Date.now()), intervalMs);
    return () => clearInterval(t);
  }, [intervalMs]);
  return now;
}
