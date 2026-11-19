// 手機「年級」：年級賽程（選受眾 → 範圍 → 依日期列出，點一筆開啟細節）、成績公告、總錦標
import { GradeScheduleView } from '../../features/gradeSchedule/GradeScheduleView';
import { useGradeView } from '../../features/gradeSchedule/useGradeView';
import { useSession } from '../../stores/session';
import { PageTitle } from './parts';

const TITLES = { schedule: '年級賽程', results: '成績公告', champion: '總錦標' } as const;

export function GradeView() {
  const selectEvent = useSession((s) => s.selectEvent);
  const mode = useGradeView((s) => s.mode);
  return (
    <div className="space-y-3">
      <PageTitle title={TITLES[mode]} />
      <GradeScheduleView onPick={(ev) => selectEvent(ev.id)} />
    </div>
  );
}
