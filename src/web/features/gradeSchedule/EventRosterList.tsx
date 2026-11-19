// 每個賽程項目下面的本班選手（年級賽程、簡易賽程表共用）；抽過籤的徑賽加上「第幾組第幾道」；
// 大隊接力只寫本班道次和顏色（「本班 第1組第3道・紅棒・黃衣」）。
import { Users } from 'lucide-react';
import { bigRelayColorTexts, bigRelayOf, gradeOfClass } from '@shared/competition';
import { drawIdOfEntry, drawText, fieldOrderNo } from '@shared/draw';
import type { RosterEntry } from '@shared/roster';
import type { ScheduleEvent } from '@shared/types';
import { useDraws } from '../../stores/draws';
import { useProject } from '../../stores/project';
import { cn } from '../../ui/cn';
import { personText, slotText, useBigRelayDrawId, useEventRoster } from './eventRosterView';

function DrawBadge({ code, paper }: { code: string | null; paper: boolean }) {
  if (!code) return null;
  return (
    <span
      className={cn(
        'whitespace-nowrap rounded font-bold',
        paper ? 'border border-slate-400 px-1 text-[12px] text-slate-800' : 'bg-amber-100 px-1.5 text-xs text-amber-900',
      )}
      data-testid="draw-badge"
    >
      {code}
    </span>
  );
}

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
  const bigRelayId = useBigRelayDrawId(event, classCode);
  const codes = useDraws((s) => s.codes);
  const settings = useProject((s) => s.settings);
  const paper = variant === 'paper';

  if (!roster) {
    // 大隊接力：全班參加，只列本班道次
    const text = bigRelayId ? drawText(codes[bigRelayId]) : null;
    const colors = bigRelayId && classCode ? bigRelayColorTexts(bigRelayOf(settings)[gradeOfClass(classCode)]?.colors[classCode]) : [];
    if (!text && colors.length === 0) return null;
    return (
      <p className={cn('flex flex-wrap items-center gap-1.5', paper ? 'mt-0.5 text-[13px]' : 'mt-1.5 text-sm')} data-testid="event-roster">
        <span className="font-semibold text-slate-700">本班</span>
        <DrawBadge code={text} paper={paper} />
        {colors.length > 0 && (
          <span className="font-semibold text-slate-700" data-testid="bigrelay-colors">
            {colors.map((c) => `・${c}`).join('')}
          </span>
        )}
      </p>
    );
  }
  const { match, list } = roster;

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

  // 依性別分兩行：「男 1 3號 楊○○ 第1組第3道 2 9號 邱○○ 第3組第2道」；接力整隊一個道次，放在第一位前面
  const genders = (['男', '女'] as const).filter((g) => list.some((e) => e.gender === g));
  return (
    <ul className={cn(paper ? 'mt-0.5 space-y-0.5 text-[13px]' : 'mt-1.5 space-y-1 text-sm')} data-testid="event-roster">
      {genders.map((g) => {
        const shown = new Set<string>();
        return (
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
              .map((e) => {
                const id = drawIdOfEntry(e);
                const team = id !== null && id !== e.id; // 接力：整隊同一格
                // 田賽：依班級順序的編號；徑賽：抽到的組道
                const no = fieldOrderNo(e);
                const badge = no !== null ? `編號 ${no}` : id && !shown.has(id) ? drawText(codes[id]) : null;
                if (id) shown.add(id);
                return (
                  <span key={e.id} className="inline-flex flex-wrap items-baseline gap-x-1">
                    {team && <DrawBadge code={badge} paper={paper} />}
                    <span className={cn('whitespace-nowrap', e.reserve ? 'text-slate-500' : 'font-semibold text-slate-800')}>
                      <span className="text-xs font-normal text-slate-500">{slotText(e)}</span> {personText(e)}
                    </span>
                    {!team && <DrawBadge code={badge} paper={paper} />}
                  </span>
                );
              })}
          </li>
        );
      })}
    </ul>
  );
}
