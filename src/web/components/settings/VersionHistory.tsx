// 版本紀錄：每次存檔，雲端都會保留一份完整資料；管理者可以下載或還原到任何一個版本
// 命名版本：重要的里程碑（例如「11/20 賽程定稿」）可以取名，有名字的永久保留、不會被自動清掉
import { BookmarkPlus, Download, Pencil, RotateCcw, X } from 'lucide-react';
import { useState } from 'react';
import { ApiError, fetchSnapshot, fetchSnapshots, markRestore, nameSnapshot, type SnapshotMeta } from '../../services/api';
import { projectSnapshot, useProject } from '../../stores/project';
import { useSession } from '../../stores/session';
import { Button } from '../../ui/Button';
import { cn } from '../../ui/cn';
import { confirmDialog } from '../../ui/ConfirmDialog';
import { TextField } from '../../ui/Field';
import { toast } from '../../ui/Toast';
import { downloadText } from '../../features/download';
import { summarize, toBackupJson } from '../../features/exportData';
import { REASON_LABEL, fillOmittedAttachments } from '../../features/versionHistory';
import { formatVersion } from '../common/labels';

/** 一次最多顯示幾筆（其餘按「顯示更多」） */
const PAGE = 20;
const MAX_NAME = 60;

const errorText = (err: unknown) => (err instanceof ApiError ? err.message : '讀取失敗，請稍後再試');

/** 預設的版本名稱：「11/20 版本」 */
const defaultName = () => {
  const d = new Date();
  return `${d.getMonth() + 1}/${d.getDate()} 版本`;
};

/** 取名／改名的輸入框 */
function NameEditor({ initial, onSave, onCancel, busy }: { initial: string; onSave: (name: string) => void; onCancel: () => void; busy: boolean }) {
  const [value, setValue] = useState(initial);
  const submit = () => {
    const name = value.trim();
    if (!name) return toast('請輸入版本名稱', 'error');
    onSave(name);
  };
  return (
    <div className="flex w-full flex-wrap items-end gap-2" data-testid="version-name-editor">
      <TextField
        className="min-w-0 flex-1"
        label="版本名稱"
        value={value}
        maxLength={MAX_NAME}
        placeholder="例如：11/20 賽程定稿"
        autoFocus
        onChange={(e) => setValue(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === 'Enter') submit();
          if (e.key === 'Escape') onCancel();
        }}
      />
      <Button variant="primary" onClick={submit} disabled={busy}>
        儲存名稱
      </Button>
      <Button variant="ghost" onClick={onCancel} disabled={busy}>
        取消
      </Button>
    </div>
  );
}

/** 等正在上傳的修改存好，最多等幾秒 */
async function waitForUpload(seconds: number) {
  for (let i = 0; i < seconds * 4 && useSession.getState().sync.pending; i++) await new Promise((r) => setTimeout(r, 250));
}

export function VersionHistory() {
  const projectId = useSession((s) => s.projectId);
  const token = useSession((s) => s.adminToken);
  const currentVersion = useSession((s) => s.sync.updatedAt);
  const [items, setItems] = useState<SnapshotMeta[] | null>(null);
  const [loading, setLoading] = useState(false);
  const [busyId, setBusyId] = useState<number | null>(null);
  const [shown, setShown] = useState(PAGE);
  /** 正在取名的版本（'current' = 上方的「存成正式版本」） */
  const [naming, setNaming] = useState<number | 'current' | null>(null);

  const load = async () => {
    setLoading(true);
    try {
      // 剛改完、還在上傳：等一下再讀，不然清單會少掉最新那一版（離線時最多等 5 秒，照樣讀）
      await waitForUpload(5);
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
      const label = meta.name ? `_${meta.name.replace(/[\\/:*?"<>|\s]+/g, '_')}` : '';
      downloadText(`運動會排程版本_${stamp}${label}.json`, toBackupJson(snap.data), 'application/json');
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
        title: meta.name ? `還原到「${meta.name}」？` : '還原到這個版本？',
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
      // 異動紀錄：下一次存檔記成「還原到版本〔名稱或時間〕」
      markRestore(meta.name ?? formatVersion(meta.createdAt));
      // 舊版本沒有 settings 時保留目前的聯絡窗口等設定
      useProject.getState().replaceAll({ ...data, settings: data.settings ?? current.settings }, 'local');
      const session = useSession.getState();
      session.selectEvent(null);
      session.clearFilter();
      toast(`已還原到 ${meta.name ? `「${meta.name}」` : `${formatVersion(meta.createdAt)} 的版本`}`, 'success');
    } catch (err) {
      toast(errorText(err), 'error');
    } finally {
      setBusyId(null);
    }
  };

  /** 替版本取名（name = null 取消命名），完成後重新讀取清單 */
  const saveName = async (meta: SnapshotMeta, name: string | null) => {
    setBusyId(meta.id);
    try {
      await nameSnapshot(projectId, meta.id, name, token);
      toast(name ? `已命名為「${name}」，這個版本會永久保留` : '已取消命名', 'success');
      setNaming(null);
      setItems(await fetchSnapshots(projectId, token));
    } catch (err) {
      toast(errorText(err), 'error');
    } finally {
      setBusyId(null);
    }
  };

  /** 「存成正式版本」：替目前的雲端版本取名 */
  const nameCurrent = async (name: string) => {
    setBusyId(-1);
    // 還有修改正在上傳：等上傳完（最多 20 秒），命名的才是包含這些修改的版本
    await waitForUpload(20);
    if (useSession.getState().sync.pending) {
      setBusyId(null);
      return toast('還有修改沒有上傳到雲端（可能沒有網路），等畫面上方顯示已同步再存', 'error');
    }
    let list: SnapshotMeta[];
    try {
      list = await fetchSnapshots(projectId, token);
      setItems(list);
    } catch (err) {
      return toast(errorText(err), 'error');
    } finally {
      setBusyId(null);
    }
    const version = useSession.getState().sync.updatedAt;
    const current = list.find((m) => m.reason === 'write' && m.createdAt === version);
    if (!current) return toast('找不到目前版本的紀錄（可能還沒存過檔，或資料太大沒有保存）。請改一個地方存檔後再試', 'error');
    await saveName(current, name);
  };

  const currentBox = (
    <div className="space-y-2 rounded-xl border border-emerald-200 bg-emerald-50 p-3">
      <p className="text-sm text-emerald-900">
        覺得現在的賽程是對的（例如「定稿」「送印前」），就存成正式版本並取名。有名字的版本會<b>永久保留</b>，之後一眼就找得到。
      </p>
      {naming === 'current' ? (
        <NameEditor initial={defaultName()} busy={busyId !== null} onCancel={() => setNaming(null)} onSave={(n) => void nameCurrent(n)} />
      ) : (
        <Button variant="primary" icon={<BookmarkPlus className="size-4" />} onClick={() => setNaming('current')} data-testid="version-name-current">
          存成正式版本
        </Button>
      )}
    </div>
  );

  if (items === null) {
    return (
      <div className="space-y-2">
        <p className="text-sm text-slate-600">每次存檔，雲端都會自動保留一份完整的賽程。改錯或資料被蓋掉時，可以從這裡找回來。</p>
        {currentBox}
        <Button onClick={() => void load()} disabled={loading}>
          {loading ? '讀取中…' : '查看版本紀錄'}
        </Button>
      </div>
    );
  }

  const named = items.filter((m) => m.name);
  const auto = items.filter((m) => !m.name);

  const row = (meta: SnapshotMeta) => {
    const isCurrent = meta.reason === 'write' && meta.createdAt === currentVersion;
    if (naming === meta.id) {
      return (
        <li key={meta.id} className="py-2">
          <NameEditor
            initial={meta.name ?? defaultName()}
            busy={busyId !== null}
            onCancel={() => setNaming(null)}
            onSave={(n) => void saveName(meta, n)}
          />
        </li>
      );
    }
    return (
      <li key={meta.id} className="flex flex-wrap items-center gap-2 py-2" data-testid={meta.name ? 'version-named-item' : undefined}>
        <div className="min-w-0 basis-full sm:basis-0 sm:flex-1">
          {meta.name && <p className="font-bold break-words text-emerald-900">{meta.name}</p>}
          <p className={cn('text-sm tabular-nums', meta.name ? 'text-slate-600' : 'font-semibold text-slate-800')}>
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
          <p className="text-xs text-slate-500">{`${meta.venues} 個場地、${meta.dates} 個比賽日、${meta.events} 筆賽程`}</p>
        </div>
        <Button
          size="sm"
          variant="ghost"
          icon={<Pencil className="size-4" />}
          aria-label={meta.name ? `替「${meta.name}」改名` : '替這個版本取名'}
          disabled={busyId !== null}
          onClick={() => setNaming(meta.id)}
        >
          {meta.name ? '改名' : '命名'}
        </Button>
        {meta.name && (
          <Button
            size="sm"
            variant="ghost"
            icon={<X className="size-4" />}
            aria-label={`取消命名「${meta.name}」`}
            disabled={busyId !== null}
            onClick={() => void saveName(meta, null)}
          >
            取消命名
          </Button>
        )}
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
  };

  return (
    <div className="space-y-3">
      {currentBox}

      <section className="space-y-1" data-testid="version-named">
        <h4 className="text-sm font-bold text-slate-700">命名版本（{named.length}）</h4>
        {named.length === 0 ? (
          <p className="text-sm text-slate-500">還沒有命名的版本。按上面的「存成正式版本」，或在下面的自動存檔按「命名」。</p>
        ) : (
          <ul className="divide-y divide-slate-100">{named.map(row)}</ul>
        )}
      </section>

      <section className="space-y-1">
        <div className="flex items-center justify-between gap-2">
          <h4 className="text-sm font-bold text-slate-700">自動存檔（{auto.length}，新的在上面）</h4>
          <Button size="sm" variant="ghost" onClick={() => void load()} disabled={loading}>
            重新整理
          </Button>
        </div>
        <p className="text-xs text-slate-500">每次存檔自動保留一份；比較舊的會慢慢只留每小時、每天最後一份。</p>
        {auto.length === 0 && <p className="text-sm text-slate-500">還沒有版本紀錄，下次存檔後就會出現。</p>}
        <ul className="divide-y divide-slate-100" data-testid="version-list">
          {auto.slice(0, shown).map(row)}
        </ul>
        {auto.length > shown && (
          <Button size="sm" variant="ghost" onClick={() => setShown((n) => n + PAGE)}>
            顯示更多
          </Button>
        )}
      </section>
    </div>
  );
}
