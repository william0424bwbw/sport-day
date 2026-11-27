import { defaultDayId } from '@shared/meetDate';
import type { Day } from '@shared/types';
import { useProject } from '../stores/project';
import { useSession } from '../stores/session';
import { useNowDate } from './useNowDate';

/** 目前選取的比賽日（還沒選時：今天 → 下一個比賽日 → 最後一天；看不出日期時用第一天） */
export function useCurrentDay(): Day | null {
  const dates = useProject((s) => s.dates);
  const currentDayId = useSession((s) => s.currentDayId);
  const now = useNowDate();
  const picked = dates.find((d) => d.id === currentDayId);
  if (picked) return picked;
  const auto = defaultDayId(dates, now);
  return dates.find((d) => d.id === auto) ?? dates[0] ?? null;
}
