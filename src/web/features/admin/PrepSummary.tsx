// 後台首頁（班級）最上方的一行「賽前準備」摘要：還有幾項待處理、哪幾組還有，點了到「賽前準備」頁看全部。
// 檢查和「賽前準備」頁相同（usePrepChecklist），再加上各組待辦還沒打勾的。
import { AlertTriangle, CheckCircle2, ChevronRight, Loader2 } from 'lucide-react';
import { Link } from 'react-router';
import { prepCheckGroupsOf, prepGroupsOf } from '@shared/prepTodos';
import { useProject } from '../../stores/project';
import { cn } from '../../ui/cn';
import { remainingText } from './prep';
import { adminPath } from './sections';
import { usePrepChecklist, usePrepTodoList } from './usePrepChecklist';

export function PrepSummary() {
  const check = usePrepChecklist();
  const settings = useProject((s) => s.settings);
  const todos = usePrepTodoList();
  if (!check || check.viewer !== 'admin') return null;
  const remaining = remainingText(check.items, todos, prepGroupsOf(settings), prepCheckGroupsOf(settings));
  const loading = check.items.some((i) => i.state === 'loading');
  const state = remaining ? 'todo' : loading ? 'loading' : 'ok';
  const text = remaining || (loading ? '檢查中…' : '全部完成');

  return (
    <Link
      to={adminPath('prep')}
      data-testid="premeet-checklist"
      data-state={state}
      aria-label={`賽前準備：${text}（到賽前準備）`}
      className={cn(
        'flex min-h-12 items-center gap-2.5 rounded-2xl border px-4 py-2.5 transition-colors',
        state === 'todo' && 'border-amber-300 bg-amber-50 hover:bg-amber-100',
        state === 'loading' && 'border-slate-200 bg-white hover:bg-slate-50',
        state === 'ok' && 'border-emerald-200 bg-emerald-50 hover:bg-emerald-100',
      )}
    >
      {state === 'todo' && <AlertTriangle className="size-5 shrink-0 text-amber-600" aria-hidden />}
      {state === 'loading' && <Loader2 className="size-5 shrink-0 animate-spin text-slate-400" aria-hidden />}
      {state === 'ok' && <CheckCircle2 className="size-5 shrink-0 text-emerald-600" aria-hidden />}
      <span className="min-w-0 flex-1 text-sm">
        <span className="font-bold text-slate-900">賽前準備：</span>
        <span
          data-testid="premeet-summary"
          className={cn('font-bold', state === 'todo' ? 'text-amber-800' : state === 'ok' ? 'text-emerald-800' : 'text-slate-600')}
        >
          {text}
        </span>
      </span>
      <span className="inline-flex shrink-0 items-center gap-0.5 text-xs font-semibold text-violet-700">
        <span className="hidden sm:inline">到賽前準備</span>
        <ChevronRight className="size-4" aria-hidden />
      </span>
    </Link>
  );
}
