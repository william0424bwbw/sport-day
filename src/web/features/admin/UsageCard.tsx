// 後台「系統 → 用量」（使用者 12/1 同意）：Cloudflare 付費版（Workers Paid）本月額度用了多少、現在多少人連線。只有管理者看得到。
// 資料：GET /api/projects/:id/usage（Worker 查 Cloudflare 統計 API、快取 5 分鐘，不讀 D1）。格式見 src/shared/usage.ts。
// 超過 70% 變紅並提醒本月額度快用完（12/21 改成付費版額度）。
import { formatCount, formatPercent, isWarn, usageRatio, type UsageMetric, type UsageReport } from '@shared/usage';
import { AlertTriangle, Gauge, RefreshCw, Users } from 'lucide-react';
import { useEffect, useState } from 'react';
import { fetchUsage } from '../../services/api';
import { useSession } from '../../stores/session';
import { Button } from '../../ui/Button';
import { cn } from '../../ui/cn';

const pad = (n: number) => String(n).padStart(2, '0');
const clock = (ms: number) => {
  const d = new Date(ms);
  return `${pad(d.getHours())}:${pad(d.getMinutes())}`;
};
/** UTC 日期 → 「12/3」 */
const shortDate = (date: string) => `${Number(date.slice(5, 7))}/${Number(date.slice(8, 10))}`;

/** 每 5 分鐘自動更新（Worker 也是快取 5 分鐘，再快沒有意義） */
const AUTO_REFRESH_MS = 5 * 60_000;

function DayBars({ metric }: { metric: UsageMetric }) {
  const max = Math.max(metric.period === 'day' ? metric.limit : 0, ...metric.days.map((d) => d.total), 1);
  return (
    <div className="flex h-10 items-end gap-0.5" role="img" aria-label={`${metric.label}過去 7 天`}>
      {metric.days.map((d, i) => {
        const today = i === metric.days.length - 1;
        const warn = metric.period === 'day' && d.total / metric.limit >= 0.7;
        return (
          <div key={d.date} className="flex h-full flex-1 flex-col justify-end" title={`${shortDate(d.date)}：${formatCount(d.total)}（本系統 ${formatCount(d.mine)}）`}>
            <div
              className={cn('w-full rounded-t-[3px]', warn ? 'bg-rose-500' : today ? 'bg-sky-600' : 'bg-sky-300')}
              style={{ height: `${Math.max(d.total > 0 ? 2 : 0, (d.total / max) * 100)}%` }}
            />
          </div>
        );
      })}
    </div>
  );
}

function MetricRow({ metric }: { metric: UsageMetric }) {
  const ratio = usageRatio(metric);
  const warn = isWarn(metric);
  return (
    <li className={cn('space-y-1.5 rounded-xl border p-3', warn ? 'border-rose-300 bg-rose-50' : 'border-slate-200 bg-white')} data-testid="usage-metric" data-metric={metric.id}>
      <div className="flex flex-wrap items-baseline gap-x-2">
        <span className="font-semibold text-slate-900">{metric.label}</span>
        <span className="ml-auto text-sm tabular-nums text-slate-700">
          <b className={cn('text-base', warn ? 'text-rose-700' : 'text-slate-900')}>{formatPercent(ratio)}</b>
          <span className="text-slate-500">
            {' '}
            {formatCount(metric.used)} / {formatCount(metric.limit)}
          </span>
        </span>
      </div>
      <div className="h-2.5 overflow-hidden rounded-full bg-slate-200" role="progressbar" aria-valuenow={Math.round(ratio * 100)} aria-valuemin={0} aria-valuemax={100} aria-label={metric.label}>
        <div className={cn('h-full rounded-full', warn ? 'bg-rose-500' : 'bg-sky-600')} style={{ width: `${Math.min(100, ratio * 100)}%` }} />
      </div>
      <div className="flex items-end gap-3">
        <p className="flex-1 text-xs text-slate-500">
          {metric.period === 'day' ? '今天' : '本月'}本系統用了 {formatCount(metric.mine)}
          {metric.used > metric.mine ? `，其他網站 ${formatCount(metric.used - metric.mine)}` : ''}
        </p>
        <div className="w-32 shrink-0">
          <DayBars metric={metric} />
          <div className="mt-0.5 flex justify-between text-[10px] text-slate-400">
            <span>{shortDate(metric.days[0]?.date ?? '')}</span>
            <span>今天</span>
          </div>
        </div>
      </div>
      {warn && (
        <p className="flex items-start gap-1.5 rounded-lg bg-white px-2.5 py-1.5 text-sm font-semibold text-rose-700">
          <AlertTriangle className="mt-0.5 size-4 shrink-0" aria-hidden />
          超過 70%：本月額度快用完，超過的部分會另外計費（網站不會停）
        </p>
      )}
    </li>
  );
}

export function UsageCard({ token }: { token: string }) {
  const projectId = useSession((s) => s.projectId);
  const [report, setReport] = useState<UsageReport | null>(null);
  const [error, setError] = useState('');
  // 第一次讀之前 busy = true（顯示「讀取中…」）
  const [busy, setBusy] = useState(true);

  // 版本號一變就重讀：按「重新整理」、每 5 分鐘（畫面在前景時）
  const [version, setVersion] = useState(0);
  const load = () => {
    setBusy(true);
    setVersion((v) => v + 1);
  };

  useEffect(() => {
    let alive = true;
    fetchUsage(projectId, token)
      .then((r) => {
        if (!alive) return;
        setReport(r);
        setError('');
      })
      .catch((err: unknown) => alive && setError(err instanceof Error ? err.message : '讀不到用量'))
      .finally(() => alive && setBusy(false));
    return () => {
      alive = false;
    };
  }, [projectId, token, version]);

  useEffect(() => {
    const t = window.setInterval(() => {
      if (document.visibilityState === 'visible') setVersion((v) => v + 1);
    }, AUTO_REFRESH_MS);
    return () => window.clearInterval(t);
  }, []);

  const online = report?.online;
  return (
    <section className="space-y-3 rounded-2xl border border-sky-200 bg-white p-4" aria-label="用量" data-testid="usage-card">
      <div className="flex flex-wrap items-center gap-2">
        <Gauge className="size-5 shrink-0 text-sky-600" aria-hidden />
        <h3 className="text-base font-bold text-slate-900">用量</h3>
        <span className="text-sm text-slate-500">{report ? `${clock(report.fetchedAt)} 的統計` : busy ? '讀取中…' : ''}</span>
        <Button size="sm" icon={<RefreshCw className={cn('size-3.5', busy && 'animate-spin')} />} onClick={load} disabled={busy} className="ml-auto" data-testid="usage-refresh">
          重新整理
        </Button>
      </div>

      {online && (
        <div className="flex flex-wrap items-center gap-x-4 gap-y-1 rounded-xl bg-sky-50 px-3 py-2 text-sm text-slate-700" data-testid="usage-online">
          <Users className="size-4 text-sky-600" aria-hidden />
          <span>
            現在連線 <b className="text-lg tabular-nums text-slate-900">{online.now}</b> 台
          </span>
          <span>
            今天最多同時 <b className="tabular-nums text-slate-900">{online.peakToday}</b> 台{online.peakAt ? `（${clock(online.peakAt)}）` : ''}
          </span>
        </div>
      )}

      {error && <p className="text-sm text-rose-700">{error}</p>}

      {report && !report.configured && (
        <p className="rounded-xl bg-amber-50 p-3 text-sm text-amber-800" data-testid="usage-not-configured">
          還沒設定 Cloudflare 統計 token，看不到額度用量（線上人數照常顯示）。設定方式：在 .env 加 CF_ANALYTICS_TOKEN，執行 bash scripts/usage-token.sh。
        </p>
      )}

      {report && report.metrics.length > 0 && (
        <ul className="space-y-2">
          {report.metrics.map((m) => (
            <MetricRow key={m.id} metric={m} />
          ))}
        </ul>
      )}
      {report?.errors.map((e) => (
        <p key={e} className="text-xs text-rose-700" data-testid="usage-error">
          讀不到 {e}
        </p>
      ))}

      <p className="text-xs text-slate-500">
        已升級 Workers Paid：額度是整個 Cloudflare 帳號一起算（包含其他網站），全部都是每月額度，每月 1 日早上 8 點（台灣時間）歸零；小長條是每天的量。統計大約晚 1～5 分鐘，每 5 分鐘更新一次。
      </p>
    </section>
  );
}
