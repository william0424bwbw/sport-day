// 「x 分鐘前更新」＋「更新」按鈕（成績公告、總錦標共用）
import { RefreshCw } from 'lucide-react';
import type { ReactNode } from 'react';
import { updatedAgo } from '@shared/resultBoard';
import { useNow } from '../../hooks/useNow';
import { useResults } from '../../stores/results';
import { cn } from '../../ui/cn';
import { refreshResults } from './useResultsRefresh';

export function RefreshBar({ children }: { children?: ReactNode }) {
  const loadedAt = useResults((s) => s.loadedAt);
  const loading = useResults((s) => s.loading);
  const error = useResults((s) => s.error);
  const now = useNow(15_000);
  return (
    <div className="flex flex-wrap items-center gap-x-3 gap-y-1.5">
      <div className="min-w-0 flex-1">{children}</div>
      <span className="text-xs text-slate-500" data-testid="board-updated" aria-live="polite">
        {loading ? '更新中…' : updatedAgo(Math.max(now, loadedAt ?? 0), loadedAt)}
        {error && !loading && <span className="ml-1 font-semibold text-rose-700">（{error}）</span>}
      </span>
      <button
        type="button"
        onClick={refreshResults}
        disabled={loading}
        className="inline-flex min-h-9 items-center gap-1 rounded-lg border border-slate-300 bg-white px-2.5 text-sm font-bold text-slate-700 hover:bg-slate-50 disabled:opacity-60"
      >
        <RefreshCw className={cn('size-4', loading && 'animate-spin motion-reduce:animate-none')} aria-hidden />
        更新
      </button>
    </div>
  );
}
