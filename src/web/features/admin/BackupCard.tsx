// 一鍵備份（使用者 11/29：備份要在系統裡按一下就好，不用回來找 Claude）。只有管理者看得到。
// 按一下：雲端存一份（R2，最多留 60 份）＋下載到這台裝置。清空、重抽抽籤前也會自動備份（autoBackup）。
// 還原不做成按鈕（會整份取代，太容易誤按）：檔案格式見 src/worker/fullBackup.ts、docs/data-safety.md。
import { BACKUP_REASON_LABELS, type BackupMeta } from '@shared/fullBackup';
import { DatabaseBackup, Download } from 'lucide-react';
import { useEffect, useState } from 'react';
import { createBackup, fetchBackupText, listBackups } from '../../services/api';
import { useSession } from '../../stores/session';
import { Button } from '../../ui/Button';
import { toast } from '../../ui/Toast';
import { downloadText } from '../download';

const pad = (n: number) => String(n).padStart(2, '0');
const formatTime = (ms: number) => {
  const d = new Date(ms);
  return `${d.getMonth() + 1}/${d.getDate()} ${pad(d.getHours())}:${pad(d.getMinutes())}`;
};

const summaryText = (b: BackupMeta) =>
  b.summary ? `賽程 ${b.summary.events}・名單 ${b.summary.roster}・抽籤 ${b.summary.draws}・成績 ${b.summary.results}` : '';

async function download(projectId: string, token: string, name: string) {
  const text = await fetchBackupText(projectId, token, name);
  downloadText(`sport-day-${projectId}-${name}.json`, text, 'application/json');
}

export function BackupCard({ token }: { token: string }) {
  const projectId = useSession((s) => s.projectId);
  const [list, setList] = useState<BackupMeta[] | null>(null);
  const [busy, setBusy] = useState(false);
  const [version, setVersion] = useState(0);
  const reload = () => setVersion((v) => v + 1);
  useEffect(() => {
    let alive = true;
    listBackups(projectId, token)
      .then((l) => alive && setList(l))
      .catch(() => alive && setList([]));
    return () => {
      alive = false;
    };
  }, [projectId, token, version]);

  const backupNow = async () => {
    setBusy(true);
    try {
      const b = await createBackup(projectId, token, 'manual');
      await download(projectId, token, b.name);
      toast('已備份：雲端存了一份，也下載到這台裝置', 'success');
      reload();
    } catch (err) {
      toast(err instanceof Error ? err.message : '備份失敗', 'error');
    } finally {
      setBusy(false);
    }
  };

  const downloadOne = async (name: string) => {
    try {
      await download(projectId, token, name);
      toast('已下載備份檔', 'success');
    } catch (err) {
      toast(err instanceof Error ? err.message : '下載失敗', 'error');
    }
  };

  const latest = list?.[0];
  return (
    <section className="space-y-3 rounded-2xl border border-sky-200 bg-white p-4" aria-label="一鍵備份" data-testid="backup-card">
      <div className="flex flex-wrap items-center gap-2">
        <DatabaseBackup className="size-5 shrink-0 text-sky-600" aria-hidden />
        <h3 className="text-base font-bold text-slate-900">一鍵備份</h3>
        <span className="text-sm text-slate-500" data-testid="backup-latest">
          {list === null ? '讀取中…' : latest ? `上次備份：${formatTime(latest.createdAt)}` : '還沒有備份'}
        </span>
      </div>
      <p className="text-sm text-slate-600">
        按一下：雲端存一份，同時下載到這台裝置。包含賽程、設定、選手名單、抽籤結果、成績。清空或重抽抽籤之前，系統也會自動先備份。
      </p>
      <Button variant="primary" icon={<DatabaseBackup className="size-4" />} onClick={() => void backupNow()} disabled={busy} data-testid="backup-now">
        {busy ? '備份中…' : '立刻備份'}
      </Button>
      {list && list.length > 0 && (
        <details className="rounded-lg bg-slate-50 p-2.5" data-testid="backup-list">
          <summary className="cursor-pointer text-sm font-semibold text-slate-700">最近的備份（{list.length} 份）</summary>
          <ul className="mt-2 space-y-1.5">
            {list.slice(0, 20).map((b) => (
              <li key={b.name} className="flex flex-wrap items-center gap-x-2 gap-y-1 text-sm" data-testid="backup-item">
                <span className="font-semibold tabular-nums text-slate-800">{formatTime(b.createdAt)}</span>
                <span className="text-slate-600">{BACKUP_REASON_LABELS[b.reason]}</span>
                <span className="text-xs text-slate-500">{summaryText(b)}</span>
                <Button size="sm" icon={<Download className="size-3.5" />} onClick={() => void downloadOne(b.name)} className="ml-auto" data-testid="backup-download">
                  下載
                </Button>
              </li>
            ))}
          </ul>
          <p className="mt-2 text-xs text-slate-500">要從備份還原會整份取代目前的資料，所以不做成按鈕；需要時請找系統維護的人處理。</p>
        </details>
      )}
    </section>
  );
}
