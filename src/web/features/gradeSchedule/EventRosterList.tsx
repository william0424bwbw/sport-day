// 每個賽程項目下面的本班選手（年級賽程、簡易賽程表共用）
import { Users } from 'lucide-react';
import type { RosterEntry } from '@shared/roster';
import type { ScheduleEvent } from '@shared/types';
import { cn } from '../../ui/cn';
import { personText, slotText, useEventRoster } from './eventRosterView';

export function EventRosterList({
  event,
  entries,
  classCode,
  variant = 'screen',
}: {
  event: ScheduleEvent;
  entries: RosterEntry[];
  classCode: string | null;
  /** screen：畫面；paper：簡易賽程表（列印、圖片） */
  variant?: 'screen' | 'paper';
}) {
  const roster = useEventRoster(event, entries, classCode);
  if (!roster) return null;
  const { match, list } = roster;
  const paper = variant === 'paper';

  if (match.waitsForHeats) {
    return (
      <p className={cn(paper ? 'text-[12px] text-slate-500' : 'mt-1 text-xs text-slate-500')} data-testid="event-roster-pending">
        決賽名單等預賽成績公布
      </p>
    );
  }
  if (list.length === 0) {
    return paper ? null : (
      <p className="mt-1 text-xs text-slate-400" data-testid="event-roster-empty">
        {classCode} 沒有報這一項
      </p>
    );
  }

  // 依性別分兩行：「男 1 3號 楊○○ 2 9號 邱○○」
  const genders = (['男', '女'] as const).filter((g) => list.some((e) => e.gender === g));
  return (
    <ul className={cn(paper ? 'mt-0.5 space-y-0.5 text-[13px]' : 'mt-1.5 space-y-1 text-sm')} data-testid="event-roster">
      {genders.map((g) => (
        <li key={g} className="flex flex-wrap items-baseline gap-x-2 gap-y-0.5">
          <span
            className={cn(
              'inline-flex shrink-0 items-center gap-1 rounded px-1.5 text-xs font-bold',
              g === '男' ? 'bg-sky-100 text-sky-800' : 'bg-pink-100 text-pink-800',
            )}
          >
            {!paper && <Users className="size-3" aria-hidden />}
            {g}
          </span>
          {list
            .filter((e) => e.gender === g)
            .map((e) => (
              <span key={e.id} className={cn('whitespace-nowrap', e.reserve ? 'text-slate-500' : 'font-semibold text-slate-800')}>
                <span className="text-xs font-normal text-slate-500">{slotText(e)}</span> {personText(e)}
              </span>
            ))}
        </li>
      ))}
    </ul>
  );
}
