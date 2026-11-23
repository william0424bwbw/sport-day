// 後台「設定」→ 紀錄組密碼：管理者設定／更換／停用，並把成績登錄的網址給紀錄組老師。
import { ArrowRight, Copy, KeyRound } from 'lucide-react';
import { useEffect, useState } from 'react';
import { Link } from 'react-router';
import { getRecordPasswordMeta, setRecordPassword } from '../../services/api';
import { useSession } from '../../stores/session';
import { Button } from '../../ui/Button';
import { cn } from '../../ui/cn';
import { confirmDialog } from '../../ui/ConfirmDialog';
import { toast } from '../../ui/Toast';
import { adminPath } from '../admin/sections';

const pad = (n: number) => String(n).padStart(2, '0');
const formatTime = (ms: number) => {
  const d = new Date(ms);
  return `${d.getMonth() + 1}/${d.getDate()} ${pad(d.getHours())}:${pad(d.getMinutes())}`;
};

export function RecordPasswordCard({ token }: { token: string }) {
  const projectId = useSession((s) => s.projectId);
  const [meta, setMeta] = useState<{ set: boolean; updatedAt: number | null } | null>(null);
  const [password, setPassword] = useState('');
  const [busy, setBusy] = useState(false);
  const url = `${location.origin}${adminPath('record', { project: projectId })}`;

  useEffect(() => {
    let alive = true;
    getRecordPasswordMeta(projectId, token)
      .then((m) => alive && setMeta(m))
      .catch(() => alive && setMeta(null));
    return () => {
      alive = false;
    };
  }, [projectId, token]);

  const save = async (value: string | null) => {
    setBusy(true);
    try {
      const m = await setRecordPassword(projectId, value, token);
      setMeta(m);
      setPassword('');
      toast(value === null ? '已停用紀錄組密碼' : '已儲存紀錄組密碼', 'success');
    } catch (err) {
      toast(err instanceof Error ? err.message : '儲存失敗', 'error');
    } finally {
      setBusy(false);
    }
  };

  const disable = async () => {
    const ok = await confirmDialog({
      title: '停用紀錄組密碼',
      message: '停用後，紀錄組就不能再登錄成績（已登錄的成績不會不見）。之後可以再設定新密碼。',
      confirmText: '停用',
      danger: true,
    });
    if (ok) await save(null);
  };

  const copy = async () => {
    try {
      await navigator.clipboard.writeText(url);
      toast('已複製網址', 'success');
    } catch {
      toast('無法複製，請手動選取網址', 'error');
    }
  };

  const valid = password.trim().length >= 6 && password.trim().length <= 64;

  return (
    <section className="space-y-3 rounded-xl border border-slate-200 bg-white p-3" data-testid="record-password-card" aria-label="紀錄組密碼設定">
      <div className="flex flex-wrap items-center gap-2">
        <KeyRound className="size-4 text-slate-500" aria-hidden />
        <h3 className="text-sm font-bold text-slate-800">紀錄組密碼</h3>
        <span
          data-testid="record-password-status"
          className={cn('rounded-full px-2 py-0.5 text-xs font-bold', meta?.set ? 'bg-emerald-100 text-emerald-800' : 'bg-slate-100 text-slate-500')}
        >
          {meta === null ? '讀取中…' : meta.set ? `已設定${meta.updatedAt ? `（${formatTime(meta.updatedAt)}）` : ''}` : '未設定'}
        </span>
      </div>
      <form
        className="flex flex-wrap items-center gap-2"
        onSubmit={(e) => {
          e.preventDefault();
          if (valid) void save(password.trim());
        }}
      >
        <input
          value={password}
          onChange={(e) => setPassword(e.target.value)}
          placeholder={meta?.set ? '輸入新密碼（6 個字以上）' : '設定密碼（6 個字以上）'}
          aria-label="紀錄組密碼"
          autoComplete="off"
          maxLength={64}
          className="min-h-11 min-w-0 flex-1 basis-full rounded-xl sm:basis-48 border border-slate-300 bg-white px-3 text-base"
        />
        <Button type="submit" variant="primary" disabled={busy || !valid}>
          {meta?.set ? '更換密碼' : '儲存'}
        </Button>
        {meta?.set && (
          <Button variant="ghost" onClick={disable} disabled={busy} className="text-rose-700">
            停用
          </Button>
        )}
      </form>
      <div className="space-y-2 rounded-lg bg-slate-50 p-2.5 text-sm text-slate-600">
        <p>把「紀錄組密碼」和下面的網址給紀錄組老師，用手機或電腦打開就能登錄成績、拍照上傳蓋章成績單。這個密碼也就是「賽前準備 → 管理組別」裡紀錄組的密碼，改哪一邊都一樣；紀錄組登入後台時，看得到「分工」分給紀錄組的頁面（預設是「成績登錄」）。成績要按「公布」後大家才看得到。密碼至少 6 個字；同一個網路 10 分鐘內輸錯 20 次，會暫停 10 分鐘不能登入。</p>
        <div className="flex flex-wrap items-center gap-2">
          <code className="min-w-0 flex-1 basis-56 truncate rounded-lg border border-slate-200 bg-white px-2 py-1.5 text-xs text-slate-700" data-testid="record-url">
            {url}
          </code>
          <Button size="sm" icon={<Copy className="size-3.5" />} onClick={copy}>
            複製
          </Button>
          <Link
            to={adminPath('record')}
            className="inline-flex min-h-8 items-center gap-1 rounded-xl bg-blue-600 px-2.5 text-xs font-semibold text-white hover:bg-blue-700"
          >
            <ArrowRight className="size-3.5" aria-hidden />
            到成績登錄
          </Link>
        </div>
      </div>
    </section>
  );
}
