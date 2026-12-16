// 司令台「今天流程」（2026-12-16 使用者：司令台的老師要知道流程）：直接用那一天的賽程，時間改了跟著變。
// 只有當天才標「進行中／下一項／已過」；其他天只列時間和標題。

export interface FlowEventLike {
  id: string;
  dateId?: string;
  startMin: number;
  endMin: number;
  title: string;
  venueIds?: readonly string[];
}

export type FlowState = 'past' | 'now' | 'next' | 'later' | 'plain';

export interface FlowRow<T extends FlowEventLike> {
  event: T;
  state: FlowState;
}

/** 這一天的流程：依開始時間（同時間依結束時間）排；nowMin = null 表示不是今天 */
export function dayFlow<T extends FlowEventLike>(events: readonly T[], dateId: string, nowMin: number | null): FlowRow<T>[] {
  const list = events
    .filter((e) => e.dateId === dateId)
    .sort((a, b) => a.startMin - b.startMin || a.endMin - b.endMin || a.title.localeCompare(b.title));
  if (nowMin === null) return list.map((event) => ({ event, state: 'plain' }));
  const running = (e: T) => nowMin >= e.startMin && nowMin < e.endMin;
  // 下一項：還沒開始的最早時間（同時間開始的都算）
  const nextStart = list.find((e) => e.startMin > nowMin)?.startMin ?? null;
  return list.map((event) => ({
    event,
    state: running(event)
      ? 'now'
      : nowMin >= event.endMin
        ? 'past'
        : event.startMin === nextStart
          ? 'next'
          : 'later',
  }));
}

/** 場地顯示：1～2 個列名稱，3 個以上 = 全場 */
export function flowVenueText(venueIds: readonly string[] | undefined, venues: readonly { id: string; name: string }[]): string {
  const ids = venueIds ?? [];
  if (ids.length === 0) return '';
  if (ids.length >= 3) return '全場';
  return ids.map((id) => venues.find((v) => v.id === id)?.name ?? id).join('、');
}
