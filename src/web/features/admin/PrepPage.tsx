// 後台「賽前準備」：好幾組一起分工準備運動會，大家都看得到哪一組還剩什麼。
// 最上面：整體進度、各組進度（一眼看出哪一組落後）、只看某一組的篩選。
// 自動檢查：系統依資料自動判斷（checklist.ts），分成六個階段（prep.ts），每一項標上負責的組別（管理者可以改：PrepCheckGroupEditor.tsx）。
// 各組待辦：一組一塊（PrepGroups.tsx），各組只能勾自己這一組的；管理者看全部、改全部，也在這裡管理組別（PrepGroupEditor.tsx）。
// 管理者、紀錄組、各組（組別密碼）看得到；導師、工作人員、裁判看不到。
import { AlertTriangle, Check, CheckCircle2, ChevronDown, ChevronRight, ClipboardCheck, Loader2, Lock, MinusCircle, RefreshCw } from 'lucide-react';
import { useState, type ReactNode } from 'react';
import { Link } from 'react-router';
import { ADMIN_GROUP_NAME, groupTitle, prepCheckGroupsOf, prepGroupsOf, type PrepCheckGroups, type PrepGroup } from '@shared/prepTodos';
import { KEYS, readString, writeString } from '../../services/storage';
import { usePrepSession, usePrepTodos } from '../../stores/prep';
import { useProject } from '../../stores/project';
import { useSession } from '../../stores/session';
import { cn } from '../../ui/cn';
import { MAX_DETAILS, type CheckItem } from './checklist';
import {
  ADMIN_KEY,
  checkGroupKey,
  filterPhases,
  groupBlocks,
  groupPhases,
  groupSummaries,
  overallProgress,
  remainingCount,
  type GroupKey,
  type Progress,
} from './prep';
import { PrepCheckGroupEditor } from './PrepCheckGroupEditor';
import { PracticeCard } from '../practice/PracticeCard';
import { BackupCard } from './BackupCard';
import { PrepGroupEditor } from './PrepGroupEditor';
import { StaffJobsSection } from './StaffJobs';
import { GroupTodoBlock, ProgressBar } from './PrepGroups';
import { usePrepChecklist, usePrepTodoList } from './usePrepChecklist';

const NUMERALS = ['①', '②', '③', '④', '⑤', '⑥'];

/** 這一組的名稱（管理組 = admin） */
const nameOfKey = (key: GroupKey, groups: readonly PrepGroup[]) => (key === ADMIN_KEY ? ADMIN_GROUP_NAME : (groups.find((g) => g.id === key)?.name ?? ''));

export function PrepPage() {
  const check = usePrepChecklist();
  const settings = useProject((s) => s.settings);
  const projectId = useSession((s) => s.projectId);
  const adminToken = useSession((s) => (s.sync.adminVerified ? s.adminToken : ''));
  const todos = usePrepTodoList();
  const who = usePrepTodos((s) => s.who);
  const prepGroupId = usePrepSession((s) => (s.verified ? s.groupId : ''));
  const [filterState, setFilterState] = useState<GroupKey | null>(null);
  if (!check) return null;
  const { items, viewer, busy, reload } = check;
  const admin = viewer === 'admin';
  const groups = prepGroupsOf(settings);
  const overrides = prepCheckGroupsOf(settings);

  // 只看某一組：記在這台裝置（讀不到就看全部）
  const saved = filterState ?? readString(KEYS.prepFilter(projectId)) ?? 'all';
  const filter = saved === 'all' || saved === ADMIN_KEY || groups.some((g) => g.id === saved) ? saved : 'all';
  const setFilter = (key: GroupKey) => {
    setFilterState(key);
    writeString(KEYS.prepFilter(projectId), key);
  };

  const phases = groupPhases(items);
  const shownPhases = filterPhases(phases, filter, groups, overrides);
  const blocks = groupBlocks(todos, groups);
  const shownBlocks = filter === 'all' ? blocks : blocks.filter((b) => b.key === filter);
  const overall = overallProgress(phases, todos);
  const summaries = groupSummaries(items, todos, groups, overrides);
  const remaining = remainingCount(items, todos);
  const loading = items.some((i) => i.state === 'loading');
  const myName = viewer === 'admin' ? '管理者' : viewer === 'group' ? nameOfKey(prepGroupId, groups) : '紀錄組';

  return (
    <div className="max-w-4xl space-y-4" data-testid="prep-page" data-viewer={viewer}>
      {/* 管理者先設好組別、密碼和分工（2026-11-24 使用者要求放最上面） */}
      {admin && <PrepGroupEditor />}
      {admin && adminToken && <BackupCard token={adminToken} />}
      {admin && adminToken && <PracticeCard token={adminToken} />}
      {admin && <StaffJobsSection />}
      <section className="rounded-2xl border border-slate-200 bg-white p-4" aria-label="整體進度" data-testid="prep-overview">
        <div className="flex flex-wrap items-center gap-2">
          <ClipboardCheck className="size-5 shrink-0 text-violet-600" aria-hidden />
          <h3 className="text-base font-bold text-slate-900">整體進度</h3>
          <span
            data-testid="premeet-summary"
            className={cn(
              'rounded-full px-2.5 py-0.5 text-sm font-bold',
              remaining ? 'bg-amber-100 text-amber-800' : loading ? 'bg-slate-100 text-slate-600' : 'bg-emerald-100 text-emerald-800',
            )}
          >
            {remaining ? `還有 ${remaining} 項待處理` : loading ? '檢查中…' : '全部完成'}
          </span>
          <button
            type="button"
            onClick={reload}
            disabled={busy}
            data-testid="premeet-refresh"
            className="ml-auto inline-flex min-h-11 items-center gap-1.5 rounded-xl px-3 text-sm font-semibold text-slate-600 hover:bg-slate-100 disabled:opacity-60"
          >
            <RefreshCw className={cn('size-4', busy && 'animate-spin')} aria-hidden />
            重新檢查
          </button>
        </div>
        <div className="mt-3">
          <ProgressBar progress={overall} label="整體進度" big testId="prep-overall" />
        </div>
        <p className="mt-2 text-sm text-slate-500" data-testid="prep-who">
          {admin
            ? '你是管理者：可以勾所有組別的待辦，也可以在最上面管理組別和各組密碼。自動檢查的項目點一下可以直接到處理的地方。'
            : who
              ? `你是「${myName}」：可以勾、加自己這一組的待辦；別組的只能看。`
              : '你只能看，不能勾。'}
        </p>

        <h4 className="mt-4 text-sm font-bold text-slate-700">各組進度</h4>
        <ul className="mt-2 grid gap-1.5 sm:grid-cols-2" data-testid="prep-group-summary">
          {summaries.map((s) => (
            <li key={s.key}>
              <button
                type="button"
                onClick={() => setFilter(filter === s.key ? 'all' : s.key)}
                aria-pressed={filter === s.key}
                data-testid="prep-group-row"
                data-group={s.key}
                className={cn(
                  'w-full rounded-xl border px-3 py-2 text-left transition-colors',
                  filter === s.key ? 'border-violet-400 bg-violet-50' : 'border-slate-200 hover:bg-slate-50',
                )}
              >
                <span className="flex items-center gap-2">
                  <span className="min-w-0 flex-1 truncate text-sm font-bold text-slate-800">{groupTitle(s)}</span>
                  {s.remaining > 0 ? (
                    <span className="shrink-0 rounded-full bg-amber-100 px-2 text-xs leading-5 font-bold text-amber-800">還有 {s.remaining} 項</span>
                  ) : s.progress.total > 0 ? (
                    <span className="shrink-0 text-xs font-bold text-emerald-700">完成</span>
                  ) : null}
                </span>
                <span className="mt-1 block">
                  <ProgressBar progress={s.progress} label={`${s.name}進度`} />
                </span>
              </button>
            </li>
          ))}
        </ul>
      </section>

      <nav aria-label="只看某一組" className="-mx-4 overflow-x-auto px-4 [scrollbar-width:none] lg:mx-0 lg:px-0" data-testid="prep-filter">
        <ul className="flex gap-1.5">
          {[{ key: 'all', label: '全部' }, { key: ADMIN_KEY, label: ADMIN_GROUP_NAME }, ...groups.map((g) => ({ key: g.id, label: g.name }))].map((c) => (
            <li key={c.key} className="shrink-0">
              <button
                type="button"
                onClick={() => setFilter(c.key)}
                aria-pressed={filter === c.key}
                data-testid="prep-filter-chip"
                data-group={c.key}
                className={cn(
                  'inline-flex min-h-10 items-center rounded-full border px-3 text-sm font-semibold whitespace-nowrap',
                  filter === c.key ? 'border-violet-600 bg-violet-600 text-white' : 'border-slate-200 bg-white text-slate-600 hover:bg-slate-50',
                )}
              >
                {c.label}
              </button>
            </li>
          ))}
        </ul>
      </nav>

      <h3 className="pt-1 text-base font-bold text-slate-900">自動檢查</h3>
      {shownPhases.length === 0 && <p className="text-sm text-slate-500">這一組沒有自動檢查的項目。</p>}
      {shownPhases.map((p) => (
        <PhaseCard
          key={p.id}
          id={p.id}
          numeral={NUMERALS[phases.findIndex((x) => x.id === p.id)]}
          label={p.label}
          progress={p.progress}
          defaultOpen={p.items.some((i) => i.state === 'todo' || i.state === 'loading')}
        >
          <ul className="space-y-2">
            {p.items.map((i) => (
              <CheckRow key={i.id} item={i} link={admin} tag={tagOf(i, groups, overrides)} />
            ))}
          </ul>
        </PhaseCard>
      ))}

      <h3 className="pt-1 text-base font-bold text-slate-900">各組待辦</h3>
      <div className="space-y-3" data-testid="prep-todos">
        {shownBlocks.map((b) => (
          <GroupTodoBlock key={b.key} block={b} who={who} groups={groups} />
        ))}
      </div>

      {admin && <PrepCheckGroupEditor />}
    </div>
  );
}

/** 自動檢查的負責組別標籤（預設組別被刪掉 = 不標） */
function tagOf(item: CheckItem, groups: readonly PrepGroup[], overrides: PrepCheckGroups): string {
  const key = checkGroupKey(item.id, groups, overrides);
  return key === null ? '' : nameOfKey(key, groups);
}

function PhaseCard(props: { id: string; numeral: string; label: string; progress: Progress; defaultOpen: boolean; children: ReactNode }) {
  const { id, numeral, label, progress, defaultOpen, children } = props;
  // 沒按過就依狀態：還有沒做完的打開，全部完成的收起來
  const [userOpen, setUserOpen] = useState<boolean | null>(null);
  const open = userOpen ?? defaultOpen;
  const complete = progress.total > 0 && progress.done === progress.total;
  const empty = progress.total === 0;
  return (
    <section
      className="rounded-2xl border border-slate-200 bg-white"
      aria-label={label}
      data-testid="prep-phase"
      data-phase={id}
      data-open={open ? 'true' : 'false'}
    >
      <button
        type="button"
        onClick={() => setUserOpen(!open)}
        aria-expanded={open}
        data-testid="prep-phase-toggle"
        className="flex min-h-14 w-full items-center gap-3 rounded-2xl px-4 py-3 text-left hover:bg-slate-50"
      >
        <span
          className={cn(
            'flex size-8 shrink-0 items-center justify-center rounded-full text-base font-bold',
            complete ? 'bg-emerald-100 text-emerald-700' : 'bg-violet-100 text-violet-700',
          )}
          aria-hidden
        >
          {complete ? <Check className="size-4.5" /> : numeral}
        </span>
        <span className="min-w-0 flex-1">
          <span className="flex flex-wrap items-center gap-x-2">
            <span className="font-bold text-slate-900">{label}</span>
            {complete && <span className="text-xs font-bold text-emerald-700">全部完成</span>}
            {empty && <span className="text-xs font-semibold text-slate-400">沒有要做的</span>}
          </span>
          {!empty && (
            <span className="mt-1 block" data-testid="prep-phase-progress">
              <ProgressBar progress={progress} label={`${label}進度`} />
            </span>
          )}
        </span>
        {open ? <ChevronDown className="size-5 shrink-0 text-slate-400" aria-hidden /> : <ChevronRight className="size-5 shrink-0 text-slate-400" aria-hidden />}
      </button>
      {open && <div className="px-4 pb-4">{children}</div>}
    </section>
  );
}

const STATE_STYLE: Record<CheckItem['state'], string> = {
  todo: 'border-amber-300 bg-amber-50',
  loading: 'border-slate-200 bg-slate-50',
  ok: 'border-emerald-200 bg-white',
  skip: 'border-slate-200 bg-white',
  hidden: 'border-slate-200 bg-slate-50',
};

const HOVER_STYLE: Record<CheckItem['state'], string> = {
  todo: 'hover:bg-amber-100',
  loading: 'hover:bg-slate-100',
  ok: 'hover:bg-emerald-50',
  skip: 'hover:bg-slate-50',
  hidden: 'hover:bg-slate-100',
};

function StateIcon({ state }: { state: CheckItem['state'] }) {
  if (state === 'ok') return <CheckCircle2 className="size-5 text-emerald-600" aria-label="完成" />;
  if (state === 'todo') return <AlertTriangle className="size-5 text-amber-600" aria-label="待處理" />;
  if (state === 'loading') return <Loader2 className="size-5 animate-spin text-slate-400" aria-label="讀取中" />;
  if (state === 'hidden') return <Lock className="size-5 text-slate-400" aria-label="只有管理者看得到" />;
  return <MinusCircle className="size-5 text-slate-400" aria-label="不適用" />;
}

/** 一項自動檢查；管理者點了到處理的地方，其他人只能看 */
function CheckRow({ item, link, tag }: { item: CheckItem; link: boolean; tag: string }) {
  const extra = item.details.length - MAX_DETAILS;
  const body = (
    <>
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
          {tag && (
            <span className="rounded-full bg-slate-100 px-2 text-xs leading-5 font-semibold text-slate-600" data-testid="premeet-group">
              {tag}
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
      {link && (
        <span className="mt-0.5 inline-flex shrink-0 items-center gap-0.5 text-xs font-semibold text-violet-700">
          <span className="hidden sm:inline">{item.linkLabel}</span>
          <ChevronRight className="size-4" aria-hidden />
        </span>
      )}
    </>
  );
  const box = 'flex min-h-11 items-start gap-2.5 rounded-xl border px-3 py-2.5 text-left';
  return (
    <li data-testid="premeet-item" data-check={item.id} data-state={item.state}>
      {link ? (
        <Link
          to={item.to}
          aria-label={`${item.label}：${item.summary}（${item.linkLabel}）`}
          className={cn(box, 'transition-colors', STATE_STYLE[item.state], HOVER_STYLE[item.state])}
        >
          {body}
        </Link>
      ) : (
        <div className={cn(box, STATE_STYLE[item.state])}>{body}</div>
      )}
    </li>
  );
}
