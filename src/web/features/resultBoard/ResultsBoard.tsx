// 成績公告（年級畫面的「成績」）：選的年級已公布的成績，依比賽日分組（同一天依賽程時間；對不到賽程的放最後「其他」），
// 最近一次公布的單位標「最新公布」。正式成績以蓋章紙本為準；有上傳紙本照片的單位標「大會認證」，點縮圖看大圖。
// 決賽列出得分名次（其他名次可以展開），預賽列出晉級決賽的選手。
// 導師只看得到管理者勾的名次（settings.resultsPublicPlaces）：上段列這些名次；下段「全部選手」依成績記錄表順序列出每個人的成績，
// 只有勾選的名次才標名次。選了班級時標出本班，也可以只看本班。
// 姓名一律用公開名單（伺服器依設定遮好的名字）。
import { BadgeCheck, CalendarDays, ChevronDown, Sparkles } from 'lucide-react';
import { publicPlacesText } from '@shared/publicResults';
import { useEffect, useMemo, useRef, useState } from 'react';
import { awardPlacesOf, scoringRulesOf, type AwardPlacesConfig } from '@shared/competition';
import {
  boardTable,
  groupByDay,
  newestUnitId,
  publishedOfGrade,
  type BoardRow,
  type BoardUnit,
} from '@shared/resultBoard';
import { isWholeClassRelay } from '@shared/draw';
import { meetRecordKey, meetRecordLine, meetRecordsOf, recordNearOf } from '@shared/meetRecords';
import { MarkBadges, RecordFooter } from './MarkBadges';
import { peopleOf, type RowPeople } from '@shared/sheets';
import { useProject } from '../../stores/project';
import { useResults } from '../../stores/results';
import { useRoster } from '../../stores/roster';
import { cn } from '../../ui/cn';
import { PhotoThumb, PhotoViewer } from '../results/ResultBits';
import { useUnitDefs } from '../results/resultData';
import { useGradeView } from '../gradeSchedule/useGradeView';
import { RefreshBar } from './RefreshBar';

const pad = (n: number) => String(n).padStart(2, '0');
const formatPublished = (ms: number) => {
  const d = new Date(ms);
  return `${d.getMonth() + 1}/${d.getDate()} ${pad(d.getHours())}:${pad(d.getMinutes())}`;
};

export function ResultsBoard({
  grade,
  gradeLabel,
  classCode,
}: {
  grade: number;
  gradeLabel: string;
  classCode: string | null;
}) {
  const defs = useUnitDefs();
  const units = useResults((s) => s.units);
  const loaded = useResults((s) => s.loaded);
  const publicPlaces = useResults((s) => s.publicPlaces);
  const settings = useProject((s) => s.settings);
  const events = useProject((s) => s.events);
  const days = useProject((s) => s.dates);
  const rules = useMemo(() => scoringRulesOf(settings), [settings]);
  const awardPlaces = useMemo(() => awardPlacesOf(settings), [settings]);
  const [onlyMine, setOnlyMine] = useState(false);
  const [photo, setPhoto] = useState<{ url: string; title: string } | null>(null);

  const list = useMemo(() => publishedOfGrade(defs, Object.values(units), grade), [defs, units, grade]);
  const mine = Boolean(classCode && onlyMine);
  const shown = useMemo(
    () => (mine ? list.filter((x) => x.unit.rows.some((r) => r.classCode === classCode)) : list),
    [mine, list, classCode],
  );
  // 從公告點進來的那一項：排在最前面、捲到最上面（使用者 11/29：不用一個一個翻）
  const focusId = useGradeView((s) => s.focusUnitId);
  const focus = focusId ? (shown.find((x) => x.def.id === focusId) ?? null) : null;
  const others = useMemo(() => (focus ? shown.filter((x) => x !== focus) : shown), [focus, shown]);
  const groups = useMemo(() => groupByDay(others, defs, events, days), [others, defs, events, days]);
  const newest = newestUnitId(list);
  const focusRef = useRef<HTMLElement>(null);
  useEffect(() => {
    if (focus) focusRef.current?.scrollIntoView({ block: 'start' });
  }, [focus]);
  const card = (x: (typeof shown)[number]) => (
    <UnitCard
      key={x.def.id}
      item={x}
      newest={x.def.id === newest}
      classCode={classCode}
      onlyMine={mine}
      rules={rules}
      awardPlaces={awardPlaces}
      publicPlaces={publicPlaces}
      onPhoto={(url) => setPhoto({ url, title: `${x.def.label}・大會認證成績單` })}
    />
  );

  return (
    <div className="space-y-3" data-testid="results-board">
      <RefreshBar>
        {classCode && (
          <label className="inline-flex min-h-9 cursor-pointer items-center gap-2 text-sm font-semibold text-slate-700">
            <input
              type="checkbox"
              data-testid="only-mine"
              checked={onlyMine}
              onChange={(e) => setOnlyMine(e.target.checked)}
              className="size-5 rounded border-slate-300 accent-blue-600"
            />
            只看本班（{classCode}）
          </label>
        )}
      </RefreshBar>
      <p className="text-xs text-slate-500">
        正式成績以大會蓋章的紙本為準。標「大會認證」的項目可以點照片看紙本成績單。
        {publicPlaces !== null && (
          <span data-testid="public-places-note">
            每個項目只公布{publicPlacesText(publicPlaces)}（預賽晉級的選手都會列出）。
          </span>
        )}
      </p>

      {!loaded ? (
        <p className="rounded-2xl border border-dashed border-slate-300 p-6 text-center text-sm text-slate-500">
          讀取成績中…
        </p>
      ) : shown.length === 0 ? (
        <p
          className="rounded-2xl border border-dashed border-slate-300 p-6 text-center text-sm text-slate-500"
          data-testid="board-empty"
        >
          {mine ? `${classCode} 還沒有公布的成績` : `${gradeLabel}還沒有公布的成績`}
        </p>
      ) : (
        <>
          {focus && (
            <section
              ref={focusRef}
              className="scroll-mt-20 space-y-2 rounded-2xl bg-blue-50 p-2 ring-2 ring-blue-300"
              data-testid="board-focus"
              aria-label="你點的項目"
            >
              <div className="flex items-center gap-2 px-1">
                <span className="text-sm font-bold text-blue-800">你點的項目</span>
                <button
                  type="button"
                  onClick={() => useGradeView.getState().setFocusUnit(null)}
                  className="ml-auto min-h-9 rounded-lg px-2 text-sm font-semibold text-blue-700 hover:bg-blue-100"
                  data-testid="board-focus-clear"
                >
                  看全部
                </button>
              </div>
              {card(focus)}
            </section>
          )}
          {groups.map(({ day, units: dayUnits }) => (
            <section
              key={day?.id ?? 'other'}
              className="min-w-0 space-y-2"
              data-testid="board-day"
              aria-label={day?.label ?? '其他'}
            >
              <h3 className="sticky top-14 z-10 -mx-1 flex items-center gap-2 bg-slate-50/95 px-1 py-1.5 backdrop-blur lg:top-0">
                <CalendarDays className="size-4 shrink-0 text-blue-600" aria-hidden />
                <span className="text-base font-bold text-slate-900" data-testid="board-day-label">
                  {day?.label ?? '其他'}
                </span>
                {day?.category && (
                  <span className="rounded-md bg-slate-200 px-1.5 py-0.5 text-xs font-bold text-slate-600">
                    {day.category}
                  </span>
                )}
                <span className="ml-auto text-xs text-slate-500">{dayUnits.length} 項</span>
              </h3>
              {dayUnits.map(card)}
            </section>
          ))}
        </>
      )}
      <PhotoViewer url={photo?.url ?? null} title={photo?.title ?? ''} onClose={() => setPhoto(null)} />
    </div>
  );
}

function UnitCard({
  item: { def, unit },
  newest,
  classCode,
  onlyMine,
  rules,
  awardPlaces,
  publicPlaces,
  onPhoto,
}: {
  item: BoardUnit;
  newest: boolean;
  classCode: string | null;
  onlyMine: boolean;
  rules: ReturnType<typeof scoringRulesOf>;
  awardPlaces: AwardPlacesConfig;
  publicPlaces: number[] | null;
  onPhoto: (url: string) => void;
}) {
  const entries = useRoster((s) => s.entries);
  const people = useMemo(() => peopleOf(def, entries), [def, entries]);
  const settings = useProject((s) => s.settings);
  const record = useMemo(() => meetRecordsOf(settings)[meetRecordKey(def)] ?? null, [settings, def]);
  const near = useMemo(() => recordNearOf(settings), [settings]);
  const table = useMemo(
    () => boardTable(def, unit, rules, awardPlaces, publicPlaces, record, near),
    [def, unit, rules, awardPlaces, publicPlaces, record, near],
  );
  const heat = def.round === 'heat';
  // 只看本班：導師畫面用「全部選手」那一段（成績記錄表順序，不會重複）
  const mine = (r: { classCode: string }) => r.classCode === classCode;
  const main = onlyMine
    ? table.restIsAll
      ? table.rest.filter(mine)
      : [...table.main, ...table.rest].filter(mine)
    : table.main;
  const rest = onlyMine ? [] : table.rest;
  const showName = !isWholeClassRelay(def.item);

  return (
    <article
      data-testid="board-unit"
      data-unit-id={def.id}
      className={cn(
        'overflow-hidden rounded-2xl border bg-white shadow-sm',
        newest ? 'border-blue-300 ring-1 ring-blue-200' : 'border-slate-200',
      )}
    >
      <header className="space-y-1 px-3 pt-3 pb-2">
        <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
          <h3 className="text-base font-bold text-slate-900" data-testid="board-unit-title">
            {def.label}
          </h3>
          {newest && (
            <span
              className="inline-flex items-center gap-0.5 rounded-full bg-blue-600 px-2 py-0.5 text-xs font-bold text-white"
              data-testid="newest-badge"
            >
              <Sparkles className="size-3" aria-hidden />
              最新公布
            </span>
          )}
          {unit.photos.length > 0 && (
            <span
              className="inline-flex items-center gap-0.5 rounded-full bg-emerald-100 px-2 py-0.5 text-xs font-bold text-emerald-800"
              data-testid="certified-badge"
            >
              <BadgeCheck className="size-3.5" aria-hidden />
              大會認證
            </span>
          )}
        </div>
        <p className="text-xs text-slate-500">
          {unit.publishedAt ? `${formatPublished(unit.publishedAt)} 公布` : '已公布'}
          {heat && `・前 ${table.main.length} 名晉級決賽`}
        </p>
      </header>

      {unit.photos.length > 0 && (
        <div className="flex gap-2 overflow-x-auto px-3 pb-2">
          {unit.photos.map((p) => (
            <PhotoThumb key={p.id} photoId={p.id} auth={{}} onOpen={onPhoto} className="size-16" />
          ))}
        </div>
      )}

      {main.length === 0 ? (
        <p className="px-3 pb-3 text-sm text-slate-500">{onlyMine ? '本班沒有得名' : '沒有名次資料'}</p>
      ) : (
        <BoardTable rows={main} people={people} showName={showName} heat={heat} classCode={classCode} />
      )}
      {rest.length > 0 && (
        <details className="group border-t border-slate-100" open={table.restIsAll} data-testid="board-rest">
          <summary className="flex min-h-10 cursor-pointer list-none items-center gap-1 px-3 text-sm font-semibold text-blue-700 hover:bg-slate-50 [&::-webkit-details-marker]:hidden">
            <ChevronDown
              className="size-4 transition-transform group-open:rotate-180 motion-reduce:transition-none"
              aria-hidden
            />
            {table.restIsAll
              ? `全部選手（依成績記錄表順序，${rest.length} 人）`
              : heat
                ? `沒有晉級的選手（依成績記錄表順序，${rest.length} 人）`
                : `其他選手（依成績記錄表順序，${rest.length} 人）`}
          </summary>
          <BoardTable rows={rest} people={people} showName={showName} heat={heat} classCode={classCode} />
        </details>
      )}
      <RecordFooter line={meetRecordLine(def.item, record)} />
    </article>
  );
}

const PLACE_STYLES: Record<number, string> = {
  1: 'bg-amber-300 text-amber-950',
  2: 'bg-slate-300 text-slate-900',
  3: 'bg-orange-300 text-orange-950',
};

/** 一個單位的成績表（名次、班級、姓名、成績）；後台成績公布的浮動面板也用這個 */
export function BoardTable({
  rows,
  people,
  showName,
  heat,
  classCode,
}: {
  rows: BoardRow[];
  people: (row: { key: string; classCode: string }) => RowPeople;
  showName: boolean;
  heat: boolean;
  classCode: string | null;
}) {
  return (
    <table className="w-full table-fixed border-t border-slate-100 text-sm">
      <thead className="bg-slate-50 text-xs text-slate-500">
        <tr>
          <th scope="col" className="w-12 px-2 py-1.5 text-center font-semibold">
            名次
          </th>
          <th scope="col" className="w-16 px-1 py-1.5 text-left font-semibold">
            班級
          </th>
          <th scope="col" className="px-1 py-1.5 text-left font-semibold">
            {showName ? '姓名' : ''}
          </th>
          <th scope="col" className="w-20 px-2 py-1.5 text-right font-semibold">
            成績
          </th>
        </tr>
      </thead>
      <tbody className="divide-y divide-slate-100">
        {rows.map((r) => {
          const p = people(r);
          const own = classCode !== null && r.classCode === classCode;
          return (
            <tr
              key={r.key}
              data-testid="board-row"
              data-class={r.classCode}
              data-own={own || undefined}
              className={cn(own && 'bg-amber-50')}
            >
              <td className="px-2 py-2 text-center align-middle">
                {r.place !== null ? (
                  <span
                    data-testid="board-place"
                    className={cn(
                      'inline-flex size-7 items-center justify-center rounded-full text-sm font-black tabular-nums',
                      PLACE_STYLES[r.place] ?? 'bg-slate-100 text-slate-700',
                    )}
                  >
                    {r.place}
                  </span>
                ) : (
                  <span className="text-slate-400">—</span>
                )}
                {r.tie && <span className="block text-[11px] font-semibold text-slate-500">並列</span>}
              </td>
              <td className="px-1 py-2 align-middle">
                <span className={cn('font-bold tabular-nums', own ? 'text-amber-900' : 'text-slate-800')}>
                  {r.classCode}
                </span>
                {own && (
                  <span className="block w-fit rounded bg-amber-200 px-1 text-[11px] font-bold whitespace-nowrap text-amber-900">
                    本班
                  </span>
                )}
              </td>
              <td className="min-w-0 px-1 py-2 align-middle break-words">
                {p.name && <span className="font-semibold text-slate-900">{p.name}</span>}
                {p.members.length > 0 && (
                  <span className="block text-xs leading-snug text-slate-500">
                    {p.members.map((m, i) => (
                      <span key={i} className="inline-block whitespace-nowrap">
                        {m}
                        {i < p.members.length - 1 && '、'}
                      </span>
                    ))}
                  </span>
                )}
                {!showName && <span className="text-xs text-slate-500">全班</span>}
                <MarkBadges record={r.record} near={r.near} close={r.close} />
                {heat && r.qualified && (
                  <span
                    className="ml-1 inline-block rounded bg-emerald-100 px-1 text-[11px] font-bold text-emerald-800"
                    data-testid="qualified-badge"
                  >
                    晉級決賽
                  </span>
                )}
              </td>
              <td
                className="px-2 py-2 text-right align-middle font-mono font-bold tabular-nums text-slate-900"
                data-testid="board-mark"
              >
                {r.mark}
              </td>
            </tr>
          );
        })}
      </tbody>
    </table>
  );
}
