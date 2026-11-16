// 版本紀錄：每次存檔，雲端都會保留一份完整資料；管理者可以下載或還原到任何一個版本
import { Download, RotateCcw } from 'lucide-react';
import { useState } from 'react';
import { ApiError, fetchSnapshot, fetchSnapshots, type SnapshotMeta } from '../../services/api';
import { projectSnapshot, useProject } from '../../stores/project';
import { useSession } from '../../stores/session';
import { Button } from '../../ui/Button';
import { cn } from '../../ui/cn';
import { confirmDialog } from '../../ui/ConfirmDialog';
import { toast } from '../../ui/Toast';
import { downloadText } from '../../features/download';
import { summarize, toBackupJson } from '../../features/exportData';
import { REASON_LABEL, fillOmittedAttachments } from '../../features/versionHistory';
import { formatVersion } from '../common/labels';

/** 一次最多顯示幾筆（其餘按「顯示更多」） */
const PAGE = 20;

const errorText = (err: unknown) => (err instanceof ApiError ? err.message : '讀取失敗，請稍後再試');

export function VersionHistory() {
  const projectId = useSession((s) => s.projectId);
  const token = useSession((s) => s.adminToken);
  const currentVersion = useSession((s) => s.sync.updatedAt);
  const [items, setItems] = useState<SnapshotMeta[] | null>(null);
  const [loading, setLoading] = useState(false);
  const [busyId, setBusyId] = useState<number | null>(null);
  const [shown, setShown] = useState(PAGE);

  const load = async () => {
    setLoading(true);
    try {
      setItems(await fetchSnapshots(projectId, token));
      setShown(PAGE);
    } catch (err) {
      toast(errorText(err), 'error');
    } finally {
      setLoading(false);
    }
  };

  const download = async (meta: SnapshotMeta) => {
    setBusyId(meta.id);
    try {
      const snap = await fetchSnapshot(projectId, meta.id, token);
      const d = new Date(meta.createdAt);
      const pad = (n: number) => String(n).padStart(2, '0');
      const stamp = `${d.getFullYear()}${pad(d.getMonth() + 1)}${pad(d.getDate())}-${pad(d.getHours())}${pad(d.getMinutes())}${pad(d.getSeconds())}`;
      downloadText(`運動會排程版本_${stamp}.json`, toBackupJson(snap.data), 'application/json');
    } catch (err) {
      toast(errorText(err), 'error');
    } finally {
      setBusyId(null);
    }
  };

  const restore = async (meta: SnapshotMeta) => {
    setBusyId(meta.id);
    try {
      const snap = await fetchSnapshot(projectId, meta.id, token);
      const current = projectSnapshot();
      // 正常情況附件都會從雲端補回；萬一缺少，用目前資料裡同檔名的附件補
      const { data, missing } = fillOmittedAttachments(snap.data, current);
      const ok = await confirmDialog({
        title: '還原到這個版本？',
        message: (
          <div className="space-y-2" data-testid="restore-summary">
            <dl className="grid grid-cols-[auto_1fr] gap-x-3 gap-y-1">
              <dt className="font-bold text-slate-500">目前</dt>
              <dd>{summarize(current)}</dd>
              <dt className="font-bold text-slate-500">{formatVersion(meta.createdAt)}</dt>
              <dd>{summarize(data)}</dd>
            </dl>
            <p>還原後所有裝置都會更新。目前的資料不會消失，會留在版本紀錄裡，之後可以再還原回來。</p>
            {missing > 0 && <p className="text-amber-700">這個版本有 {missing} 個附件只保存了檔名，還原後不會有這些附件。</p>}
          </div>
        ),
        confirmText: '還原',
        danger: true,
      });
      if (!ok) return;
      // 舊版本沒有 settings 時保留目前的聯絡窗口等設定
      useProject.getState().replaceAll({ ...data, settings: data.settings ?? current.settings }, 'local');
      const session = useSession.getState();
      session.selectEvent(null);
      session.clearFilter();
      toast(`已還原到 ${formatVersion(meta.createdAt)} 的版本`, 'success');
    } catch (err) {
      toast(errorText(err), 'error');
    } finally {
      setBusyId(null);
    }
  };

  if (items === null) {
    return (
      <div className="space-y-2">
        <p className="text-sm text-slate-600">每次存檔，雲端都會自動保留一份完整的賽程。改錯或資料被蓋掉時，可以從這裡找回來。</p>
        <Button onClick={() => void load()} disabled={loading}>
          {loading ? '讀取中…' : '查看版本紀錄'}
        </Button>
      </div>
    );
  }

  return (
    <div className="space-y-2">
      <div className="flex items-center justify-between gap-2">
        <p className="text-sm text-slate-600">共 {items.length} 筆，新的在上面</p>
        <Button size="sm" variant="ghost" onClick={() => void load()} disabled={loading}>
          重新整理
        </Button>
      </div>
      {items.length === 0 && <p className="text-sm text-slate-500">還沒有版本紀錄，下次存檔後就會出現。</p>}
      <ul className="divide-y divide-slate-100" data-testid="version-list">
        {items.slice(0, shown).map((meta) => {
          const isCurrent = meta.reason === 'write' && meta.createdAt === currentVersion;
          return (
            <li key={meta.id} className="flex flex-wrap items-center gap-2 py-2">
              <div className="min-w-0 flex-1">
                <p className="text-sm font-semibold text-slate-800 tabular-nums">
                  {formatVersion(meta.createdAt)}
                  <span
                    className={cn(
                      'ml-2 rounded-full px-2 py-0.5 text-xs font-medium',
                      meta.reason === 'conflict' ? 'bg-amber-100 text-amber-800' : 'bg-slate-100 text-slate-600',
                    )}
                  >
                    {isCurrent ? '目前版本' : REASON_LABEL[meta.reason]}
                  </span>
                </p>
                <p className="text-xs text-slate-500">
                  {`${meta.venues} 個場地、${meta.dates} 個比賽日、${meta.events} 筆賽程`}
                </p>
              </div>
              <Button size="sm" variant="ghost" icon={<Download className="size-4" />} aria-label="下載這個版本"
                disabled={busyId !== null} onClick={() => void download(meta)}>
                下載
              </Button>
              {!isCurrent && (
                <Button size="sm" icon={<RotateCcw className="size-4" />} disabled={busyId !== null}
                  onClick={() => void restore(meta)}>
                  還原
                </Button>
              )}
            </li>
          );
        })}
      </ul>
      {items.length > shown && (
        <Button size="sm" variant="ghost" onClick={() => setShown((n) => n + PAGE)}>
          顯示更多
        </Button>
      )}
    </div>
  );
}
