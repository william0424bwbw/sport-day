// 每個賽程項目下面的本班選手（年級賽程、簡易賽程表共用）；抽過籤的徑賽加上「第幾組第幾道」；
// 大隊接力只寫本班道次和顏色（「本班 第1組第3道・紅棒・黃衣」）。
// 要等預賽成績的決賽：預賽公布後列「本班晉級決賽」的選手和決賽道次（FinalAdvanceList）。
// 頒獎梯次（標題有「頒獎」）：本班在這個梯次得獎、要上台領獎的人（ClassAwardList，只用已公布的決賽成績）。
import { Medal, Trophy, Users } from 'lucide-react';
import type { ClassAwardNotice } from '@shared/classSchedule';
import { bigRelayColorTexts, bigRelayOf, gradeOfClass } from '@shared/competition';
import { drawIdOfEntry, drawText, fieldOrderNo } from '@shared/draw';
import { finalAdvanceSummary, type FinalAdvanceGroup } from '@shared/finalAdvance';
import type { RosterEntry } from '@shared/roster';
import type { ScheduleEvent } from '@shared/types';
import { useDraws } from '../../stores/draws';
import { useProject } from '../../stores/project';
import { cn } from '../../ui/cn';
import {
  advancerText,
  awardText,
  personText,
  slotText,
  useBigRelayDrawId,
  useClassAwards,
  useEventRoster,
  useFinalAdvance,
} from './eventRosterView';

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
  const advance = useFinalAdvance(event, entries, classCode);
  const codes = useDraws((s) => s.codes);
  const settings = useProject((s) => s.settings);
  const awards = useClassAwards(event, entries, classCode);
  const paper = variant === 'paper';

  // 頒獎梯次：本班領獎提醒（頒獎名單上不標誰上台，這裡提醒導師本班有誰要領獎）
  if (awards) return <ClassAwardList notice={awards} paper={paper} />;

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

  if (match.waitsForHeats && advance && advance.length > 0) return <FinalAdvanceList groups={advance} paper={paper} />;
  if (match.waitsForHeats && list.length > 0) {
    return (
      <p className={cn(paper ? 'text-[12px] text-slate-500' : 'mt-1 text-xs text-slate-500')} data-testid="event-roster-pending">
        本班晉級決賽的選手：預賽成績公布後顯示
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

  // 依性別分兩行：「男 1 3號 王○明 第1組第3道 2 9號 李○華 第3組第2道」；接力整隊一個道次，放在第一位前面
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

const genderBadge = (g: '男' | '女') => (g === '男' ? 'bg-sky-100 text-sky-800' : 'bg-pink-100 text-pink-800');

/**
 * 決賽（前面有預賽）：本班晉級決賽的選手和決賽道次。
 * 全部都還沒公布／全部都沒有人晉級時只寫一行；否則依項目＋性別一行一行列。
 */
function FinalAdvanceList({ groups, paper }: { groups: FinalAdvanceGroup[]; paper: boolean }) {
  const summary = finalAdvanceSummary(groups);
  const note = cn(paper ? 'mt-0.5 text-[12px] text-slate-500' : 'mt-1 text-xs text-slate-500');
  if (summary === 'pending') {
    return (
      <p className={note} data-testid="event-roster-pending">
        本班晉級決賽的選手：預賽成績公布後顯示
      </p>
    );
  }
  if (summary === 'none') {
    return (
      <p className={cn(note, 'font-semibold text-slate-600')} data-testid="final-advance-none">
        本班沒有選手晉級決賽
      </p>
    );
  }
  // 同一筆賽程有不只一個項目時（例「100M + 60M 決賽」）標項目
  const showItem = new Set(groups.map((g) => g.item)).size > 1;
  return (
    <div className={cn(paper ? 'mt-0.5 text-[13px]' : 'mt-1.5 text-sm')} data-testid="final-advance">
      <p className={cn('flex items-center gap-1 font-bold text-emerald-800', paper ? 'text-[12px]' : 'text-xs')}>
        {!paper && <Trophy className="size-3.5" aria-hidden />}
        本班晉級決賽
      </p>
      <ul className={cn(paper ? 'space-y-0.5' : 'mt-0.5 space-y-1')}>
        {groups.map((g) => (
          <li key={g.unitId} className="flex flex-wrap items-baseline gap-x-2 gap-y-0.5" data-testid="final-advance-group" data-unit={g.unitId} data-state={g.state}>
            <span className={cn('inline-flex shrink-0 items-center rounded px-1.5 text-xs font-bold', genderBadge(g.gender))}>
              {showItem ? `${g.item} ${g.gender}` : g.gender}
            </span>
            {g.state === 'pending' && <span className="text-xs text-slate-500">預賽成績公布後顯示</span>}
            {g.state === 'none' && <span className="text-xs font-semibold text-slate-600">本班沒有選手晉級</span>}
            {g.people.map((a) => (
              <span key={a.key} className="inline-flex flex-wrap items-baseline gap-x-1" data-testid="final-advance-person">
                <span className="whitespace-nowrap font-semibold text-slate-800">{advancerText(a)}</span>
                {a.tie ? (
                  <span className={cn('whitespace-nowrap text-xs', paper ? 'text-slate-600' : 'text-amber-700')}>（最後名額同分，待大會決定）</span>
                ) : a.laneText ? (
                  <DrawBadge code={a.laneText} paper={paper} />
                ) : (
                  <span className={cn('whitespace-nowrap text-xs', paper ? 'text-slate-600' : 'text-slate-500')} data-testid="final-lane-pending">
                    道次待抽籤
                  </span>
                )}
              </span>
            ))}
          </li>
        ))}
      </ul>
    </div>
  );
}

/**
 * 頒獎梯次：本班領獎提醒。
 *   有得獎：「本班得獎（要上台領獎）」＋一筆一行；還有沒公布的項目時加一行「還有 N 項成績未公布」。
 *   沒有得獎、全部都公布了：「本班這梯次沒有得獎」（明確寫出來，導師才知道不是漏了）。
 *   沒有得獎、還有沒公布的：「本班得獎：成績公布後顯示（還有 N 項未公布）」。
 */
function ClassAwardList({ notice, paper }: { notice: ClassAwardNotice; paper: boolean }) {
  const note = cn(paper ? 'mt-0.5 text-[12px] text-slate-500' : 'mt-1 text-xs text-slate-500');
  const { awards, unpublished } = notice;
  if (awards.length === 0) {
    return unpublished > 0 ? (
      <p className={note} data-testid="class-awards-pending">
        本班得獎：成績公布後顯示（還有 {unpublished} 項未公布）
      </p>
    ) : (
      <p className={cn(note, 'font-semibold text-slate-600')} data-testid="class-awards-none">
        本班這梯次沒有得獎
      </p>
    );
  }
  return (
    <div className={cn(paper ? 'mt-0.5 text-[13px]' : 'mt-1.5 text-sm')} data-testid="class-awards">
      <p className={cn('flex items-center gap-1 font-bold', paper ? 'text-[12px] text-slate-800' : 'text-xs text-amber-800')}>
        {!paper && <Medal className="size-3.5" aria-hidden />}
        本班得獎（要上台領獎）
      </p>
      <ul className={cn(paper ? 'space-y-0.5' : 'mt-0.5 space-y-0.5')}>
        {awards.map((a) => (
          <li key={`${a.unitId}|${a.entry?.id ?? a.place}`} className="font-semibold break-words text-slate-800" data-testid="class-award" data-unit={a.unitId}>
            {awardText(a)}
          </li>
        ))}
      </ul>
      {unpublished > 0 && (
        <p className={note} data-testid="class-awards-unpublished">
          還有 {unpublished} 項成績未公布，公布後會列在這裡
        </p>
      )}
    </div>
  );
}
