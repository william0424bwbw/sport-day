// 賽程細節裡的「看成績」（使用者 11/29：點某一項就直接看那一項的成績，不要被身分綁住、不用一個一個翻）。
// 這個賽程有已公布的成績單位才出現；點了切到那個年級的「成績」，那一項排最前面（見 ResultsBoard 的 board-focus）。
import { Trophy } from 'lucide-react';
import { useEffect, useMemo } from 'react';
import { useNavigate } from 'react-router';
import { GRADES } from '@shared/competition';
import { scheduleEventOfUnit } from '@shared/sheets';
import { useIsDesktop } from '../../hooks/useIsDesktop';
import { useProject } from '../../stores/project';
import { useResults } from '../../stores/results';
import { useRoster } from '../../stores/roster';
import { useGradeView } from '../gradeSchedule/useGradeView';
import { useUnitDefs } from '../results/resultData';

export function EventResultsLink({ eventId, onDone }: { eventId: string; onDone?: () => void }) {
  const defs = useUnitDefs();
  const events = useProject((s) => s.events);
  const days = useProject((s) => s.dates);
  const units = useResults((s) => s.units);
  const isDesktop = useIsDesktop();
  const navigate = useNavigate();
  useEffect(() => {
    if (!useRoster.getState().loaded) void useRoster.getState().load();
    if (!useResults.getState().loaded) void useResults.getState().load();
  }, []);

  const published = useMemo(
    () =>
      defs.filter((d) => units[d.id]?.status === 'published' && scheduleEventOfUnit(d, { defs, events, days })?.id === eventId),
    [defs, units, events, days, eventId],
  );
  if (!published.length) return null;

  const open = (unitId: string, grade: number) => {
    const view = useGradeView.getState();
    const label = GRADES.find((g) => g.n === grade)?.label;
    if (label) view.setAudience(label);
    view.setFocusUnit(unitId);
    view.setMode('results');
    if (isDesktop) view.setDesktopView('grade');
    else navigate('/grade');
    onDone?.();
  };

  return (
    <div className="flex flex-wrap gap-2" data-testid="event-results-links">
      {published.map((d) => (
        <button
          key={d.id}
          type="button"
          onClick={() => open(d.id, d.grade)}
          className="inline-flex min-h-10 items-center gap-1.5 rounded-xl border border-amber-300 bg-amber-50 px-3 text-sm font-bold text-amber-900 hover:bg-amber-100"
          data-testid="event-results-link"
        >
          <Trophy className="size-4" aria-hidden />
          看成績：{d.label}
        </button>
      ))}
    </div>
  );
}
