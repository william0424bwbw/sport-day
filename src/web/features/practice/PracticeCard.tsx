// 後台「設定」→ 練習場：建立／重設練習場、進入或離開練習場、給紀錄組的練習網址。
// 練習場 = 正式專案的副本（<正式代碼>-practice）；只會從正式版複製到練習場，不會反過來。
import { isPracticeId, officialIdOf, practiceIdOf } from '@shared/practice';
import { Copy, FlaskConical, LogIn, RotateCcw, Undo2 } from 'lucide-react';
import { useEffect, useState } from 'react';
import { Link } from 'react-router';
import { fetchPracticeInfo, resetPractice, type PracticeInfo } from '../../services/api';
import { useSession } from '../../stores/session';
import { Button } from '../../ui/Button';
import { confirmDialog } from '../../ui/ConfirmDialog';
import { toast } from '../../ui/Toast';
import { enterPractice, leavePractice, practiceUrl } from './practiceNav';
import { PracticeGuideButton } from './PracticeGuide';

const pad = (n: number) => String(n).padStart(2, '0');
const formatTime = (ms: number) => {
  const d = new Date(ms);
  return `${d.getMonth() + 1}/${d.getDate()} ${pad(d.getHours())}:${pad(d.getMinutes())}`;
};

async function copyText(text: string) {
  try {
    await navigator.clipboard.writeText(text);
    toast('已複製網址', 'success');
  } catch {
    toast('無法複製，請手動選取網址', 'error');
  }
}

function UrlRow({ label, url, testId }: { label: string; url: string; testId: string }) {
  return (
    <div className="space-y-1">
      <p className="text-xs font-semibold text-slate-500">{label}</p>
      <div className="flex items-center gap-2">
        <code className="min-w-0 flex-1 truncate rounded-lg border border-slate-200 bg-white px-2 py-1.5 text-xs text-slate-700" data-testid={testId}>
          {url}
        </code>
        <Button size="sm" icon={<Copy className="size-3.5" />} onClick={() => void copyText(url)} aria-label={`複製${label}`}>
          複製
        </Button>
      </div>
    </div>
  );
}

export function PracticeCard({ token }: { token: string }) {
  const projectId = useSession((s) => s.projectId);
  const inPractice = isPracticeId(projectId);
  const officialId = officialIdOf(projectId);
  const practiceId = practiceIdOf(officialId);
  const [info, setInfo] = useState<PracticeInfo | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (!practiceId) return;
    let alive = true;
    fetchPracticeInfo(officialId, token)
      .then((i) => alive && setInfo(i))
      .catch(() => alive && setInfo(null));
    return () => {
      alive = false;
    };
  }, [officialId, practiceId, token]);

  if (!practiceId) return null;
  const exists = inPractice || Boolean(info?.exists);

  const reset = async () => {
    const ok = await confirmDialog({
      title: exists ? '重設練習場？' : '建立練習場？',
      message: exists
        ? '會用正式版目前的資料取代練習場的所有內容。練習場裡登錄的成績、做過的修改都會清掉。正式版的資料不會改變。'
        : '會把正式版目前的資料（成績除外）複製一份到練習場。正式版的資料不會改變。',
      confirmText: exists ? '重設' : '建立',
      danger: exists,
    });
    if (!ok) return;
    setBusy(true);
    try {
      const res = await resetPractice(officialId, token);
      setInfo({ practiceId: res.practiceId, exists: true, copiedAt: res.copiedAt });
      toast(exists ? '已重設練習場' : '已建立練習場', 'success');
      // 在練習場裡重設：重新載入，畫面上的成績、名單都換成新的
      if (inPractice) location.reload();
    } catch (err) {
      toast(err instanceof Error ? err.message : '建立失敗', 'error');
    } finally {
      setBusy(false);
    }
  };

  return (
    <section className="space-y-3 rounded-2xl border border-teal-200 bg-white p-4" data-testid="practice-card" aria-label="練習場">
      <div className="flex flex-wrap items-center gap-2">
        <FlaskConical className="size-5 text-teal-600" aria-hidden />
        <h3 className="text-base font-bold text-slate-900">練習場</h3>
        <span
          className={exists ? 'rounded-full bg-teal-100 px-2 py-0.5 text-xs font-bold text-teal-800' : 'rounded-full bg-slate-100 px-2 py-0.5 text-xs font-bold text-slate-500'}
          data-testid="practice-status"
        >
          {inPractice ? '你現在在練習場' : info === null ? '讀取中…' : exists ? '已建立' : '還沒建立'}
        </span>
      </div>
      <div className="space-y-1 text-sm text-slate-600">
        <p>
          練習場是正式資料的副本，給各組先演練：抽籤、列印、登錄成績、公布、頒獎點名都能試。{' '}
          <PracticeGuideButton className="font-bold text-teal-700 underline" label="看演練指引（各組步驟）" />
        </p>
        <ul className="list-disc space-y-0.5 pl-5">
          <li>會複製：賽程、場地、班級、選手名單、抽籤結果、地圖、設定、紀錄組密碼。</li>
          <li>不會複製：成績和成績照片。</li>
          <li>在練習場做的任何修改都不會影響正式版。隨時可以重設成正式版目前的樣子。</li>
        </ul>
        {info?.copiedAt && (
          <p className="text-xs text-slate-500" data-testid="practice-copied-at">
            上次建立／重設：{formatTime(info.copiedAt)}
          </p>
        )}
      </div>
      <div className="flex flex-wrap gap-2">
        <Button icon={<RotateCcw className="size-4" />} onClick={() => void reset()} disabled={busy} data-testid="practice-reset">
          {exists ? '重設練習場' : '建立練習場'}
        </Button>
        {inPractice ? (
          <Button variant="primary" icon={<Undo2 className="size-4" />} onClick={() => leavePractice(projectId)}>
            回到正式版
          </Button>
        ) : (
          <Button variant="primary" icon={<LogIn className="size-4" />} onClick={() => enterPractice(officialId)} disabled={!exists} data-testid="enter-practice">
            進入練習場
          </Button>
        )}
      </div>
      {exists && (
        <div className="space-y-2 rounded-lg bg-slate-50 p-2.5">
          <p className="text-sm text-slate-600">把網址給要練習的老師，打開就會進到練習場（畫面上方有「練習場」提示條）：</p>
          <UrlRow label="練習場（賽程）網址" url={practiceUrl(officialId)} testId="practice-url" />
          {/* 各組的練習場連結統一在「賽前準備 → 管理組別與各組密碼」（使用者 11/29：入口不要重複） */}
          <Link to="/admin/prep" className="inline-block text-sm font-semibold text-blue-700 underline" data-testid="practice-group-links">
            各組的練習場連結：到「賽前準備 → 管理組別與各組密碼」按「練習場連結」
          </Link>
        </div>
      )}
    </section>
  );
}
