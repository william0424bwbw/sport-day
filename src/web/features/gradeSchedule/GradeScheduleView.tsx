// 年級畫面（手機「年級」分頁、電腦版「年級賽程」共用）：上方切換「賽程／成績／總錦標」，共用年級、班級的選擇。
//   賽程：選受眾 → 選範圍 → 依日期分組的直式清單
//   成績：已公布的成績（features/resultBoard/ResultsBoard）；總錦標：各班積分排名（ChampionBoard）
// 網址 ?view=results／champion 可以直接打開成績、總錦標（公告、分享用；讀到後從網址拿掉）。
// 欄位依「顯示設定」決定（受眾、場地、檢錄）；點一筆開啟賽程細節。
// 年級選「全部項目」：不分年級列出所有賽程（家長要看整天賽程、印全校賽程表用；成績、總錦標仍要選年級）。
// 年級選「裁判」（顯示設定有開裁判分工才有）：第二個選單改成裁判姓名，列出這位裁判負責的項目和職務（不分年級）。
import { CalendarDays, Clock, MapPin, Printer } from 'lucide-react';
import { useEffect, useState } from 'react';
import { useSearchParams } from 'react-router';
import { audiencesOf } from '@shared/blocks';
import { withoutEvents } from '@shared/classSchedule';
import { classesOfGrade, GRADES } from '@shared/competition';
import { REFEREE_AUDIENCE, refereeDuties, refereeNames, refereeSchedule } from '@shared/refereeSchedule';
import type { RosterEntry } from '@shared/roster';
import { checkInStart } from '@shared/schedule';
import { ALL_AUDIENCE, ALL_RANGE, gradeSchedule, rangeOptions } from '@shared/gradeSchedule';
import { GRADE_MODES, parseGradeMode } from '@shared/resultBoard';
import type { ScheduleEvent } from '@shared/types';
import { formatRange } from '@shared/time';
import { venueNames } from '../../components/common/labels';
import { CheckInText, ClassAreaLink, VenueNames } from '../../components/venue/VenueMaps';
import { Segmented } from '../../components/settings/Segmented';
import { useAudienceLabel } from '../../hooks/useAudienceLabel';
import { useVisibility } from '../../hooks/useVisibility';
import { useProject } from '../../stores/project';
import { Chip } from '../../ui/Chip';
import { cn } from '../../ui/cn';
import { eventColor } from '../../ui/eventColors';
import { useDraws } from '../../stores/draws';
import { useRoster } from '../../stores/roster';
import { ChampionBoard } from '../resultBoard/ChampionBoard';
import { ResultsBoard } from '../resultBoard/ResultsBoard';
import { useResultsRefresh } from '../resultBoard/useResultsRefresh';
import { EventRosterList } from './EventRosterList';
import { SimpleScheduleDialog } from './SimpleSchedule';
import { useHiddenFinals } from './eventRosterView';
import { useGradeView } from './useGradeView';
import { MANY_VENUES, venueText } from './venueText';

export function GradeScheduleView({ onPick, className }: { onPick: (ev: ScheduleEvent) => void; className?: string }) {
  const dates = useProject((s) => s.dates);
  const events = useProject((s) => s.events);
  const settings = useProject((s) => s.settings);
  const audiences = audiencesOf(settings);
  const { audienceId: savedAudience, range: savedRange, classCode: savedClass, setAudience, setRange, setClass } = useGradeView();
  const savedReferee = useGradeView((s) => s.refereeName);
  const setReferee = useGradeView((s) => s.setReferee);
  const show = useVisibility();
  const rosterEntries = useRoster((s) => s.entries);

  // 選手名單、抽籤結果和賽程分開讀：打開年級賽程時讀一次
  useEffect(() => {
    if (!useRoster.getState().loaded) void useRoster.getState().load();
    if (!useDraws.getState().loaded) void useDraws.getState().load();
  }, []);

  // 裁判：從賽程的裁判欄拆出姓名；看不到裁判分工的身分沒有這個選項
  // 裁判、公差分開列（同一個名字兩邊都有時兩邊都列）；公差跟著「志工與公差」的顯示設定
  const referees = show.referees ? refereeNames(events) : [];
  const studentStaff = show.crew ? refereeNames(events, 'student') : [];
  const isReferee = savedAudience === REFEREE_AUDIENCE && referees.length + studentStaff.length > 0;
  const refereeName =
    isReferee && savedReferee && (referees.includes(savedReferee) || studentStaff.includes(savedReferee)) ? savedReferee : null;
  // 存過的選擇已被刪除（受眾積木或分類改了）時，當作沒選
  const isAll = savedAudience === ALL_AUDIENCE;
  const audience = isReferee || isAll ? null : (audiences.find((a) => a.id === savedAudience) ?? null);
  const ranges = rangeOptions(dates);
  const range = ranges.includes(savedRange) ? savedRange : ALL_RANGE;
  // 班級：選了年級才有（班級設定 + 名單裡有的班）；存過的班不屬於這個年級時當作沒選
  const grade = GRADES.find((g) => g.label === audience?.id)?.n ?? null;
  const classes = grade
    ? [...new Set([...classesOfGrade(settings, grade), ...rosterEntries.filter((e) => e.grade === grade).map((e) => e.classCode)])].sort()
    : [];
  const classCode = savedClass && classes.includes(savedClass) ? savedClass : null;
  const audienceId = isAll ? ALL_AUDIENCE : (audience?.id ?? null);
  const allGroups = refereeName
    ? refereeSchedule(dates, events, refereeName, range)
    : audienceId
      ? gradeSchedule(dates, events, audienceId, range)
      : [];
  const label = refereeName ?? (isAll ? '全校' : (audience?.label ?? ''));
  // 選了班級：預賽已公布、本班沒有人晉級的決賽先收起來（清單最後可以點開）；沒選班級時不隱藏
  const hidden = useHiddenFinals(allGroups, rosterEntries, classCode);
  const [showHidden, setShowHidden] = useState(false);
  const hiddenCount = showHidden ? 0 : hidden.size;
  const groups = showHidden ? allGroups : withoutEvents(allGroups, hidden);
  const total = groups.reduce((n, g) => n + g.events.length, 0);
  const [printing, setPrinting] = useState(false);

  // 模式：網址 ?view= 優先（套用後從網址拿掉，之後切換、換分頁都不會被舊參數蓋掉）
  const mode = useGradeView((s) => s.mode);
  const setMode = useGradeView((s) => s.setMode);
  const [params, setParams] = useSearchParams();
  const urlMode = parseGradeMode(params.get('view'));
  useEffect(() => {
    if (!urlMode) return;
    setMode(urlMode);
    setParams(
      (p) => {
        const next = new URLSearchParams(p);
        next.delete('view');
        return next;
      },
      { replace: true },
    );
  }, [urlMode, setMode, setParams]);
  // 賽程模式選了班級：決賽項目下面要列本班晉級者（只用已公布的成績），也要讀成績
  useResultsRefresh(mode !== 'schedule' || classCode !== null);

  return (
    <div className={cn('space-y-4', className)} data-testid="grade-schedule" data-mode={mode}>
      <div className="space-y-3 rounded-2xl border border-slate-200 bg-white p-3 shadow-sm">
        <div data-testid="grade-modes">
          <Segmented label="切換賽程、成績、總錦標" value={mode} options={GRADE_MODES} onChange={setMode} />
        </div>
        {/* 兩欄：左邊選年級、右邊選第幾班（例：五年級 → 8 班 = 508） */}
        <div className="grid grid-cols-2 gap-2">
          <label className="min-w-0 text-sm font-semibold text-slate-700">
            年級
            <select
              data-testid="grade-audiences"
              value={isReferee ? REFEREE_AUDIENCE : (audienceId ?? '')}
              onChange={(e) => setAudience(e.target.value || null)}
              className="mt-1 block min-h-11 w-full rounded-xl border border-slate-300 bg-white px-3 text-base font-bold text-slate-900"
            >
              {!audienceId && !isReferee && <option value="">請選擇</option>}
              <option value={ALL_AUDIENCE}>全部項目</option>
              {audiences.map((a) => (
                <option key={a.id} value={a.id}>
                  {a.label}
                </option>
              ))}
              {referees.length + studentStaff.length > 0 && <option value={REFEREE_AUDIENCE}>裁判／公差</option>}
            </select>
          </label>
          {isReferee ? (
            <label className="min-w-0 text-sm font-semibold text-slate-700">
              姓名
              <select
                data-testid="grade-referees"
                value={refereeName ?? ''}
                onChange={(e) => setReferee(e.target.value || null)}
                className="mt-1 block min-h-11 w-full rounded-xl border border-slate-300 bg-white px-3 text-base font-bold text-slate-900"
              >
                <option value="">請選擇</option>
                {referees.length > 0 && (
                  <optgroup label="裁判">
                    {referees.map((n) => (
                      <option key={n} value={n}>
                        {n}
                      </option>
                    ))}
                  </optgroup>
                )}
                {studentStaff.length > 0 && (
                  <optgroup label="公差">
                    {studentStaff.map((n) => (
                      <option key={`s-${n}`} value={n}>
                        {n}
                      </option>
                    ))}
                  </optgroup>
                )}
              </select>
            </label>
          ) : (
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
          )}
        </div>
        {isReferee && !refereeName && (
          <p className="text-xs text-slate-500">選自己的名字，會列出你負責的項目和職務（不分年級）</p>
        )}
        {!isReferee && <ClassAreaLink classCode={classCode} className="text-sm" />}
        {classes.length > 0 && !classCode && (
          <p className="text-xs text-slate-500">
            {mode === 'schedule' ? '選了班級，會在每個項目下面列出本班選手' : '選了班級，會標出本班的名次'}
          </p>
        )}
        {mode === 'schedule' && ranges.length > 1 && (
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

      {mode !== 'schedule' ? (
        isReferee ? (
          <p className="rounded-2xl border border-dashed border-slate-300 p-6 text-center text-sm text-slate-500" data-testid="board-pick-grade">
            裁判的賽程在「賽程」裡；要看成績、總錦標，請在上方選年級
          </p>
        ) : !audience || grade === null ? (
          <p className="rounded-2xl border border-dashed border-slate-300 p-6 text-center text-sm text-slate-500" data-testid="board-pick-grade">
            {mode === 'results' ? '先在上方選一個年級，就會列出這個年級已公布的成績' : '先在上方選一個年級，就會列出各班的總錦標積分'}
          </p>
        ) : mode === 'results' ? (
          <ResultsBoard grade={grade} gradeLabel={audience.label} classCode={classCode} />
        ) : (
          <ChampionBoard grade={grade} gradeLabel={audience.label} classCode={classCode} />
        )
      ) : isReferee && !refereeName ? (
        <p className="rounded-2xl border border-dashed border-slate-300 p-6 text-center text-sm text-slate-500">
          先在上方選裁判姓名，就會依日期列出你負責的項目
        </p>
      ) : !audienceId && !refereeName ? (
        <p className="rounded-2xl border border-dashed border-slate-300 p-6 text-center text-sm text-slate-500">
          先在上方選一個年級，就會依日期列出所有相關賽程
        </p>
      ) : allGroups.length === 0 ? (
        <p className="rounded-2xl border border-dashed border-slate-300 p-6 text-center text-sm text-slate-500" data-testid="grade-empty">
          {range === ALL_RANGE ? `沒有${label}的賽程` : `「${range}」沒有${label}的賽程`}
        </p>
      ) : (
        <>
          <div className="flex flex-wrap items-center justify-between gap-2">
            <p className="text-sm text-slate-500" data-testid="grade-summary">
              {classCode ?? label}・{range}：{groups.length} 天、共 {total} 項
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
            audienceLabel={classCode ?? label}
            range={range}
            groups={groups}
            hiddenFinals={hiddenCount}
            classCode={classCode}
            rosterEntries={rosterEntries}
            refereeName={refereeName}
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
                    <GradeRow event={ev} onClick={() => onPick(ev)} classCode={classCode} rosterEntries={rosterEntries} refereeName={refereeName} />
                  </li>
                ))}
              </ul>
            </section>
          ))}
          {hidden.size > 0 && (
            <button
              type="button"
              onClick={() => setShowHidden((v) => !v)}
              aria-expanded={showHidden}
              data-testid="hidden-finals-toggle"
              data-count={hidden.size}
              className="flex min-h-11 w-full items-center justify-center rounded-xl px-3 text-xs text-slate-500 underline decoration-dotted underline-offset-4 hover:bg-slate-100"
            >
              {showHidden
                ? `收起 ${hidden.size} 個本班沒有晉級的決賽`
                : `已隱藏 ${hidden.size} 個本班沒有晉級的決賽（點一下顯示）`}
            </button>
          )}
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
  refereeName,
}: {
  event: ScheduleEvent;
  onClick: () => void;
  classCode: string | null;
  rosterEntries: RosterEntry[];
  /** 選了裁判：標出他在這一項的職務 */
  refereeName: string | null;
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
              <span className="inline-flex min-w-0 items-start gap-1">
                <MapPin className="mt-[3px] size-3.5 shrink-0" aria-hidden />
                {/* 4 個場地以上縮成「全場（N 處）」，地圖在細節裡看 */}
                {event.venueIds.length >= MANY_VENUES ? names : <VenueNames event={event} inButton />}
              </span>
            )}
            {show.checkIn && hasCheckIn && (
              <span className="inline-flex min-w-0 items-start gap-1">
                <Clock className="mt-[3px] size-3.5 shrink-0" aria-hidden />
                <CheckInText event={event} inButton />
              </span>
            )}
          </span>
        )}
        {refereeName && (
          <span className="mt-1 flex flex-wrap gap-1" data-testid="referee-duty">
            {refereeDuties(event, refereeName).map((d) => (
              <span key={d} className="rounded-md bg-amber-100 px-1.5 py-0.5 text-xs font-bold text-amber-800">
                {d}
              </span>
            ))}
          </span>
        )}
        <EventRosterList event={event} entries={rosterEntries} classCode={classCode} />
      </span>
    </button>
  );
}
