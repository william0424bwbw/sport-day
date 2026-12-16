// 司令台「今天流程」（2026-12-16 使用者：司令台的老師要知道流程）：列出這一天的賽程（開幕、比賽、頒獎梯次、閉幕），
// 當天標出進行中、下一項，已過的變淡。資料就是賽程，時間改了這裡跟著變，不用另外貼程序表。
import { ChevronDown, ListOrdered } from 'lucide-react';
import { useMemo } from 'react';
import { dayFlow, flowVenueText, type FlowState } from '@shared/dayFlow';
import { dayRelation } from '@shared/meetDate';
import { minToTime } from '@shared/time';
import { useNowMin } from '../../hooks/useNowMin';
import { useProject } from '../../stores/project';
import { cn } from '../../ui/cn';

const BADGE: Partial<Record<FlowState, string>> = { now: '進行中', next: '下一項' };

export function DayFlowCard({ dateId }: { dateId: string }) {
  const events = useProject((s) => s.events);
  const venues = useProject((s) => s.venues);
  const days = useProject((s) => s.dates);
  const nowMin = useNowMin();
  const day = days.find((d) => d.id === dateId);
  const isToday = day ? dayRelation(day, new Date()) === 'today' : false;
  const rows = useMemo(() => dayFlow(events, dateId, isToday ? nowMin : null), [events, dateId, isToday, nowMin]);
  if (!day || rows.length === 0) return null;
  const now = rows.filter((r) => r.state === 'now').map((r) => r.event.title);

  return (
    <details className="group rounded-2xl border border-violet-200 bg-violet-50" data-testid="ceremony-flow" open={isToday || undefined}>
      <summary className="flex min-h-12 cursor-pointer list-none items-center gap-2 px-3 font-bold text-violet-950 [&::-webkit-details-marker]:hidden">
        <ListOrdered className="size-5 shrink-0 text-violet-600" aria-hidden />
        <span className="shrink-0">
          {isToday ? '今天流程' : '流程'}・{day.label}
        </span>
        <span className="hidden min-w-0 flex-1 truncate text-right text-xs sm:block font-semibold text-violet-700">{now.length > 0 && `現在：${now.join('、')}`}</span>
        <ChevronDown className="ml-auto size-4 shrink-0 text-violet-500 transition-transform group-open:rotate-180" aria-hidden />
      </summary>
      <ol className="divide-y divide-violet-100 border-t border-violet-100">
        {rows.map(({ event: e, state }) => {
          const venue = flowVenueText(e.venueIds, venues);
          return (
            <li
              key={e.id}
              className={cn(
                'flex items-start gap-3 px-3 py-2',
                state === 'now' && 'bg-violet-600 text-white',
                state === 'next' && 'bg-white',
                state === 'past' && 'opacity-45',
              )}
              data-testid="ceremony-flow-row"
              data-state={state}
            >
              <span className="w-[6.5rem] shrink-0 text-base font-bold tabular-nums">
                {minToTime(e.startMin)}–{minToTime(e.endMin)}
              </span>
              <span className="min-w-0 flex-1">
                <span className="text-base font-bold">{e.title}</span>
                {venue && (
                  <span className={cn('ml-2 text-xs', state === 'now' ? 'text-violet-100' : 'text-slate-500')}>{venue}</span>
                )}
              </span>
              {BADGE[state] && (
                <span
                  className={cn(
                    'shrink-0 rounded-full px-2 py-0.5 text-xs font-bold',
                    state === 'now' ? 'bg-white text-violet-700' : 'bg-violet-100 text-violet-800',
                  )}
                >
                  {BADGE[state]}
                </span>
              )}
            </li>
          );
        })}
      </ol>
      <p className="px-3 py-2 text-xs text-violet-800">照賽程排；賽程的時間改了，這裡會跟著變。</p>
    </details>
  );
}
