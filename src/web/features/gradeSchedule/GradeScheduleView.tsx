// 年級賽程：選受眾 → 選範圍 → 依日期分組的直式清單（手機「年級」分頁、電腦版「年級賽程」共用）
// 欄位依「顯示設定」決定（受眾、場地、檢錄）；點一筆開啟賽程細節。
import { CalendarDays, Clock, MapPin, Printer } from 'lucide-react';
import { useEffect, useState } from 'react';
import { audiencesOf } from '@shared/blocks';
import { classesOfGrade, GRADES } from '@shared/competition';
import type { RosterEntry } from '@shared/roster';
import { checkInStart } from '@shared/schedule';
import { ALL_RANGE, gradeSchedule, rangeOptions } from '@shared/gradeSchedule';
import type { ScheduleEvent } from '@shared/types';
import { formatRange, minToTime } from '@shared/time';
import { venueNames } from '../../components/common/labels';
import { useAudienceLabel } from '../../hooks/useAudienceLabel';
import { useVisibility } from '../../hooks/useVisibility';
import { useProject } from '../../stores/project';
import { Chip } from '../../ui/Chip';
import { cn } from '../../ui/cn';
import { eventColor } from '../../ui/eventColors';
import { useDraws } from '../../stores/draws';
import { useRoster } from '../../stores/roster';
import { EventRosterList } from './EventRosterList';
import { SimpleScheduleDialog } from './SimpleSchedule';
import { useGradeView } from './useGradeView';
import { venueText } from './venueText';

export function GradeScheduleView({ onPick, className }: { onPick: (ev: ScheduleEvent) => void; className?: string }) {
  const dates = useProject((s) => s.dates);
  const events = useProject((s) => s.events);
  const settings = useProject((s) => s.settings);
  const audiences = audiencesOf(settings);
  const { audienceId: savedAudience, range: savedRange, classCode: savedClass, setAudience, setRange, setClass } = useGradeView();
  const rosterEntries = useRoster((s) => s.entries);

  // 選手名單、抽籤結果和賽程分開讀：打開年級賽程時讀一次
  useEffect(() => {
    if (!useRoster.getState().loaded) void useRoster.getState().load();
    if (!useDraws.getState().loaded) void useDraws.getState().load();
  }, []);

  // 存過的選擇已被刪除（受眾積木或分類改了）時，當作沒選
  const audience = audiences.find((a) => a.id === savedAudience) ?? null;
  const ranges = rangeOptions(dates);
  const range = ranges.includes(savedRange) ? savedRange : ALL_RANGE;
  // 班級：選了年級才有（班級設定 + 名單裡有的班）；存過的班不屬於這個年級時當作沒選
  const grade = GRADES.find((g) => g.label === audience?.id)?.n ?? null;
  const classes = grade
    ? [...new Set([...classesOfGrade(settings, grade), ...rosterEntries.filter((e) => e.grade === grade).map((e) => e.classCode)])].sort()
    : [];
  const classCode = savedClass && classes.includes(savedClass) ? savedClass : null;
  const groups = audience ? gradeSchedule(dates, events, audience.id, range) : [];
  const total = groups.reduce((n, g) => n + g.events.length, 0);
  const [printing, setPrinting] = useState(false);

  return (
    <div className={cn('space-y-4', className)} data-testid="grade-schedule">
      <div className="space-y-3 rounded-2xl border border-slate-200 bg-white p-3 shadow-sm">
        {/* 兩欄：左邊選年級、右邊選第幾班（例：五年級 → 8 班 = 508） */}
        <div className="grid grid-cols-2 gap-2">
          <label className="min-w-0 text-sm font-semibold text-slate-700">
            年級
            <select
              data-testid="grade-audiences"
              value={audience?.id ?? ''}
              onChange={(e) => setAudience(e.target.value || null)}
              className="mt-1 block min-h-11 w-full rounded-xl border border-slate-300 bg-white px-3 text-base font-bold text-slate-900"
            >
              {!audience && <option value="">請選擇</option>}
              {audiences.map((a) => (
                <option key={a.id} value={a.id}>
                  {a.label}
                </option>
              ))}
            </select>
          </label>
          <label className="min-w-0 text-sm font-semibold text-slate-700">
            班級
            <select
              data-testid="grade-classes"
              value={classCode ?? ''}
              onChange={(e) => setClass(e.target.value || null)}
              disabled={classes.length === 0}
              className="mt-1 block min-h-11 w-full rounded-xl border border-slate-300 bg-white px-3 text-base font-bold text-slate-900 disabled:bg-slate-100 disabled:text-slate-400"
            >
              <option value="">{classes.length ? '整個年級' : '—'}</option>
              {classes.map((c) => (
                <option key={c} value={c}>
                  {Number(c.slice(-2))} 班（{c}）
                </option>
              ))}
            </select>
          </label>
        </div>
        {classes.length > 0 && !classCode && (
          <p className="text-xs text-slate-500">選了班級，會在每個項目下面列出本班選手</p>
        )}
        {ranges.length > 1 && (
          <div>
            <h2 className="mb-1.5 text-sm font-semibold text-slate-700">範圍</h2>
            <div role="group" aria-label="選擇範圍" className="flex flex-wrap gap-1.5" data-testid="grade-ranges">
              {ranges.map((r) => (
                <Chip key={r} className="min-h-10" active={range === r} onClick={() => setRange(r)}>
                  {r}
                </Chip>
              ))}
            </div>
          </div>
        )}
      </div>

      {!audience ? (
        <p className="rounded-2xl border border-dashed border-slate-300 p-6 text-center text-sm text-slate-500">
          先在上方選一個年級，就會依日期列出所有相關賽程
        </p>
      ) : groups.length === 0 ? (
        <p className="rounded-2xl border border-dashed border-slate-300 p-6 text-center text-sm text-slate-500" data-testid="grade-empty">
          {range === ALL_RANGE ? `沒有${audience.label}的賽程` : `「${range}」沒有${audience.label}的賽程`}
        </p>
      ) : (
        <>
          <div className="flex flex-wrap items-center justify-between gap-2">
            <p className="text-sm text-slate-500" data-testid="grade-summary">
              {classCode ?? audience.label}・{range}：{groups.length} 天、共 {total} 項
            </p>
            <button
              type="button"
              onClick={() => setPrinting(true)}
              className="inline-flex min-h-10 items-center gap-1.5 rounded-xl border border-blue-200 bg-blue-50 px-3 text-sm font-bold text-blue-700 hover:bg-blue-100"
            >
              <Printer className="size-4" aria-hidden />
              簡易賽程表（列印／PDF）
            </button>
          </div>
          <SimpleScheduleDialog
            open={printing}
            onClose={() => setPrinting(false)}
            audienceLabel={classCode ?? audience.label}
            range={range}
            groups={groups}
            classCode={classCode}
            rosterEntries={rosterEntries}
          />
          {groups.map(({ day, events: list }) => (
            <section key={day.id} className="min-w-0" data-testid="grade-day" aria-label={day.label}>
              <h3 className="sticky top-14 z-10 -mx-1 mb-1.5 flex items-center gap-2 bg-slate-50/95 px-1 py-1.5 backdrop-blur lg:top-0">
                <CalendarDays className="size-4 shrink-0 text-blue-600" aria-hidden />
                <span className="text-base font-bold text-slate-900">{day.label}</span>
                {day.category && (
                  <span className="rounded-md bg-slate-200 px-1.5 py-0.5 text-xs font-bold text-slate-600">{day.category}</span>
                )}
                <span className="ml-auto text-xs text-slate-500">{list.length} 項</span>
              </h3>
              <ul className="divide-y divide-slate-100 overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-sm">
                {list.map((ev) => (
                  <li key={ev.id}>
                    <GradeRow event={ev} onClick={() => onPick(ev)} classCode={classCode} rosterEntries={rosterEntries} />
                  </li>
                ))}
              </ul>
            </section>
          ))}
        </>
      )}
    </div>
  );
}

function GradeRow({
  event,
  onClick,
  classCode,
  rosterEntries,
}: {
  event: ScheduleEvent;
  onClick: () => void;
  classCode: string | null;
  rosterEntries: RosterEntry[];
}) {
  const venues = useProject((s) => s.venues);
  const audience = useAudienceLabel(event);
  const show = useVisibility();
  const color = eventColor(event.color);
  const names = venueText(venueNames(event, venues));
  const hasCheckIn = checkInStart(event) < event.startMin;

  return (
    <button
      type="button"
      onClick={onClick}
      data-testid="grade-row"
      className="flex w-full min-w-0 items-start gap-3 px-3 py-2.5 text-left hover:bg-slate-50 active:bg-slate-100"
    >
      <span className={cn('mt-0.5 shrink-0 rounded-md px-1.5 py-0.5 font-mono text-sm font-bold tabular-nums', color.badge)}>
        {formatRange(event.startMin, event.endMin)}
      </span>
      <span className="min-w-0 flex-1">
        <span className="block font-bold leading-snug break-words text-slate-900">
          {event.title || '未命名賽程'}
          {show.audience && audience && (
            <span data-testid="audience-label" className="ml-1.5 inline-block rounded-md bg-indigo-50 px-1.5 py-0.5 align-middle text-xs font-bold text-indigo-700">
              {audience}
            </span>
          )}
        </span>
        {((show.venues && names) || (show.checkIn && hasCheckIn)) && (
          <span className="mt-0.5 flex flex-wrap gap-x-3 gap-y-0.5 text-sm text-slate-600">
            {show.venues && names && (
              <span className="inline-flex items-center gap-1">
                <MapPin className="size-3.5 shrink-0" aria-hidden />
                {names}
              </span>
            )}
            {show.checkIn && hasCheckIn && (
              <span className="inline-flex items-center gap-1">
                <Clock className="size-3.5 shrink-0" aria-hidden />
                檢錄 {minToTime(checkInStart(event))}
              </span>
            )}
          </span>
        )}
        <EventRosterList event={event} entries={rosterEntries} classCode={classCode} />
      </span>
    </button>
  );
}
