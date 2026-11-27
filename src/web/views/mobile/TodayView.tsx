// 手機首頁「今日」：進行中、下一項（幾分鐘後檢錄）、司令台
import { checkInStart, liveAndNext } from '@shared/schedule';
import { minToTime } from '@shared/time';
import type { ScheduleEvent } from '@shared/types';
import { Link, useLocation } from 'react-router';
import { EventCard } from '../../components/event/EventCard';
import { LiveControls } from '../../components/event/LiveControls';
import { CommandDeck } from '../../components/manage/CommandDeck';
import { useCanEdit } from '../../hooks/useCanEdit';
import { useCurrentDay } from '../../hooks/useCurrentDay';
import { useDayNowMin, useDayRelation } from '../../hooks/useDayNowMin';
import { useNowDate } from '../../hooks/useNowDate';
import { daysUntil, isMeetDay } from '@shared/meetDate';
import { useProject } from '../../stores/project';
import { useSession } from '../../stores/session';
import { PageTitle, Section } from './parts';
import { useVisibility } from '../../hooks/useVisibility';
import { useCheckIn } from '../../hooks/useCheckIn';
import { CheckInPlace } from '../../components/venue/VenueMaps';
import { DigitalClock } from '../../components/common/DigitalClock';

/** 「12 分鐘後檢錄」「檢錄中，5 分鐘後開始」 */
function checkInText(ev: ScheduleEvent, nowMin: number, showCheckIn = true): string {
  // 看不到檢錄時間的身分：只顯示開始時間
  const ci = showCheckIn ? checkInStart(ev) : ev.startMin;
  // 不是今天（比賽日還沒到）：只顯示時間，不倒數
  if (!Number.isFinite(nowMin)) return ci < ev.startMin ? `${minToTime(ci)} 檢錄・${minToTime(ev.startMin)} 開始` : `${minToTime(ev.startMin)} 開始`;
  const untilCheckIn = Math.ceil(ci - nowMin);
  if (ci < ev.startMin && untilCheckIn > 0) return `${minToTime(ci)} 檢錄（${untilCheckIn} 分鐘後）`;
  const untilStart = Math.ceil(ev.startMin - nowMin);
  if (ci < ev.startMin) return `檢錄中，${untilStart} 分鐘後開始`;
  return untilStart > 0 ? `${minToTime(ev.startMin)} 開始（${untilStart} 分鐘後）` : '即將開始';
}

/** 下一項的檢錄提示；有檢錄地點時接在後面（「08:20 檢錄（12 分鐘後）・司令台左側」） */
function NextCheckIn({ event, nowMin, showCheckIn }: { event: ScheduleEvent; nowMin: number; showCheckIn: boolean }) {
  const checkIn = useCheckIn(event);
  return (
    <p className="text-sm font-bold text-amber-700">
      {checkInText(event, nowMin, showCheckIn)}
      {showCheckIn && checkIn && <CheckInPlace event={event} info={checkIn} prefix="・" />}
    </p>
  );
}

export function TodayView() {
  const show = useVisibility();
  const day = useCurrentDay();
  const events = useProject((s) => s.events);
  const dates = useProject((s) => s.dates);
  const nowMin = useDayNowMin(day?.id);
  const relation = useDayRelation(day?.id);
  const nowDate = useNowDate();
  const canEdit = useCanEdit();
  const selectEvent = useSession((s) => s.selectEvent);
  const { search } = useLocation();

  if (!day) return null;
  const { live, next } = liveAndNext(events, day.id, nowMin);
  const hasEvents = events.some((e) => e.dateId === day.id);
  const until = daysUntil(day, nowDate);
  const todayIsMeet = isMeetDay(dates, nowDate);
  // 選的這一天不是今天時，標出是哪一天（避免把 12/14 的賽程當成今天的）
  const notToday =
    relation === 'future' ? `這是 ${day.label} 的賽程（還有 ${until} 天）` : relation === 'past' ? `這是 ${day.label} 的賽程（已經過了）` : null;

  return (
    <div className="space-y-4">
      <PageTitle
        title="今日"
        aside={<DigitalClock size="large" />}
      />

      {notToday && (
        <p className="rounded-xl border border-sky-200 bg-sky-50 px-3 py-2 text-sm font-semibold text-sky-900" data-testid="today-not-today">
          {todayIsMeet ? '' : '今天不是比賽日。'}{notToday}
        </p>
      )}

      <Section title="進行中" tone="live" testId="today-live">
        {live.length === 0 ? (
          <p className="text-sm text-slate-600">目前沒有進行中的賽程</p>
        ) : (
          live.map((ev) => (
            <div key={ev.id} className="space-y-2">
              <EventCard event={ev} variant="full" onClick={() => selectEvent(ev.id)} />
              {canEdit && <LiveControls eventId={ev.id} size="large" />}
            </div>
          ))
        )}
      </Section>

      <Section title="下一項" tone="next" testId="today-next">
        {next.length === 0 ? (
          <p className="text-sm text-slate-600">
            {!hasEvents ? '這一天還沒有賽程' : relation === 'past' ? '這一天的賽程已經結束' : '今天的賽程都已開始或結束'}
          </p>
        ) : (
          next.map((ev) => (
            <div key={ev.id} className="space-y-2">
              <NextCheckIn event={ev} nowMin={nowMin} showCheckIn={show.checkIn} />
              <EventCard event={ev} variant="full" onClick={() => selectEvent(ev.id)} />
              {canEdit && <LiveControls eventId={ev.id} size="large" />}
            </div>
          ))
        )}
      </Section>

      <CommandDeck dayId={day.id} layout="list" />

      <Link
        to={{ pathname: '/agenda', search }}
        className="flex min-h-11 items-center justify-center rounded-xl border border-slate-200 bg-white text-sm font-semibold text-blue-700 active:bg-slate-100"
      >
        查看全部賽程
      </Link>
    </div>
  );
}
