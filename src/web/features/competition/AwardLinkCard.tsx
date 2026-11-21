// 後台「成績公布・頒獎」→ 獎狀名單連結：管理者產生一個連結給印獎狀的老師（不用登入，只看得到頒獎名單）。
// 連結代碼只在產生時看得到（伺服器只存雜湊）；忘了網址就「換一個連結」，舊連結馬上失效。
import { Copy, ExternalLink, Link2 } from 'lucide-react';
import { useEffect, useState } from 'react';
import { awardListUrl } from '@shared/awardList';
import { createAwardLink, disableAwardLink, getAwardLinkMeta, type AwardLinkMeta } from '../../services/api';
import { useSession } from '../../stores/session';
import { Button } from '../../ui/Button';
import { cn } from '../../ui/cn';
import { confirmDialog } from '../../ui/ConfirmDialog';
import { toast } from '../../ui/Toast';

const pad = (n: number) => String(n).padStart(2, '0');
const formatTime = (ms: number) => {
  const d = new Date(ms);
  return `${d.getMonth() + 1}/${d.getDate()} ${pad(d.getHours())}:${pad(d.getMinutes())}`;
};

export function AwardLinkCard({ token }: { token: string }) {
  const projectId = useSession((s) => s.projectId);
  const [meta, setMeta] = useState<AwardLinkMeta | null>(null);
  /** 這次產生的網址（重新整理頁面後就看不到了） */
  const [url, setUrl] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    let alive = true;
    getAwardLinkMeta(projectId, token)
      .then((m) => alive && setMeta(m))
      .catch(() => alive && setMeta(null));
    return () => {
      alive = false;
    };
  }, [projectId, token]);

  const create = async () => {
    if (meta?.enabled) {
      const ok = await confirmDialog({
        title: '換一個連結',
        message: '換了之後，舊的連結馬上不能用，要把新的網址再給印獎狀的老師一次。',
        confirmText: '換一個連結',
      });
      if (!ok) return;
    }
    setBusy(true);
    try {
      const res = await createAwardLink(projectId, token);
      setMeta({ enabled: res.enabled, updatedAt: res.updatedAt });
      setUrl(awardListUrl(location.origin, projectId, res.token));
      toast(meta?.enabled ? '已換新連結，舊的連結不能用了' : '已產生獎狀名單連結', 'success');
    } catch (err) {
      toast(err instanceof Error ? err.message : '產生連結失敗', 'error');
    } finally {
      setBusy(false);
    }
  };

  const disable = async () => {
    const ok = await confirmDialog({
      title: '停用獎狀名單連結',
      message: '停用後，拿到連結的人就看不到名單了。之後可以再產生新的連結。',
      confirmText: '停用',
      danger: true,
    });
    if (!ok) return;
    setBusy(true);
    try {
      setMeta(await disableAwardLink(projectId, token));
      setUrl(null);
      toast('已停用獎狀名單連結', 'success');
    } catch (err) {
      toast(err instanceof Error ? err.message : '停用失敗', 'error');
    } finally {
      setBusy(false);
    }
  };

  const copy = async () => {
    if (!url) return;
    try {
      await navigator.clipboard.writeText(url);
      toast('已複製網址', 'success');
    } catch {
      toast('無法複製，請手動選取網址', 'error');
    }
  };

  return (
    <section className="space-y-3 rounded-xl border border-blue-200 bg-blue-50/40 p-3" data-testid="award-link-card" aria-label="獎狀名單連結">
      <div className="flex flex-wrap items-center gap-2">
        <Link2 className="size-4 text-blue-700" aria-hidden />
        <h3 className="text-sm font-bold text-slate-800">獎狀名單連結（給印獎狀的老師）</h3>
        <span
          data-testid="award-link-status"
          className={cn('rounded-full px-2 py-0.5 text-xs font-bold', meta?.enabled ? 'bg-emerald-100 text-emerald-800' : 'bg-slate-100 text-slate-500')}
        >
          {meta === null ? '讀取中…' : meta.enabled ? `使用中${meta.updatedAt ? `（${formatTime(meta.updatedAt)} 產生）` : ''}` : '未產生'}
        </span>
      </div>
      <p className="text-sm text-slate-600">
        印獎狀的老師打開這個連結，不用登入，只看得到已公布決賽的頒獎名單（有全名、「印」「核」打勾欄），可以列印或存成圖片；看不到其他資料。成績公布後名單會自動更新。
      </p>
      <div className="flex flex-wrap gap-2">
        <Button variant="primary" size="sm" icon={<Link2 className="size-3.5" />} onClick={create} disabled={busy || meta === null}>
          {meta?.enabled ? '換一個連結' : '產生獎狀名單連結'}
        </Button>
        {meta?.enabled && (
          <Button variant="ghost" size="sm" onClick={disable} disabled={busy} className="text-rose-700">
            停用
          </Button>
        )}
      </div>
      {url ? (
        <div className="space-y-2 rounded-lg bg-white p-2.5">
          <div className="flex flex-wrap items-center gap-2">
            <code className="min-w-0 flex-1 basis-56 truncate rounded-lg border border-slate-200 bg-slate-50 px-2 py-1.5 text-xs text-slate-700" data-testid="award-link-url">
              {url}
            </code>
            <Button size="sm" icon={<Copy className="size-3.5" />} onClick={copy}>
              複製
            </Button>
            <a
              href={url}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex min-h-8 items-center gap-1 rounded-xl border border-slate-300 bg-white px-2.5 text-xs font-semibold text-slate-700 hover:bg-slate-50"
            >
              <ExternalLink className="size-3.5" aria-hidden />
              打開看看
            </a>
          </div>
          <p className="text-xs font-semibold text-amber-800">網址只會顯示這一次，請現在複製給印獎狀的老師。名單有學生全名，請只給需要的人。</p>
        </div>
      ) : (
        meta?.enabled && <p className="text-xs text-slate-500">網址只在產生時顯示。忘了網址的話，按「換一個連結」再給一次（舊的連結會失效）。</p>
      )}
    </section>
  );
}
