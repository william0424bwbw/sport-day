// 「獎狀名單」連結的頁面（/award-list?project=…&t=…）：給印獎狀的老師，不用登入。
// 只顯示已公布決賽的頒獎名單（有全名），可以切換「獎狀核對」（每列有「印」「核」方框）和「一般」版本，
// 列印／另存 PDF、存成圖片。沒有其他頁面的連結、不載入賽程、不連線即時同步；
// 每分鐘（畫面在前景時）和切回這個分頁時重新讀取，成績一公布就會出現。
import { RefreshCw, ShieldAlert } from 'lucide-react';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { parseAwardListUrl, type AwardListData } from '@shared/awardList';
import { Segmented } from '../../components/settings/Segmented';
import { ApiError, fetchAwardList } from '../../services/api';
import { Button } from '../../ui/Button';
import { cn } from '../../ui/cn';
import { toast, ToastViewport } from '../../ui/Toast';
import { A4Preview } from '../A4Preview';
import { ExportOutput } from '../customExport/ExportOutput';
import { AwardSheets } from '../results/SheetViews';

/** 多久重新讀取一次（畫面在前景時） */
const AWARD_LIST_REFRESH_MS = 60_000;

type LoadState =
  | { kind: 'loading' }
  | { kind: 'ready'; data: AwardListData; at: number; error: string | null }
  /** 讀不到（網路等），可以再試 */
  | { kind: 'error'; message: string }
  /** 連結不能用了（停用、換新、網址不完整） */
  | { kind: 'gone'; message: string };

const pad = (n: number) => String(n).padStart(2, '0');
const clock = (ms: number) => {
  const d = new Date(ms);
  return `${pad(d.getHours())}:${pad(d.getMinutes())}`;
};

/** 這一頁不要被搜尋引擎收錄、點外部連結時不要帶出網址（網址裡有連結代碼） */
function usePrivatePageMeta(title: string) {
  useEffect(() => {
    document.title = title;
    const added: HTMLMetaElement[] = [];
    for (const [name, content] of [
      ['robots', 'noindex, nofollow'],
      ['referrer', 'no-referrer'],
    ]) {
      const meta = document.createElement('meta');
      meta.name = name;
      meta.content = content;
      document.head.appendChild(meta);
      added.push(meta);
    }
    return () => added.forEach((m) => m.remove());
  }, [title]);
}

export default function AwardListPage() {
  const link = useMemo(() => parseAwardListUrl(location.search), []);
  const [state, setState] = useState<LoadState>(link ? { kind: 'loading' } : { kind: 'gone', message: '連結不完整，請向管理者要新的連結。' });
  const [style, setStyle] = useState<'check' | 'plain'>('check');
  const [busy, setBusy] = useState(false);
  const lastPublished = useRef<number | null | undefined>(undefined);

  // 只在拿到回應後才改畫面（effect 裡呼叫也不會同步 setState）
  const load = useCallback(async () => {
    if (!link) return;
    try {
      const data = await fetchAwardList(link.projectId, link.token);
      // 讀過一次之後又有新公布的成績：提醒一下
      if (lastPublished.current !== undefined && (data.publishedAt ?? 0) > (lastPublished.current ?? 0)) {
        toast('有新公布的成績，名單已更新', 'success');
      }
      lastPublished.current = data.publishedAt;
      setState({ kind: 'ready', data, at: Date.now(), error: null });
    } catch (err) {
      const message = err instanceof Error ? err.message : '讀取失敗';
      if (err instanceof ApiError && err.status === 404) {
        setState({ kind: 'gone', message: '這個連結已經停用或換新了，請向管理者要新的連結。' });
      } else {
        // 網路斷線等：保留已經讀到的名單
        setState((s) => (s.kind === 'ready' ? { ...s, error: message } : { kind: 'error', message }));
      }
    }
  }, [link]);

  /** 按「重新整理」：轉圈圈直到讀完 */
  const refresh = async () => {
    setBusy(true);
    try {
      await load();
    } finally {
      setBusy(false);
    }
  };

  useEffect(() => {
    // 第一次讀取（load 只在拿到回應後才改畫面）
    void Promise.resolve().then(load);
    const timer = window.setInterval(() => {
      if (document.visibilityState === 'visible') void load();
    }, AWARD_LIST_REFRESH_MS);
    const onVisible = () => {
      if (document.visibilityState === 'visible') void load();
    };
    document.addEventListener('visibilitychange', onVisible);
    return () => {
      window.clearInterval(timer);
      document.removeEventListener('visibilitychange', onVisible);
    };
  }, [load]);

  const data = state.kind === 'ready' ? state.data : null;
  const title = `${data?.meetName ?? ''}獎狀名單`;
  usePrivatePageMeta(title);

  const units = data ? data.batches.flatMap((b) => b.units) : [];
  const published = units.filter((u) => u.published);
  const people = published.reduce((n, u) => n + u.rows.length, 0);
  const sheet = data ? <AwardSheets batches={data.batches} checkColumns={style === 'check'} meetName={data.meetName} /> : null;

  return (
    <div className="min-h-dvh bg-slate-50 px-4 py-4 text-slate-900 print:bg-white print:p-0" data-testid="award-list-page">
      <div className="mx-auto max-w-5xl space-y-3 print:hidden">
        <header className="flex flex-wrap items-center gap-2">
          <h1 className="flex-1 text-lg font-black">{title}</h1>
          {state.kind === 'ready' && (
            <span className="text-xs text-slate-500" data-testid="award-list-updated">
              {clock(state.at)} 更新
            </span>
          )}
          {link && state.kind !== 'gone' && (
            <Button size="sm" variant="ghost" icon={<RefreshCw className={cn('size-3.5', busy && 'animate-spin')} />} onClick={() => void refresh()} disabled={busy}>
              重新整理
            </Button>
          )}
        </header>
        <p className="flex items-start gap-2 rounded-xl border border-amber-300 bg-amber-50 px-3 py-2 text-sm font-semibold text-amber-900" data-testid="award-list-warning">
          <ShieldAlert className="mt-0.5 size-4 shrink-0" aria-hidden />
          這份名單有學生全名，只給印獎狀用，請不要轉傳。
        </p>

        {state.kind === 'loading' && <p className="rounded-2xl border border-dashed border-slate-300 p-6 text-center text-sm text-slate-500">讀取中…</p>}
        {state.kind === 'gone' && (
          <p className="rounded-2xl border border-rose-200 bg-rose-50 p-6 text-center text-sm font-semibold text-rose-800" role="alert" data-testid="award-list-gone">
            {state.message}
          </p>
        )}
        {state.kind === 'error' && (
          <p className="rounded-2xl border border-rose-200 bg-rose-50 p-6 text-center text-sm font-semibold text-rose-800" role="alert">
            {state.message}（請按「重新整理」再試一次）
          </p>
        )}
        {state.kind === 'ready' && state.error && (
          <p className="rounded-lg bg-rose-50 px-3 py-2 text-sm text-rose-800" role="alert">
            {state.error}（先顯示上次讀到的名單）
          </p>
        )}

        {data && (
          <>
            <div className="max-w-xl" data-testid="award-style">
              <Segmented
                label="版本"
                value={style}
                options={[
                  { id: 'check', label: '獎狀核對（每列可打勾）' },
                  { id: 'plain', label: '一般' },
                ]}
                onChange={setStyle}
              />
            </div>
            <p className="text-xs text-slate-500">成績公布後，這一頁會自動更新（大約每分鐘一次）。還沒公布的項目會標「成績還沒公布」。</p>
            <ExportOutput
              countText={`${units.length} 個決賽項目，已公布 ${published.length} 個，共 ${people} 列`}
              table={null}
              fileBase={style === 'check' ? '獎狀名單_核對' : '獎狀名單'}
              emptyText={units.length ? null : '還沒有決賽項目。'}
              preview={<A4Preview testId="export-preview">{sheet}</A4Preview>}
              sheet={sheet}
            />
          </>
        )}
      </div>
      <ToastViewport />
    </div>
  );
}
