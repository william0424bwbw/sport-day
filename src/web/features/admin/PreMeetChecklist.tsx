// 後台首頁（班級）最上方的「賽前檢查清單」：自動檢查還有哪些事沒做好，每一項可以點過去處理。
// 檢查邏輯在 checklist.ts（純函式）；這裡負責讀名單、抽籤、成績、紀錄組密碼狀態、版本紀錄、雲端資料檢查。
import { AlertTriangle, CheckCircle2, ChevronDown, ChevronRight, ClipboardCheck, Loader2, MinusCircle, RefreshCw } from 'lucide-react';
import { useCallback, useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router';
import { isPracticeId } from '@shared/practice';
import type { IntegrityIssue } from '@shared/types';
import { fetchIntegrityIssues, fetchSnapshots, getRecordPasswordMeta } from '../../services/api';
import { useDraws } from '../../stores/draws';
import { useProject } from '../../stores/project';
import { useResults } from '../../stores/results';
import { useRoster } from '../../stores/roster';
import { useSession } from '../../stores/session';
import { cn } from '../../ui/cn';
import { buildChecklist, MAX_DETAILS, todoCount, type CheckItem, type SnapshotLike } from './checklist';

export function PreMeetChecklist() {
  const token = useSession((s) => (s.sync.adminVerified ? s.adminToken : ''));
  const projectId = useSession((s) => s.projectId);
  const venues = useProject((s) => s.venues);
  const days = useProject((s) => s.dates);
  const events = useProject((s) => s.events);
  const settings = useProject((s) => s.settings);
  const rosterLoaded = useRoster((s) => s.loaded);
  const entries = useRoster((s) => s.entries);
  const drawsLoaded = useDraws((s) => s.loaded);
  const codes = useDraws((s) => s.codes);
  const resultsLoaded = useResults((s) => s.loaded);
  const units = useResults((s) => s.units);
  const [passwordSet, setPasswordSet] = useState<boolean | null>(null);
  const [snapshots, setSnapshots] = useState<SnapshotLike[] | null>(null);
  const [integrityIssues, setIntegrityIssues] = useState<IntegrityIssue[] | null>(null);
  const [showDone, setShowDone] = useState(false);
  const [busy, setBusy] = useState(false);
  const cloudVersion = useSession((s) => s.sync.updatedAt);

  /** 雲端資料檢查（賽程指到已刪除的比賽日、場地）；讀不到（離線）時顯示「讀取中」，不當成有問題 */
  const loadIntegrity = useCallback(async () => {
    if (!token) return;
    await fetchIntegrityIssues(projectId, token)
      .then(setIntegrityIssues)
      .catch(() => setIntegrityIssues(null));
  }, [token, projectId]);

  /** 讀檢查需要的資料（名單、抽籤、成績用共用的 store；密碼狀態、版本紀錄、雲端資料檢查另外讀） */
  const load = useCallback(
    async (force: boolean) => {
      if (!token) return;
      setBusy(true);
      const tasks: Promise<unknown>[] = [];
      if (force || !useRoster.getState().loaded) tasks.push(useRoster.getState().load());
      if (force || !useDraws.getState().loaded) tasks.push(useDraws.getState().load());
      tasks.push(useResults.getState().load({ admin: token }));
      tasks.push(
        getRecordPasswordMeta(projectId, token)
          .then((m) => setPasswordSet(m.set))
          .catch(() => setPasswordSet(null)),
      );
      tasks.push(
        fetchSnapshots(projectId, token)
          .then(setSnapshots)
          .catch(() => setSnapshots(null)),
      );
      if (force) tasks.push(loadIntegrity());
      await Promise.allSettled(tasks);
      setBusy(false);
    },
    [token, projectId, loadIntegrity],
  );

  useEffect(() => {
    // 下一個 microtask 才開始讀，避免在 effect 裡同步 setState
    void Promise.resolve().then(() => load(false));
  }, [load]);

  // 雲端資料檢查：打開時讀一次，之後雲端每存一次檔（版本號變了）再讀一次，修好後會自動變成完成
  useEffect(() => {
    void Promise.resolve().then(loadIntegrity);
  }, [loadIntegrity, cloudVersion]);

  const items = useMemo(
    () =>
      buildChecklist({
        now: new Date(),
        practice: isPracticeId(projectId),
        venues,
        days,
        events,
        settings,
        roster: rosterLoaded ? entries : null,
        drawCodes: drawsLoaded ? codes : null,
        results: resultsLoaded ? units : null,
        recordPasswordSet: passwordSet,
        snapshots,
        integrityIssues,
      }),
    [projectId, venues, days, events, settings, rosterLoaded, entries, drawsLoaded, codes, resultsLoaded, units, passwordSet, snapshots, integrityIssues],
  );

  if (!token) return null;

  const todo = todoCount(items);
  const pending = items.filter((i) => i.state === 'todo' || i.state === 'loading');
  const done = items.filter((i) => i.state === 'ok' || i.state === 'skip');

  return (
    <section className="rounded-2xl border border-slate-200 bg-white p-4" aria-label="賽前檢查清單" data-testid="premeet-checklist">
      <div className="flex flex-wrap items-center gap-2">
        <ClipboardCheck className="size-5 shrink-0 text-violet-600" aria-hidden />
        <h3 className="text-base font-bold text-slate-900">賽前檢查清單</h3>
        <span
          data-testid="premeet-summary"
          className={cn('rounded-full px-2.5 py-0.5 text-sm font-bold', todo ? 'bg-amber-100 text-amber-800' : 'bg-emerald-100 text-emerald-800')}
        >
          {todo ? `還有 ${todo} 項待處理` : pending.length ? '檢查中…' : '全部完成'}
        </span>
        <button
          type="button"
          onClick={() => void load(true)}
          disabled={busy}
          data-testid="premeet-refresh"
          className="ml-auto inline-flex min-h-11 items-center gap-1.5 rounded-xl px-3 text-sm font-semibold text-slate-600 hover:bg-slate-100 disabled:opacity-60"
        >
          <RefreshCw className={cn('size-4', busy && 'animate-spin')} aria-hidden />
          重新檢查
        </button>
      </div>
      <p className="mt-1 text-sm text-slate-500">運動會前把下面的項目都處理好；點一項可以直接到處理的地方。</p>

      {pending.length > 0 && (
        <ul className="mt-3 space-y-2" data-testid="premeet-pending">
          {pending.map((i) => (
            <CheckRow key={i.id} item={i} />
          ))}
        </ul>
      )}

      {done.length > 0 && (
        <div className="mt-3">
          <button
            type="button"
            onClick={() => setShowDone((v) => !v)}
            aria-expanded={showDone}
            data-testid="premeet-done-toggle"
            className="inline-flex min-h-11 items-center gap-1.5 rounded-xl px-2 text-sm font-semibold text-emerald-700 hover:bg-emerald-50"
          >
            {showDone ? <ChevronDown className="size-4" aria-hidden /> : <ChevronRight className="size-4" aria-hidden />}
            已完成 {done.length} 項
          </button>
          {showDone && (
            <ul className="mt-2 space-y-2" data-testid="premeet-done">
              {done.map((i) => (
                <CheckRow key={i.id} item={i} />
              ))}
            </ul>
          )}
        </div>
      )}
    </section>
  );
}

const STATE_STYLE: Record<CheckItem['state'], string> = {
  todo: 'border-amber-300 bg-amber-50 hover:bg-amber-100',
  loading: 'border-slate-200 bg-slate-50 hover:bg-slate-100',
  ok: 'border-emerald-200 bg-white hover:bg-emerald-50',
  skip: 'border-slate-200 bg-white hover:bg-slate-50',
};

function StateIcon({ state }: { state: CheckItem['state'] }) {
  if (state === 'ok') return <CheckCircle2 className="size-5 text-emerald-600" aria-label="完成" />;
  if (state === 'todo') return <AlertTriangle className="size-5 text-amber-600" aria-label="待處理" />;
  if (state === 'loading') return <Loader2 className="size-5 animate-spin text-slate-400" aria-label="讀取中" />;
  return <MinusCircle className="size-5 text-slate-400" aria-label="不適用" />;
}

function CheckRow({ item }: { item: CheckItem }) {
  const extra = item.details.length - MAX_DETAILS;
  return (
    <li data-testid="premeet-item" data-check={item.id} data-state={item.state}>
      <Link
        to={item.to}
        aria-label={`${item.label}：${item.summary}（${item.linkLabel}）`}
        className={cn('flex min-h-11 items-start gap-2.5 rounded-xl border px-3 py-2.5 text-left transition-colors', STATE_STYLE[item.state])}
      >
        <span className="mt-0.5 shrink-0">
          <StateIcon state={item.state} />
        </span>
        <span className="min-w-0 flex-1">
          <span className="flex flex-wrap items-center gap-x-2 gap-y-0.5">
            <span className="font-bold text-slate-900">{item.label}</span>
            {item.state === 'todo' && item.count !== null && (
              <span className="rounded-full bg-amber-500 px-2 text-xs leading-5 font-bold text-white" data-testid="premeet-count">
                {item.count}
              </span>
            )}
          </span>
          <span className="block text-sm text-slate-600">{item.summary}</span>
          {item.state === 'todo' && item.details.length > 0 && (
            <ul className="mt-1 space-y-0.5 text-sm text-slate-700" data-testid="premeet-details">
              {item.details.slice(0, MAX_DETAILS).map((d, k) => (
                <li key={k} className="break-words">
                  ・{d}
                </li>
              ))}
              {extra > 0 && <li className="text-slate-500">…還有 {extra} 項</li>}
            </ul>
          )}
        </span>
        <span className="mt-0.5 inline-flex shrink-0 items-center gap-0.5 text-xs font-semibold text-violet-700">
          <span className="hidden sm:inline">{item.linkLabel}</span>
          <ChevronRight className="size-4" aria-hidden />
        </span>
      </Link>
    </li>
  );
}
