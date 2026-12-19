// 司令台「現在進行」播報卡（頒獎・司令台頁最上面；2026-12-02 使用者要求和大隊接力播報卡合在同一區）。
// 現在這個時段的比賽（開始前 10 分鐘到結束；沒有就是今天下一項）自動選好，也可以自己換。
// 一次一組，大字照著念道次介紹：「第 1 道 301 王小明」；大隊接力念「第 1 道 601 紅棒・黃衣」、對列接力念班級顏色。
// 念完按「介紹完，下一組」（只記在這台裝置，給司令台自己知道念到哪；發令自己等播報念完，不用看）。
// 名單、道次來自成績記錄表（抽籤、決賽道次）；那邊改了這裡跟著變。邏輯在 shared/laneIntro.ts。
import { Check, ChevronDown, ChevronLeft, ChevronRight, Megaphone } from 'lucide-react';
import { useMemo, useRef, useState, type PointerEvent } from 'react';
import { introHeats, introLineText, liveIntroEvent } from '@shared/laneIntro';
import { RECORD_LABELS } from '@shared/meetRecords';
import { itemKind } from '@shared/results';
import { checkInSheets, recordSheets } from '@shared/sheets';
import { useNowMin } from '../../hooks/useNowMin';
import { KEYS, readJSON, writeJSON } from '../../services/storage';
import { useProject } from '../../stores/project';
import { useSession } from '../../stores/session';
import { cn } from '../../ui/cn';
import { toast } from '../../ui/Toast';
import { useSheetInput } from '../results/sheetData';

export function NowRunningCard() {
  const input = useSheetInput();
  const events = useProject((s) => s.events);
  const days = useProject((s) => s.dates);
  const projectId = useSession((s) => s.projectId);
  const nowMin = useNowMin();

  // 有徑賽單位的賽程（田賽不用道次介紹）
  const sheets = useMemo(
    () =>
      checkInSheets(input).filter((s) =>
        s.unitIds.some((id) => {
          const d = input.defs.find((x) => x.id === id);
          return d && itemKind(d.item) === 'track';
        }),
      ),
    [input],
  );
  const records = useMemo(() => new Map(recordSheets(input, null, false).map((r) => [r.unitId, r])), [input]);
  const candidates = useMemo(
    () => sheets.flatMap((s) => events.filter((e) => e.id === s.eventId).map((e) => ({ ...e, dateId: e.dateId ?? '' }))),
    [sheets, events],
  );
  const live = liveIntroEvent(candidates, days, nowMin, new Date());
  const liveNow = live !== null && nowMin >= live.startMin - 10 && nowMin <= live.endMin;

  const [open, setOpen] = useState(liveNow);
  const [picked, setPicked] = useState<string | null>(null);
  // 進入新的比賽時段：自動打開、換到那一項（只在剛進入時換，之後可以自己換）
  const [seenLive, setSeenLive] = useState<string | null>(null);
  if (liveNow && live.id !== seenLive) {
    setSeenLive(live.id);
    setOpen(true);
    setPicked(live.id);
  }

  const eventId = picked && sheets.some((s) => s.eventId === picked) ? picked : (live?.id ?? sheets[0]?.eventId ?? null);
  const sheet = sheets.find((s) => s.eventId === eventId) ?? null;
  const heats = useMemo(
    () => (sheet ? introHeats(sheet.unitIds.flatMap((id) => records.get(id) ?? []), input.bigRelay) : []),
    [sheet, records, input.bigRelay],
  );

  // 介紹完的組（這台裝置）
  const doneKey = KEYS.introDone(projectId, eventId ?? '');
  const [doneState, setDoneState] = useState<{ key: string; list: string[] } | null>(null);
  const done = new Set(doneState?.key === doneKey ? doneState.list : (readJSON<string[]>(doneKey) ?? []));
  const setDone = (list: string[]) => {
    setDoneState({ key: doneKey, list });
    writeJSON(doneKey, list);
  };
  const [heatState, setHeatState] = useState<{ eventId: string | null; index: number | null }>({ eventId: null, index: null });
  const firstUndone = Math.max(0, heats.findIndex((h) => !done.has(h.key)));
  const index = Math.min(heats.length - 1, heatState.eventId === eventId && heatState.index !== null ? heatState.index : firstUndone);
  const heat = heats[index] ?? null;
  const go = (i: number) => setHeatState({ eventId, index: Math.max(0, Math.min(heats.length - 1, i)) });
  const finish = () => {
    if (!heat) return;
    setDone([...new Set([...done, heat.key])]);
    if (index < heats.length - 1) go(index + 1);
  };
  /** 按錯「介紹完」：長按綠色的組別號碼改回「還沒介紹」，並跳回那一組（12/7 使用者） */
  const undo = (i: number) => {
    const h = heats[i];
    if (!h || !done.has(h.key)) return;
    setDone([...done].filter((k) => k !== h.key));
    go(i);
    toast(`第 ${i + 1} 組改回「還沒介紹」`, 'success');
  };
  const press = useLongPress(undo);

  if (sheets.length === 0) return null;
  return (
    <section className="rounded-2xl border-2 border-rose-300 bg-rose-50" aria-label="現在進行" data-testid="now-running" data-open={open || undefined}>
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        aria-expanded={open}
        className="flex min-h-12 w-full items-center gap-2 px-4 text-left"
        data-testid="now-running-toggle"
      >
        <Megaphone className="size-5 shrink-0 text-rose-600" aria-hidden />
        <span className="min-w-0 flex-1 truncate font-black text-rose-900">
          現在進行・道次介紹
          {liveNow && <span className="ml-2 rounded-full bg-rose-600 px-2 py-0.5 text-xs font-bold text-white">比賽中</span>}
          {!open && sheet && <span className="ml-2 text-sm font-bold text-rose-800/80">{sheet.title}</span>}
        </span>
        <ChevronDown className={cn('size-5 text-rose-400 transition-transform', open && 'rotate-180')} aria-hidden />
      </button>
      {open && (
        <div className="space-y-3 px-4 pb-4">
          <label className="flex flex-wrap items-center gap-2 text-sm font-semibold text-rose-900">
            項目
            <select
              value={eventId ?? ''}
              onChange={(e) => setPicked(e.target.value)}
              className="min-h-10 min-w-0 flex-1 rounded-xl border border-rose-200 bg-white px-2 text-sm font-bold text-slate-900"
              data-testid="now-running-event"
            >
              {sheets.map((s) => (
                <option key={s.eventId} value={s.eventId}>
                  {[s.day.split(/\s/)[0], s.time.split('–')[0], s.title].filter(Boolean).join(' ')}
                </option>
              ))}
            </select>
          </label>

          {heats.length > 0 && (
            <ol className="flex flex-wrap gap-1.5" aria-label="選組別" data-testid="now-running-heats">
              {heats.map((h, i) => (
                <li key={h.key}>
                  <button
                    type="button"
                    onClick={() => press.clicked() && go(i)}
                    {...(done.has(h.key) ? press.bind(i) : {})}
                    title={done.has(h.key) ? '長按改回「還沒介紹」' : undefined}
                    aria-current={i === index ? 'step' : undefined}
                    className={cn(
                      'inline-flex min-h-9 items-center gap-1 rounded-lg border px-2.5 text-sm font-bold',
                      i === index ? 'border-rose-600 bg-rose-600 text-white' : done.has(h.key) ? 'border-emerald-300 bg-emerald-50 text-emerald-800' : 'border-rose-200 bg-white text-rose-800',
                    )}
                    data-testid="now-running-heat"
                    data-done={done.has(h.key) || undefined}
                  >
                    {done.has(h.key) && <Check className="size-3.5" aria-hidden />}
                    {i + 1}
                  </button>
                </li>
              ))}
            </ol>
          )}
          {/* 有介紹完的組才標：按錯怎麼改回（12/7 使用者：標注上去） */}
          {heats.some((h) => done.has(h.key)) && (
            <p
              className="flex items-center gap-1.5 rounded-lg border border-emerald-300 bg-emerald-50 px-2.5 py-1.5 text-sm font-bold text-emerald-900"
              data-testid="now-running-undo-hint"
            >
              <Check className="size-4 shrink-0" aria-hidden />
              按錯「介紹完」？長按綠色的組別號碼（約 1 秒），就會改回「還沒介紹」。
            </p>
          )}

          {heat ? (
            <div className="rounded-2xl bg-white p-3" data-testid="now-running-current">
              <h3 className="text-xl font-black text-rose-900 sm:text-2xl" data-testid="now-running-title">
                {heat.title}
              </h3>
              {heat.meetRecord && (
                <p className="mt-1 text-base font-bold text-amber-800 sm:text-lg" data-testid="now-running-meet-record">
                  {heat.meetRecord}
                </p>
              )}
              {heat.note ? (
                <p className="mt-2 text-base font-semibold text-slate-600">{heat.note}</p>
              ) : (
                <ol className="mt-2 divide-y divide-slate-100">
                  {heat.lines.map((l, i) => (
                    <li key={`${l.classCode}-${i}`} className="py-1.5 text-2xl font-black text-slate-900 sm:text-3xl" data-testid="now-running-line">
                      {introLineText(l)}
                      {l.heatMark && (
                        <span className="ml-3 whitespace-nowrap text-lg font-bold text-slate-500 sm:text-xl" data-testid="now-running-heat-mark">
                          預賽 {l.heatMark}
                        </span>
                      )}
                      {l.heatRecord && (
                        <span
                          className={cn(
                            'ml-2 inline-block whitespace-nowrap rounded-md px-2 py-0.5 align-middle text-base font-black text-white sm:text-lg',
                            l.heatRecord === 'break' ? 'bg-red-600' : 'bg-amber-500',
                          )}
                          data-testid="now-running-heat-record"
                        >
                          {RECORD_LABELS[l.heatRecord]}
                        </span>
                      )}
                    </li>
                  ))}
                </ol>
              )}
              <div className="mt-3 flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => go(index - 1)}
                  disabled={index === 0}
                  className="inline-flex min-h-12 items-center gap-1 rounded-xl border border-slate-300 px-3 font-bold text-slate-700 disabled:opacity-40"
                  aria-label="上一組"
                >
                  <ChevronLeft className="size-5" aria-hidden />
                </button>
                <button
                  type="button"
                  onClick={finish}
                  className={cn(
                    'inline-flex min-h-12 flex-1 items-center justify-center gap-1.5 rounded-xl px-3 text-lg font-black text-white',
                    done.has(heat.key) ? 'bg-emerald-600' : 'bg-rose-600 active:bg-rose-700',
                  )}
                  data-testid="now-running-done"
                >
                  <Check className="size-5" aria-hidden />
                  {done.has(heat.key) ? '已介紹' : '介紹完'}
                  {index < heats.length - 1 && '，下一組'}
                </button>
                <button
                  type="button"
                  onClick={() => go(index + 1)}
                  disabled={index >= heats.length - 1}
                  className="inline-flex min-h-12 items-center gap-1 rounded-xl border border-slate-300 px-3 font-bold text-slate-700 disabled:opacity-40"
                  aria-label="下一組"
                >
                  <ChevronRight className="size-5" aria-hidden />
                </button>
              </div>
            </div>
          ) : (
            <p className="text-sm text-rose-900/80">這一項還沒有名單。</p>
          )}
          <p className="text-xs text-rose-900/70">
            名單、道次照抽籤分組和決賽道次；接力的顏色在「抽籤分組」輸入。「介紹完」只記在這台裝置。
          </p>
        </div>
      )}
    </section>
  );
}

/**
 * 長按（0.6 秒）：手機、電腦都能用。長按觸發後，放開時那一下點擊不算（不會又跳組）。
 * bind(i) 掛在按鈕上；onClick 先問 clicked()，false = 剛剛是長按。
 */
function useLongPress(onLong: (i: number) => void, ms = 600) {
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const fired = useRef(false);
  const cancel = () => {
    if (timer.current) clearTimeout(timer.current);
    timer.current = null;
  };
  return {
    bind: (i: number) => ({
      onPointerDown: (e: PointerEvent) => {
        if (e.button !== 0) return;
        fired.current = false;
        cancel();
        timer.current = setTimeout(() => {
          fired.current = true;
          onLong(i);
        }, ms);
      },
      onPointerUp: cancel,
      onPointerLeave: cancel,
      onPointerCancel: cancel,
      // 手機長按不要跳出系統選單
      onContextMenu: (e: { preventDefault: () => void }) => e.preventDefault(),
      style: { WebkitTouchCallout: 'none', userSelect: 'none' } as const,
    }),
    clicked: () => {
      if (!fired.current) return true;
      fired.current = false;
      return false;
    },
  };
}
