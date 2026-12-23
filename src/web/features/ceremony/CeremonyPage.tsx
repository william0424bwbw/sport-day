// P11 後台「頒獎・司令台」：唱名（司令台）、叫人、檢錄清點三方看同一份順序。
//   最上面：現在頒獎中的項目（得獎名單大字、誰沒到）→「頒完，下一項」；下一項（請先叫這些人到司令台旁）。
//   下面三個分頁（12/23 使用者：三區疊在一起太長）：① 待頒（檢錄組點名確定後放進來；橫向排、照順序，可以左右移；第一項 = 下一項）
//   ② 點名（先選年級，每一項都看得到現在的狀態）③ 已頒（頒獎中在上，已頒最新頒的在上）。一次只顯示一頁，這台裝置記住選哪一頁。
//   還沒頒（12/21 使用者：一長條太亂）：先按年級（六個大按鈕），才列出那個年級的項目；還沒處理的在上面，放進待頒、頒完的縮到最下面。
//   管理者另外有「全部（照梯次）」：原本依頒獎梯次、可以拖曳排順序的清單（前一天排梯次用）。
//   所有「取消、改回、退回」都先跳確認視窗，避免誤按。
// 進度存在雲端（award_progress），三台以上同時開也會即時同步；順序存在設定 awardOrder。
import {
  ArrowDownToLine,
  ArrowLeft,
  ArrowRight,
  Check,
  ChevronDown,
  ClipboardCheck,
  Megaphone,
  RotateCcw,
  SkipForward,
} from 'lucide-react';
import { useEffect, useMemo, useState } from 'react';
import {
  arrivedOf,
  AWARD_NOTE_MAX,
  awardNotesOf,
  AWARD_ORDER_OTHER,
  AWARD_PRESENTER_MAX,
  awardBatchOrderOf,
  awardPresentersOf,
  mergeBatchOrder,
  orderBatches,
  planFromList,
  type DayPlanItem,
  AWARD_STATUS_LABELS,
  awardOrderOf,
  batchKey,
  callingUnit,
  nextUnit,
  orderUnits,
  readyQueue,
  statusOf,
  type AwardOp,
  type AwardProgress,
} from '@shared/awardProgress';
import { MarkBadges, RecordFooter } from '../resultBoard/MarkBadges';
import { AWARD_OTHER, awardSlotsOf, GRADES } from '@shared/competition';
import {
  awardBatches,
  awardCeremonies,
  type AwardBatch,
  type AwardRow,
  type AwardUnit,
} from '@shared/sheets';
import { SortableList } from '../../components/event/SortableList';
import { useAwardProgress } from '../../stores/awardProgress';
import { useProject } from '../../stores/project';
import { saveSettings, useCanDoJob } from '../../stores/staff';
import { Button } from '../../ui/Button';
import { cn } from '../../ui/cn';
import { confirmDialog } from '../../ui/ConfirmDialog';
import { toast } from '../../ui/Toast';
import { DayFlowCard } from './DayFlowCard';
import { NowRunningCard } from './NowRunningCard';
import { ScriptBox } from './ScriptBox';
import { useCompetitionLoading, useLoadCompetitionData, useSheetInput } from '../results/sheetData';

interface Batch extends AwardBatch {
  key: string;
}

/** 決賽單位是幾年級（6-60M-男-final → 6；田徑總錦標 champion-6 → 6） */
const gradeOfUnit = (unitId: string) => Number(/^(?:champion-)?(\d+)/.exec(unitId)?.[1] ?? 0);

/** 「還沒頒」選的年級（這台裝置記住，重新整理還在）；all = 全部（照梯次） */
const GRADE_KEY = 'sport-day:ceremony-grade';
type PlanView = number | 'all' | null;
function readPlanView(): PlanView {
  try {
    const v = sessionStorage.getItem(GRADE_KEY);
    return v === 'all' ? 'all' : v ? Number(v) || null : null;
  } catch {
    return null;
  }
}

/** 下面三個分頁（12/23 使用者：疊在一起太長）：待頒、點名、已頒；這台裝置記住選哪一頁 */
const TAB_KEY = 'sport-day:ceremony-tab';
type CeremonyTab = 'ready' | 'call' | 'done';
function readTab(): CeremonyTab {
  try {
    const v = sessionStorage.getItem(TAB_KEY);
    return v === 'call' || v === 'done' ? v : 'ready';
  } catch {
    return 'ready';
  }
}

async function run(op: AwardOp) {
  try {
    await useAwardProgress.getState().apply(op);
  } catch (err) {
    toast(err instanceof Error ? err.message : '沒辦法儲存', 'error');
  }
}

/** 取消、改回、退回：先問一次（使用者 11/29：太容易誤按） */
async function runUndo(op: AwardOp, title: string, message: string, confirmText: string) {
  const ok = await confirmDialog({
    title,
    message: `${message}真的要改嗎？`,
    confirmText,
    cancelText: '不要改',
    danger: true,
  });
  if (ok) await run(op);
}

export function CeremonyPage() {
  useLoadCompetitionData(true);
  const loading = useCompetitionLoading();
  const input = useSheetInput();
  const settings = useProject((s) => s.settings);
  const progress = useAwardProgress((s) => s.units);
  const canOrder = useCanDoJob('ceremony');
  // 開始頒、頒完打勾：司儀（頒獎・司令台）、成績公布的組別；頒獎點名的組別只點名
  const canAwards = useCanDoJob('awards');
  const canRun = canOrder || canAwards;
  // 點名、確定放進待頒、排待頒順序：檢錄（頒獎點名）的組別也可以
  const canCheckin = useCanDoJob('awardCall') || canRun;
  useEffect(() => {
    void useAwardProgress.getState().load();
  }, []);

  const batches: Batch[] = useMemo(() => {
    const order = awardOrderOf(settings);
    const withUnits = awardBatches(input).map((b) => {
      const key = batchKey(b.event?.eventId ?? null);
      return { ...b, key, units: orderUnits(b.units, order[key]) };
    });
    // 還沒有項目的頒獎梯次也列出來（前一天排的時候才拖得進去）；依時間排，其他放最後
    const all: Batch[] = awardCeremonies(input).map(
      (ev) =>
        withUnits.find((b) => b.key === ev.eventId) ?? {
          event: ev,
          title: ev.title,
          key: ev.eventId,
          units: [],
        },
    );
    // 臨時調整過梯次先後的照調整的（awardBatchOrder），其他照賽程時間
    return orderBatches(
      [...all, ...withUnits.filter((b) => !all.some((x) => x.key === b.key))],
      awardBatchOrderOf(settings),
    );
  }, [input, settings]);
  const days = useMemo(() => [...new Set(batches.map((b) => b.event?.day || '其他'))], [batches]);
  const [pickedDay, setPickedDay] = useState<string | null>(null);
  const day = pickedDay && days.includes(pickedDay) ? pickedDay : (days[0] ?? null);
  const shown = batches.filter((b) => (b.event?.day || '其他') === day);
  const ordered = shown.flatMap((b) => b.units);
  const all = batches.flatMap((b) => b.units);
  const currentId = callingUnit(progress);
  const current = all.find((u) => u.unitId === currentId) ?? null;
  const nextId = nextUnit(ordered, progress);
  const next = ordered.find((u) => u.unitId === nextId) ?? null;
  // 三個分頁：待頒（照檢錄組排的順序）、點名、已頒・頒獎中
  const finished = ordered.filter((u) => ['calling', 'done'].includes(statusOf(progress, u.unitId)));
  const calling = finished.filter((u) => statusOf(progress, u.unitId) === 'calling');
  // 已頒：最新頒的在上面（12/23）
  const doneList = finished
    .filter((u) => statusOf(progress, u.unitId) === 'done')
    .sort((a, b) => (progress[b.unitId]?.updatedAt ?? 0) - (progress[a.unitId]?.updatedAt ?? 0));
  const queue = readyQueue(progress)
    .map((id) => ordered.find((u) => u.unitId === id))
    .filter((u): u is AwardUnit => Boolean(u));
  const reorderQueue = (list: AwardUnit[]) => void run({ op: 'queue', unitIds: list.map((u) => u.unitId) });
  /** 待頒：第 i 項往前（-1）或往後（+1） */
  const moveQueue = (i: number, d: -1 | 1) => {
    const j = i + d;
    if (j < 0 || j >= queue.length) return;
    const next = [...queue];
    [next[i], next[j]] = [next[j], next[i]];
    reorderQueue(next);
  };

  const [tab, setTabState] = useState<CeremonyTab>(readTab);
  const setTab = (v: CeremonyTab) => {
    setTabState(v);
    try {
      sessionStorage.setItem(TAB_KEY, v);
    } catch {
      // 不能存：只是不記住
    }
  };

  // 還沒頒：先選年級
  const [planView, setPlanViewState] = useState<PlanView>(readPlanView);
  const setPlanView = (v: PlanView) => {
    setPlanViewState(v);
    try {
      if (v === null) sessionStorage.removeItem(GRADE_KEY);
      else sessionStorage.setItem(GRADE_KEY, String(v));
    } catch {
      // 無痕模式等不能存：只是不記住
    }
  };
  const gradesHere = GRADES.filter((g) => ordered.some((u) => gradeOfUnit(u.unitId) === g.n));
  const gradeUnits =
    typeof planView === 'number' ? ordered.filter((u) => gradeOfUnit(u.unitId) === planView) : [];
  // 還沒處理的在上面（已公布的先），放進待頒、頒獎中、已頒的縮到最下面
  const gradeTodo = [
    ...gradeUnits.filter((u) => statusOf(progress, u.unitId) === '' && u.published),
    ...gradeUnits.filter((u) => statusOf(progress, u.unitId) === '' && !u.published),
  ];
  // 已處理的照流程排：頒獎中、待頒、已頒（點名的人一眼看到每一項現在在哪裡）
  const STATUS_RANK = { calling: 0, ready: 1, done: 2, '': 3 } as const;
  const gradeHandled = gradeUnits
    .filter((u) => statusOf(progress, u.unitId) !== '')
    .sort((a, b) => STATUS_RANK[statusOf(progress, a.unitId)] - STATUS_RANK[statusOf(progress, b.unitId)]);

  // 還沒頒：梯次標題列＋項目放在同一個清單，拖到別的梯次 = 換頒獎梯次（awardSlots）
  const plan: DayPlanItem[] = shown.flatMap((b) => [
    { kind: 'batch' as const, key: b.key },
    ...b.units
      .filter((u) => statusOf(progress, u.unitId) === '')
      .map((u) => ({ kind: 'unit' as const, unitId: u.unitId, batchKey: b.key })),
  ]);
  const replan = (next: DayPlanItem[]) => {
    const res = planFromList(plan, next);
    if (!res) return;
    if (res.batchOrder) {
      void saveSettings({
        awardBatchOrder: mergeBatchOrder(
          awardBatchOrderOf(settings),
          shown.map((b) => b.key),
          res.batchOrder,
        ),
      });
      return;
    }
    const slots = { ...awardSlotsOf(settings) };
    for (const m of res.moved) slots[m.unitId] = m.batchKey === AWARD_ORDER_OTHER ? AWARD_OTHER : m.batchKey;
    void saveSettings({
      awardOrder: { ...awardOrderOf(settings), ...res.order },
      ...(res.moved.length ? { awardSlots: slots } : {}),
    });
  };
  const presenters = awardPresentersOf(settings);
  const setPresenter = (key: string, value: string) => {
    const v = value.trim();
    if ((presenters[key] ?? '') === v) return;
    const next = { ...presenters };
    if (v) next[key] = v;
    else delete next[key];
    void saveSettings({ awardPresenters: Object.keys(next).length ? next : undefined });
  };
  const batchOf = (key: string) => shown.find((b) => b.key === key)!;
  /** 頒獎人（12/21 使用者：在待頒、已頒這邊填，點名的人不用管）：存在這一項的頒獎梯次，同梯次一起改 */
  const presenterOf = (u: AwardUnit) => {
    const b = batches.find((x) => x.units.some((y) => y.unitId === u.unitId));
    if (!b) return null;
    return (
      <PresenterField
        batchTitle={b.title}
        value={presenters[b.key] ?? ''}
        onChange={canOrder ? (v) => setPresenter(b.key, v) : undefined}
      />
    );
  };
  const unitOf = (id: string) => all.find((u) => u.unitId === id)!;

  const resetAll = async () => {
    const ok = await confirmDialog({
      title: '頒獎進度全部重來？',
      message: '「已頒」「頒獎中」和缺席的標記都會清掉（頒獎順序不變）。演練完可以用這個清掉。',
      confirmText: '全部重來',
      danger: true,
    });
    if (ok) await run({ op: 'reset' });
  };

  if (loading && batches.length === 0)
    return <p className="py-10 text-center text-sm text-slate-500">讀取成績中…</p>;
  if (batches.length === 0) {
    return (
      <div className="space-y-4" data-testid="ceremony-page">
        <NowRunningCard />
        <p className="rounded-xl border border-dashed border-slate-300 p-6 text-center text-sm text-slate-500">
          還沒有決賽項目：先到「選手名單」匯入名單；賽程裡標題有「頒獎」的賽程會變成頒獎梯次。
        </p>
      </div>
    );
  }

  return (
    <div className="space-y-4" data-testid="ceremony-page">
      <p className="text-sm text-slate-600">
        唱名、叫人、檢錄清點打開這一頁，看到的是同一份順序和進度，按了馬上同步。
      </p>

      <NowRunningCard />

      {shown[0]?.event?.dateId && <DayFlowCard dateId={shown[0].event.dateId} />}

      {day && <ScriptBox dayKey={shown[0]?.event?.dateId || 'other'} dayLabel={day} editable={canOrder} />}

      <div className="grid gap-3 lg:grid-cols-2">
        <section
          className="rounded-2xl border-2 border-violet-300 bg-violet-50 p-4"
          aria-label="現在頒獎"
          data-testid="ceremony-current"
        >
          <p className="text-sm font-bold text-violet-700">現在頒獎</p>
          {current ? (
            <>
              <h3 className="mt-1 text-2xl font-black text-slate-900" data-testid="ceremony-current-title">
                {current.label}
              </h3>
              {(() => {
                const b = batches.find((x) => x.units.some((u) => u.unitId === current.unitId));
                const who = b ? awardPresentersOf(settings)[b.key] : undefined;
                return who ? (
                  <p
                    className="text-sm font-semibold text-violet-800"
                    data-testid="ceremony-current-presenter"
                  >
                    頒獎人：{who}
                  </p>
                ) : null;
              })()}
              <WinnerList unit={current} progress={progress} big />
              <MissingLine unit={current} progress={progress} />
              <NoteBox unitId={current.unitId} editable={canOrder} />
              {canRun && (
                <div className="mt-3 flex flex-wrap gap-2">
                  <Button
                    variant="primary"
                    icon={<SkipForward className="size-4" />}
                    onClick={() =>
                      next
                        ? run({ op: 'call', unitId: next.unitId })
                        : run({ op: 'status', unitId: current.unitId, status: 'done' })
                    }
                    data-testid="ceremony-next"
                  >
                    {next ? '頒完，下一項' : '頒完（最後一項）'}
                  </Button>
                  <Button
                    variant="ghost"
                    icon={<RotateCcw className="size-4" />}
                    onClick={() =>
                      runUndo(
                        { op: 'status', unitId: current.unitId, status: '' },
                        '取消頒獎中',
                        `「${current.label}」會改回「還沒頒」，主持人畫面會變成還沒開始。`,
                        '改回還沒頒',
                      )
                    }
                    data-testid="ceremony-current-undo"
                  >
                    取消頒獎中
                  </Button>
                </div>
              )}
            </>
          ) : (
            <div className="mt-2 space-y-2">
              <p className="text-sm text-slate-600">還沒開始。</p>
              {next && canRun && (
                <Button
                  variant="primary"
                  icon={<Megaphone className="size-4" />}
                  onClick={() => run({ op: 'call', unitId: next.unitId })}
                  data-testid="ceremony-start"
                >
                  開始頒：{next.label}
                </Button>
              )}
            </div>
          )}
        </section>

        <section
          className="rounded-2xl border border-amber-300 bg-amber-50 p-4"
          aria-label="下一項"
          data-testid="ceremony-next-card"
        >
          <p className="text-sm font-bold text-amber-800">
            下一項（待頒的第一項；請先叫這些人到司令台旁，到了的按「點名」）
          </p>
          {next ? (
            <>
              <h3 className="mt-1 text-xl font-black text-slate-900" data-testid="ceremony-next-title">
                {next.label}
              </h3>
              <WinnerList unit={next} progress={progress} />
              <MissingLine unit={next} progress={progress} />
              <NoteBox unitId={next.unitId} editable={canOrder} />
            </>
          ) : (
            <p className="mt-2 text-sm text-slate-600">
              {ordered.some((u) => !u.published) ? '其他項目的成績還沒公布。' : '這一天都頒完了。'}
            </p>
          )}
        </section>
      </div>

      <div className="flex flex-wrap items-center gap-1.5" role="group" aria-label="選擇比賽日">
        {days.map((d) => (
          <button
            key={d}
            type="button"
            onClick={() => setPickedDay(d)}
            aria-pressed={d === day}
            className={cn(
              'min-h-10 rounded-xl border px-3 text-sm font-bold',
              d === day
                ? 'border-blue-600 bg-blue-600 text-white'
                : 'border-slate-300 bg-white text-slate-700 hover:bg-slate-50',
            )}
          >
            {d}
          </button>
        ))}
        <Button
          size="sm"
          variant="ghost"
          icon={<RotateCcw className="size-3.5" />}
          onClick={resetAll}
          className="ml-auto"
        >
          進度全部重來
        </Button>
      </div>

      {/* 三個分頁（12/23 使用者：三區疊在一起太長）：一次只看一頁 */}
      <div
        className="grid grid-cols-3 gap-1 rounded-2xl border border-slate-200 bg-slate-100/95 p-1 backdrop-blur"
        role="tablist"
        aria-label="頒獎分頁"
        data-testid="ceremony-tabs"
      >
        {(
          [
            { id: 'ready', label: '① 待頒', count: queue.length, on: 'bg-amber-400 text-amber-950' },
            { id: 'call', label: '② 點名', count: null, on: 'bg-blue-600 text-white' },
            { id: 'done', label: '③ 已頒', count: finished.length, on: 'bg-emerald-600 text-white' },
          ] as const
        ).map((t) => (
          <button
            key={t.id}
            type="button"
            role="tab"
            aria-selected={tab === t.id}
            onClick={() => setTab(t.id)}
            className={cn(
              'flex min-h-12 items-center justify-center gap-1.5 rounded-xl px-1 text-base font-black sm:text-lg',
              tab === t.id ? cn(t.on, 'shadow') : 'text-slate-600 hover:bg-white',
            )}
            data-testid={`ceremony-tab-${t.id}`}
          >
            {t.label}
            {t.count !== null && (
              <span
                className={cn(
                  'min-w-6 rounded-full px-1.5 text-sm tabular-nums',
                  tab === t.id ? 'bg-white/30' : 'bg-slate-200 text-slate-700',
                )}
              >
                {t.count}
              </span>
            )}
          </button>
        ))}
      </div>

      {tab === 'ready' && (
        <section
          className="space-y-2 rounded-2xl border-2 border-amber-300 bg-amber-50 p-3"
          role="tabpanel"
          aria-label="待頒"
          data-testid="ceremony-zone-ready"
        >
          <p className="text-sm font-semibold text-amber-800">
            {queue.length} 項；第一項就是主持人的「下一項」，按左右箭頭換順序
          </p>
          {queue.length === 0 ? (
            <p className="text-sm text-amber-900/80">
              檢錄組在「② 點名」分頁點名，人到齊後按「確定」，那一項就會排到這裡。
            </p>
          ) : (
            // 橫向排、照順序（12/21 使用者）：1 → 2 → 3…，按左右箭頭換順序
            <ol className="grid gap-2 sm:grid-cols-2 xl:grid-cols-3" data-testid="ceremony-queue">
              {queue.map((u, i) => (
                <li
                  key={u.unitId}
                  className="flex min-w-0 flex-col gap-1 rounded-xl border-2 border-amber-300 bg-white p-1.5"
                  data-testid="ceremony-queue-item"
                >
                  <div className="flex items-center gap-1.5">
                    <span className="flex size-7 shrink-0 items-center justify-center rounded-full bg-amber-500 text-sm font-black text-white tabular-nums">
                      {i + 1}
                    </span>
                    {i === 0 && <span className="text-xs font-bold text-amber-800">下一項</span>}
                    {canCheckin && queue.length > 1 && (
                      <span className="ml-auto flex gap-1">
                        <button
                          type="button"
                          onClick={() => moveQueue(i, -1)}
                          disabled={i === 0}
                          aria-label={`${u.label} 往前`}
                          className="flex size-9 items-center justify-center rounded-lg border border-slate-300 bg-white text-slate-700 hover:bg-slate-50 disabled:opacity-30"
                        >
                          <ArrowLeft className="size-4" aria-hidden />
                        </button>
                        <button
                          type="button"
                          onClick={() => moveQueue(i, 1)}
                          disabled={i === queue.length - 1}
                          aria-label={`${u.label} 往後`}
                          className="flex size-9 items-center justify-center rounded-lg border border-slate-300 bg-white text-slate-700 hover:bg-slate-50 disabled:opacity-30"
                        >
                          <ArrowRight className="size-4" aria-hidden />
                        </button>
                      </span>
                    )}
                  </div>
                  <UnitLine
                    unit={u}
                    progress={progress}
                    editable={canOrder}
                    canRun={canRun}
                    canCheckin={canCheckin}
                  />
                  {presenterOf(u)}
                </li>
              ))}
            </ol>
          )}
        </section>
      )}

      {tab === 'call' && (
        <section
          className="space-y-2 rounded-2xl border border-slate-200 bg-white p-3"
          role="tabpanel"
          aria-label="點名"
          data-testid="ceremony-plan"
        >
          <p className="text-sm font-semibold text-slate-500">
            先選年級；每一項右邊看得到現在是還沒頒、待頒、頒獎中還是已頒
          </p>
          <div
            className="grid grid-cols-3 gap-2 sm:grid-cols-6"
            role="group"
            aria-label="選擇年級"
            data-testid="ceremony-grades"
          >
            {gradesHere.map((g) => (
              <button
                key={g.n}
                type="button"
                onClick={() => setPlanView(planView === g.n ? null : g.n)}
                aria-pressed={planView === g.n}
                className={cn(
                  'min-h-16 rounded-2xl border-2 text-xl font-black',
                  planView === g.n
                    ? 'border-blue-600 bg-blue-600 text-white'
                    : 'border-slate-300 bg-white text-slate-800 hover:bg-slate-50',
                )}
              >
                {g.label}
              </button>
            ))}
          </div>
          {canOrder && (
            <button
              type="button"
              onClick={() => setPlanView(planView === 'all' ? null : 'all')}
              aria-pressed={planView === 'all'}
              className={cn(
                'min-h-9 rounded-xl border px-3 text-sm font-semibold',
                planView === 'all'
                  ? 'border-slate-700 bg-slate-700 text-white'
                  : 'border-slate-300 bg-white text-slate-600 hover:bg-slate-50',
              )}
              data-testid="ceremony-plan-all"
            >
              全部（照頒獎梯次排、可以拖曳；前一天排順序用）
            </button>
          )}
          {planView === null ? (
            <p className="text-sm text-slate-500">先按上面的年級，才會列出那個年級的項目。</p>
          ) : typeof planView === 'number' ? (
            <div className="space-y-2" data-testid="ceremony-grade-list">
              {gradeTodo.length ? (
                <ul className="space-y-1.5">
                  {gradeTodo.map((u) => (
                    <li key={u.unitId}>
                      <UnitLine
                        unit={u}
                        progress={progress}
                        editable={canOrder}
                        canRun={canRun}
                        canCheckin={canCheckin}
                      />
                    </li>
                  ))}
                </ul>
              ) : (
                <p className="text-sm text-slate-500">{GRADES[planView - 1]?.label} 這一天的項目都點完了。</p>
              )}
              {gradeHandled.length > 0 && (
                <div
                  className="border-t border-dashed border-slate-300 pt-2"
                  data-testid="ceremony-grade-handled"
                >
                  <p className="mb-1 text-xs font-semibold text-slate-500">
                    已經點好的（頒獎中・待頒・已頒）
                  </p>
                  <ul className="space-y-1.5">
                    {gradeHandled.map((u) => (
                      <li
                        key={u.unitId}
                        className={cn(statusOf(progress, u.unitId) === 'done' && 'opacity-60')}
                        data-handled-unit={u.unitId}
                      >
                        <UnitLine
                          unit={u}
                          progress={progress}
                          editable={canOrder}
                          canRun={canRun}
                          canCheckin={canCheckin}
                        />
                      </li>
                    ))}
                  </ul>
                </div>
              )}
            </div>
          ) : canOrder ? (
            <SortableList
              items={plan}
              idPrefix="award-plan"
              onReorder={replan}
              itemLabel={(x) => (x.kind === 'batch' ? batchOf(x.key).title : unitOf(x.unitId).label)}
              renderItem={(x) =>
                x.kind === 'batch' ? (
                  <BatchHead batch={batchOf(x.key)} progress={progress} presenter={presenters[x.key] ?? ''} />
                ) : (
                  <UnitLine
                    unit={unitOf(x.unitId)}
                    progress={progress}
                    editable={canOrder}
                    canRun={canRun}
                    canCheckin={canCheckin}
                  />
                )
              }
            />
          ) : (
            <ul className="space-y-1.5">
              {plan.map((x) => (
                <li key={x.kind === 'batch' ? `b-${x.key}` : x.unitId}>
                  {x.kind === 'batch' ? (
                    <BatchHead
                      batch={batchOf(x.key)}
                      progress={progress}
                      presenter={presenters[x.key] ?? ''}
                    />
                  ) : (
                    <UnitLine
                      unit={unitOf(x.unitId)}
                      progress={progress}
                      editable={canOrder}
                      canRun={canRun}
                      canCheckin={canCheckin}
                    />
                  )}
                </li>
              ))}
            </ul>
          )}
        </section>
      )}

      {tab === 'done' && (
        <section
          className="space-y-2 rounded-2xl border border-emerald-200 bg-emerald-50/50 p-3"
          role="tabpanel"
          aria-label="已頒・頒獎中"
          data-testid="ceremony-zone-done"
        >
          <p className="text-sm font-semibold text-emerald-700">
            {finished.length} 項；頒獎中的在最上面，已頒的最新頒的在上面
          </p>
          {finished.length ? (
            <ul className="space-y-1.5">
              {[...calling, ...doneList].map((u) => (
                <li key={u.unitId} className="space-y-1">
                  <UnitLine
                    unit={u}
                    progress={progress}
                    editable={canOrder}
                    canRun={canRun}
                    canCheckin={canCheckin}
                  />
                  {presenterOf(u)}
                </li>
              ))}
            </ul>
          ) : (
            <p className="text-sm text-emerald-800/80">還沒有頒完的項目。</p>
          )}
        </section>
      )}
      {current && <CurrentNoteBar unitId={current.unitId} label={current.label} />}
      {canOrder && (
        <p className="text-xs text-slate-500">
          前一天就可以在「② 點名 →
          全部」排好：拖曳左邊的把手或按上下箭頭，調整先頒哪一項，也可以拖到別的梯次；拖梯次標題 =
          整個梯次往前或往後。當天由檢錄組點名、按「確定」放進「待頒」，再拖曳決定主持人先頒哪一項。點開一項看得獎名單，可以直接照著念。
        </p>
      )}
    </div>
  );
}

/**
 * 備忘（像簡報的備忘稿）：念完這一項要做什麼。負責頒獎的組別可以改（離開欄位就存），其他人只能看。
 */
function NoteBox({ unitId, editable }: { unitId: string; editable: boolean }) {
  const settings = useProject((s) => s.settings);
  const notes = awardNotesOf(settings);
  const note = notes[unitId] ?? '';
  if (!editable && !note) return null;
  const save = (value: string) => {
    const v = value.trim();
    if (v === note) return;
    const next = { ...awardNotesOf(useProject.getState().settings) };
    if (v) next[unitId] = v;
    else delete next[unitId];
    void saveSettings({ awardNotes: Object.keys(next).length ? next : undefined });
  };
  return (
    <label
      className="mt-2 block rounded-xl border border-yellow-300 bg-yellow-50 px-2 py-1.5"
      data-testid="ceremony-note"
    >
      <span className="block text-xs font-bold text-yellow-800">備忘（念完要做的事）</span>
      {editable ? (
        <textarea
          key={note}
          defaultValue={note}
          maxLength={AWARD_NOTE_MAX}
          rows={2}
          placeholder="例如：念完請家長會長留在台上；下一項換副會長頒"
          onBlur={(e) => save(e.target.value)}
          className="mt-0.5 block w-full resize-y rounded-lg border border-yellow-200 bg-white px-2 py-1 text-base sm:text-sm"
          data-testid="ceremony-note-input"
        />
      ) : (
        <span className="block text-sm whitespace-pre-wrap text-yellow-950">{note}</span>
      )}
    </label>
  );
}

/** 頒獎中那一項有備忘：固定在畫面最下面（手機捲到下面也看得到） */
function CurrentNoteBar({ unitId, label }: { unitId: string; label: string }) {
  const note = useProject((s) => awardNotesOf(s.settings)[unitId] ?? '');
  if (!note) return null;
  return (
    <>
      <div className="h-20" aria-hidden />
      <div
        className="fixed inset-x-0 bottom-0 z-30 border-t-2 border-yellow-400 bg-yellow-50/95 px-4 py-2 pb-safe shadow-[0_-6px_20px_rgba(15,23,42,0.12)] backdrop-blur lg:left-56"
        data-testid="ceremony-note-bar"
      >
        <p className="text-xs font-bold text-yellow-800">備忘・{label}</p>
        <p className="text-base font-semibold whitespace-pre-wrap text-yellow-950">{note}</p>
      </div>
    </>
  );
}

/** 頒獎人：可以改的（司儀、管理者）是輸入框，其他人只看得到填好的；存在頒獎梯次 */
function PresenterField({
  batchTitle,
  value,
  onChange,
}: {
  batchTitle: string;
  value: string;
  onChange?: (v: string) => void;
}) {
  if (!onChange) return value ? <p className="px-1 text-sm text-slate-600">頒獎人：{value}</p> : null;
  return (
    <label className="flex flex-wrap items-center gap-x-2 gap-y-0.5 px-1 text-sm">
      <span className="shrink-0 font-semibold text-slate-600">頒獎人</span>
      <input
        key={value}
        defaultValue={value}
        maxLength={AWARD_PRESENTER_MAX}
        placeholder="例如：校長（可以不填）"
        onBlur={(e) => onChange(e.target.value)}
        className="min-h-9 min-w-0 flex-1 rounded-lg border border-slate-300 bg-white px-2 text-base sm:text-sm"
        data-testid="ceremony-presenter"
      />
      <span className="w-full text-xs text-slate-400">「{batchTitle}」同一梯次一起改</span>
    </label>
  );
}

/** 梯次標題列：名稱、時間、已頒幾項、頒獎人（只顯示；在待頒、已頒填） */
function BatchHead({
  batch,
  progress,
  presenter,
}: {
  batch: Batch;
  progress: AwardProgress;
  presenter: string;
}) {
  const done = batch.units.filter((u) => statusOf(progress, u.unitId) === 'done').length;
  return (
    <div className="rounded-xl bg-slate-100 px-3 py-2" data-testid="ceremony-batch" data-batch={batch.key}>
      <p className="flex flex-wrap items-baseline gap-x-2 font-bold text-slate-900">
        {batch.title}
        {batch.event && <span className="text-sm font-semibold text-slate-500">{batch.event.time}</span>}
        <span className="ml-auto text-xs font-semibold text-slate-500">
          已頒 {done} / {batch.units.length}
        </span>
      </p>
      {presenter && <p className="mt-0.5 text-sm text-slate-600">頒獎人：{presenter}</p>}
    </div>
  );
}

/** 點名：到了幾人、還缺誰（沒公布、沒有名次 = null） */
function arrivalOf(
  unit: AwardUnit,
  progress: AwardProgress,
): { arrived: number; total: number; missing: AwardRow[] } | null {
  if (!unit.published || unit.rows.length === 0) return null;
  const set = new Set(arrivedOf(progress, unit.unitId));
  const missing = unit.rows.filter((r) => !set.has(rowKeyOf(r)));
  return { arrived: unit.rows.length - missing.length, total: unit.rows.length, missing };
}

const rowKeyOf = (r: AwardRow) => r.key ?? `${r.place}-${r.classCode}`;

/** 點名的小標：都到了（綠）／到 3/6（黃）；司儀不用點開就看得到 */
function ArrivalChip({ unit, progress }: { unit: AwardUnit; progress: AwardProgress }) {
  const a = arrivalOf(unit, progress);
  if (!a) return null;
  const all = a.arrived === a.total;
  return (
    <span
      className={cn(
        'shrink-0 rounded-full px-2 py-0.5 text-xs font-bold',
        all
          ? 'bg-emerald-600 text-white'
          : a.arrived
            ? 'bg-amber-100 text-amber-900'
            : 'bg-slate-100 text-slate-600',
      )}
      data-testid="ceremony-arrival"
      data-all={all || undefined}
    >
      {all ? '都到了' : `到 ${a.arrived}/${a.total}`}
    </span>
  );
}

/** 現在頒獎、下一項底下：還缺誰（司儀不用回頭問） */
function MissingLine({ unit, progress }: { unit: AwardUnit; progress: AwardProgress }) {
  const a = arrivalOf(unit, progress);
  if (!a) return null;
  if (a.missing.length === 0) {
    return (
      <p
        className="mt-2 rounded-lg bg-emerald-100 px-2 py-1 text-sm font-bold text-emerald-900"
        data-testid="ceremony-missing"
      >
        得獎者都到了
      </p>
    );
  }
  return (
    <p
      className="mt-2 rounded-lg bg-rose-100 px-2 py-1 text-sm font-bold text-rose-900"
      data-testid="ceremony-missing"
    >
      還缺 {a.missing.length} 人：
      {a.missing.map((r) => `第${r.place}名 ${r.classCode}${r.name ? ` ${r.name}` : ''}`).join('、')}
    </p>
  );
}

/** 清單裡的一項：狀態、點名（到了幾人）、頒完打勾；點開看得獎名單（點開只在這台，別台不會跟著開） */
function UnitLine({
  unit,
  progress,
  editable = false,
  canRun = false,
  canCheckin = false,
}: {
  unit: AwardUnit;
  progress: AwardProgress;
  editable?: boolean;
  canRun?: boolean;
  canCheckin?: boolean;
}) {
  const note = useProject((s) => awardNotesOf(s.settings)[unit.unitId] ?? '');
  const status = statusOf(progress, unit.unitId);
  return (
    <details
      className="group min-w-0 flex-1 rounded-xl border border-slate-200"
      data-testid="ceremony-unit"
      data-unit-id={unit.unitId}
      data-status={status || 'pending'}
    >
      <summary className="flex min-h-11 cursor-pointer list-none flex-wrap items-center gap-x-2 gap-y-1 px-2 py-1 [&::-webkit-details-marker]:hidden">
        <ChevronDown
          className="size-4 shrink-0 text-slate-400 transition-transform group-open:rotate-180"
          aria-hidden
        />
        <span
          className={cn(
            'min-w-[7rem] flex-1 truncate font-semibold',
            status === 'done' ? 'text-slate-400 line-through' : 'text-slate-900',
          )}
        >
          {unit.label}
        </span>
        {note && (
          <span
            className="hidden max-w-[35%] shrink truncate rounded-md bg-yellow-100 px-1.5 py-0.5 text-xs font-semibold text-yellow-900 sm:inline"
            title={note}
            data-testid="ceremony-note-chip"
          >
            備忘：{note}
          </span>
        )}
        <ArrivalChip unit={unit} progress={progress} />
        {!unit.published ? (
          <span className="shrink-0 rounded-full bg-slate-100 px-2 py-0.5 text-xs font-bold text-slate-500">
            成績未公布
          </span>
        ) : (
          <span
            className={cn(
              'shrink-0 rounded-full px-2 py-0.5 text-xs font-bold',
              status === 'calling'
                ? 'bg-violet-600 text-white'
                : status === 'done'
                  ? 'bg-emerald-100 text-emerald-800'
                  : status === 'ready'
                    ? 'bg-amber-400 text-amber-950'
                    : 'bg-slate-100 text-slate-600',
            )}
            data-testid="ceremony-unit-status"
          >
            {AWARD_STATUS_LABELS[status]}
          </span>
        )}
        {unit.published && canCheckin && status === '' && (
          <button
            type="button"
            onClick={(e) => {
              // 在標題列裡：只放進待頒，不要展開／收起
              e.preventDefault();
              void run({ op: 'ready', unitId: unit.unitId, ready: true });
            }}
            className="inline-flex min-h-10 shrink-0 items-center gap-1 rounded-xl border-2 border-amber-500 bg-amber-400 px-2.5 text-sm font-bold text-amber-950 hover:bg-amber-300"
            data-testid="ceremony-ready"
          >
            <ClipboardCheck className="size-4" aria-hidden />
            確定
          </button>
        )}
        {unit.published && canRun && (
          <button
            type="button"
            onClick={(e) => {
              // 在標題列裡：只打勾，不要展開／收起；取消打勾要確認
              e.preventDefault();
              if (status === 'done')
                void runUndo(
                  { op: 'status', unitId: unit.unitId, status: '' },
                  '取消「已頒」',
                  `「${unit.label}」會改回「還沒頒」。`,
                  '改回還沒頒',
                );
              else void run({ op: 'status', unitId: unit.unitId, status: 'done' });
            }}
            aria-pressed={status === 'done'}
            aria-label={status === 'done' ? `${unit.label} 改回還沒頒` : `${unit.label} 頒完了`}
            title={status === 'done' ? '改回還沒頒' : '頒完打勾'}
            className={cn(
              'flex size-10 shrink-0 items-center justify-center rounded-xl border-2',
              status === 'done'
                ? 'border-emerald-600 bg-emerald-600 text-white'
                : 'border-slate-300 bg-white text-slate-300 hover:border-emerald-500 hover:text-emerald-600',
            )}
            data-testid="ceremony-done"
          >
            <Check className="size-6" strokeWidth={3} aria-hidden />
          </button>
        )}
      </summary>
      <div className="border-t border-slate-100 px-2 py-2">
        {unit.published ? (
          <>
            <WinnerList unit={unit} progress={progress} medium />
            <NoteBox unitId={unit.unitId} editable={editable} />
            {canRun && (
              <div className="mt-2 flex flex-wrap gap-2">
                {status !== 'calling' && (
                  <Button
                    size="sm"
                    variant="secondary"
                    icon={<Megaphone className="size-3.5" />}
                    onClick={() => run({ op: 'call', unitId: unit.unitId })}
                  >
                    從這項開始頒
                  </Button>
                )}
                {status === 'done' && (
                  <Button
                    size="sm"
                    variant="ghost"
                    icon={<RotateCcw className="size-3.5" />}
                    onClick={() =>
                      runUndo(
                        { op: 'status', unitId: unit.unitId, status: '' },
                        '取消「已頒」',
                        `「${unit.label}」會改回「還沒頒」。`,
                        '改回還沒頒',
                      )
                    }
                  >
                    改回還沒頒
                  </Button>
                )}
              </div>
            )}
            {canCheckin && status === 'ready' && (
              <div className="mt-2">
                <Button
                  size="sm"
                  variant="ghost"
                  icon={<ArrowDownToLine className="size-3.5" />}
                  onClick={() =>
                    runUndo(
                      { op: 'ready', unitId: unit.unitId, ready: false },
                      '退回「還沒頒」',
                      `「${unit.label}」會從待頒拿掉，回到「還沒頒」（例如人又不見了）。`,
                      '退回還沒頒',
                    )
                  }
                  data-testid="ceremony-unready"
                >
                  退回還沒頒
                </Button>
              </div>
            )}
          </>
        ) : (
          <p className="text-sm text-slate-500">成績還沒公布，公布後才會出現得獎名單。</p>
        )}
      </div>
    </details>
  );
}

/** 得獎名單：名次、班級、姓名；每人一個點名按鈕（到了 = 綠色打勾） */
function WinnerList({
  unit,
  progress,
  big,
  medium,
}: {
  unit: AwardUnit;
  progress: AwardProgress;
  big?: boolean;
  medium?: boolean;
}) {
  const arrived = new Set(arrivedOf(progress, unit.unitId));
  if (!unit.published) return <p className="mt-2 text-sm text-slate-500">成績還沒公布。</p>;
  if (unit.rows.length === 0) return <p className="mt-2 text-sm text-slate-500">沒有名次。</p>;
  return (
    <ol className="mt-2 space-y-1" data-testid="ceremony-winners">
      {unit.rows.map((r) => {
        const key = rowKeyOf(r);
        const here = arrived.has(key);
        return (
          <li
            key={key}
            className={cn(
              'flex items-center gap-2 rounded-lg px-2 py-1',
              here ? 'bg-emerald-50' : 'bg-white/80',
            )}
            data-testid="ceremony-winner"
            data-arrived={here || undefined}
          >
            <span className={cn('w-12 shrink-0 font-black tabular-nums', big ? 'text-lg' : 'text-sm')}>
              第{r.place}名
            </span>
            <span className={cn('shrink-0 font-mono font-bold tabular-nums', big ? 'text-lg' : 'text-sm')}>
              {r.classCode}
            </span>
            <span
              className={cn(
                'min-w-0 flex-1 break-words',
                big ? 'text-xl font-black' : medium ? 'text-lg font-bold' : 'text-sm font-semibold',
              )}
            >
              {r.name ?? (r.members.length ? r.members.join('、') : '全班')}
              <MarkBadges record={r.record} near={r.near} close={r.close} />
            </span>
            {r.mark && (
              <span
                className={cn(
                  'shrink-0 font-mono font-black tabular-nums text-slate-900',
                  big ? 'text-xl' : 'text-sm',
                )}
                data-testid="ceremony-mark"
              >
                {r.mark}
              </span>
            )}
            <button
              type="button"
              onClick={() =>
                here
                  ? runUndo(
                      { op: 'arrived', unitId: unit.unitId, rowKey: key, arrived: false },
                      '取消點名',
                      `第${r.place}名 ${r.classCode}${r.name ? ` ${r.name}` : ''} 會改回「還沒到」。`,
                      '取消點名',
                    )
                  : run({ op: 'arrived', unitId: unit.unitId, rowKey: key, arrived: true })
              }
              aria-pressed={here}
              aria-label={`第${r.place}名 ${r.classCode} ${here ? '取消到了' : '到了'}`}
              className={cn(
                'inline-flex min-h-10 shrink-0 items-center gap-1 rounded-lg border-2 px-2.5 text-sm font-bold',
                here
                  ? 'border-emerald-600 bg-emerald-600 text-white'
                  : 'border-slate-300 bg-white text-slate-600 hover:border-emerald-500',
              )}
              data-testid="ceremony-arrived"
            >
              <Check className="size-4" strokeWidth={3} aria-hidden />
              {here ? '到了' : '點名'}
            </button>
          </li>
        );
      })}
      {unit.recordLine && (
        <li className="list-none overflow-hidden rounded-lg">
          <RecordFooter line={unit.recordLine} />
        </li>
      )}
    </ol>
  );
}
