// 手機「年級」：年級賽程（選受眾 → 範圍 → 依日期列出），點一筆開啟細節
import { GradeScheduleView } from '../../features/gradeSchedule/GradeScheduleView';
import { useSession } from '../../stores/session';
import { PageTitle } from './parts';

export function GradeView() {
  const selectEvent = useSession((s) => s.selectEvent);
  return (
    <div className="space-y-3">
      <PageTitle title="年級賽程" />
      <GradeScheduleView onPick={(ev) => selectEvent(ev.id)} />
    </div>
  );
}
