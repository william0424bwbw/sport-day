// 後台「系統」→ 清除全部成績（最下面，管理者）：預演後、正式運動會前把成績清空。
// 只清成績和成績單照片；清除前伺服器會整份封存，可以「復原上一次清除」（見 worker/resultClear.ts）。
// 要在頁面上輸入「清除全部成績」才按得下最後的紅色按鈕，避免誤按。
import { isPracticeId } from '@shared/practice';
import { Eraser, Undo2 } from 'lucide-react';
import { useCallback, useEffect, useState } from 'react';
import {
  clearAllResults,
  CLEAR_RESULTS_CONFIRM,
  fetchResultClearStatus,
  undoClearResults,
  type ResultClearRecord,
  type ResultClearStatus,
} from '../../services/api';
import { useResults } from '../../stores/results';
import { useSession } from '../../stores/session';
import { Button } from '../../ui/Button';
import { confirmDialog } from '../../ui/ConfirmDialog';
import { toast } from '../../ui/Toast';

const pad = (n: number) => String(n).padStart(2, '0');
const formatTime = (ms: number) => {
  const d = new Date(ms);
  return `${d.getMonth() + 1}/${d.getDate()} ${pad(d.getHours())}:${pad(d.getMinutes())}`;
};

const describe = (c: ResultClearRecord) => `${formatTime(c.createdAt)}（${c.unitCount} 個項目、${c.photoCount} 張照片）`;

export function ClearResultsCard({ token }: { token: string }) {
  const projectId = useSession((s) => s.projectId);
  const practice = isPracticeId(projectId);
  const [status, setStatus] = useState<ResultClearStatus | null>(null);
  const [confirming, setConfirming] = useState(false);
  const [typed, setTyped] = useState('');
  const [busy, setBusy] = useState(false);

  const refresh = useCallback(async () => {
    try {
      setStatus(await fetchResultClearStatus(projectId, token));
    } catch {
      setStatus(null);
    }
  }, [projectId, token]);

  useEffect(() => {
    let alive = true;
    fetchResultClearStatus(projectId, token)
      .then((s) => alive && setStatus(s))
      .catch(() => alive && setStatus(null));
    return () => {
      alive = false;
    };
  }, [projectId, token]);

  /** 成績登錄、公布、成績公告、總錦標都換成雲端最新的 */
  const reloadResults = async () => {
    await refresh();
    await useResults.getState().load({ admin: token });
  };

  const cancel = () => {
    setConfirming(false);
    setTyped('');
  };

  const matched = typed.trim() === CLEAR_RESULTS_CONFIRM;

  const clear = async () => {
    if (!matched) return;
    setBusy(true);
    try {
      const res = await clearAllResults(projectId, CLEAR_RESULTS_CONFIRM, token);
      cancel();
      toast(res.clearId === null ? '沒有成績需要清除' : `已清除 ${res.units} 個項目的成績、${res.photos} 張照片（已封存，可以復原）`, 'success');
      await reloadResults();
    } catch (err) {
      toast(err instanceof Error ? err.message : '清除失敗', 'error');
    } finally {
      setBusy(false);
    }
  };

  const undo = async (last: ResultClearRecord) => {
    const ok = await confirmDialog({
      title: '復原上一次清除？',
      message: (
        <div className="space-y-2">
          <p>會把 {formatTime(last.createdAt)} 清掉的成績和照片放回去，公布狀態也照當時的樣子。</p>
          <p>
            如果清除之後又登錄了<b>同一個項目</b>的成績，那些新成績會先收起來（封存），不會不見；之後再按一次「復原上一次清除」就能拿回來。其他項目不受影響。
          </p>
        </div>
      ),
      confirmText: '復原',
    });
    if (!ok) return;
    setBusy(true);
    try {
      const res = await undoClearResults(projectId, token);
      toast(
        res.setAside
          ? `已復原 ${res.units} 個項目；清除後登錄的 ${res.setAside.units} 個項目已先收起來，可以再按復原拿回來`
          : `已復原 ${res.units} 個項目的成績、${res.photos} 張照片`,
        'success',
      );
      await reloadResults();
    } catch (err) {
      toast(err instanceof Error ? err.message : '復原失敗', 'error');
    } finally {
      setBusy(false);
    }
  };

  const empty = status !== null && status.units === 0 && status.photos === 0;
  const last = status?.lastClear ?? null;
  const canUndo = last !== null && last.restoredAt === null;

  return (
    <div className="space-y-3 border-t border-dashed border-slate-300 pt-6">
      <p className="text-xs font-bold tracking-wide text-slate-400">小心使用</p>
      <section className="space-y-3 rounded-2xl border border-rose-200 bg-rose-50/40 p-4" data-testid="clear-results-card" aria-label="清除全部成績">
        <div className="flex flex-wrap items-center gap-2">
          <Eraser className="size-5 text-rose-600" aria-hidden />
          <h3 className="text-base font-bold text-slate-900">清除全部成績</h3>
        </div>

        <p className="text-sm font-semibold text-slate-800" data-testid="clear-counts">
          {status === null
            ? '讀取中…'
            : empty
              ? '目前沒有任何成績'
              : `目前有 ${status.units} 個項目有成績（其中 ${status.published} 個已公布）、${status.photos} 張成績單照片`}
        </p>

        <ul className="list-disc space-y-0.5 pl-5 text-sm text-slate-600">
          <li>預演結束、正式運動會開始前，用這裡把練習時登錄的成績清空。</li>
          <li>只清成績和成績單照片；選手名單、抽籤、賽程、地圖都不會動。</li>
          <li>清除前會自動封存，可以按「復原上一次清除」改回來。</li>
        </ul>

        {practice ? (
          <p className="rounded-lg bg-teal-50 px-3 py-2 text-sm text-teal-800" data-testid="clear-scope-note">
            你現在在練習場：只會清除練習場的成績，正式版不受影響。
          </p>
        ) : (
          <p className="rounded-lg bg-amber-50 px-3 py-2 text-sm font-semibold text-amber-900" data-testid="clear-scope-note">
            這是正式版：清除後，大家看到的成績公告、總錦標、頒獎名單會馬上變成空的。
          </p>
        )}

        {!confirming ? (
          <Button
            className="border-rose-300 text-rose-700 hover:bg-rose-50"
            icon={<Eraser className="size-4" />}
            onClick={() => setConfirming(true)}
            disabled={busy || status === null || empty}
            data-testid="clear-start"
          >
            清除全部成績…
          </Button>
        ) : (
          <form
            className="space-y-2 rounded-xl border border-rose-300 bg-white p-3"
            data-testid="clear-confirm"
            onSubmit={(e) => {
              e.preventDefault();
              void clear();
            }}
          >
            <p className="text-sm text-slate-700">
              確定要清除嗎？請在下面輸入「<b className="text-rose-700">{CLEAR_RESULTS_CONFIRM}</b>」六個字，再按紅色按鈕。
            </p>
            <input
              value={typed}
              onChange={(e) => setTyped(e.target.value)}
              placeholder={CLEAR_RESULTS_CONFIRM}
              aria-label="輸入確認文字"
              autoComplete="off"
              autoFocus
              maxLength={20}
              className="min-h-11 w-full rounded-xl border border-slate-300 bg-white px-3 text-base sm:max-w-xs"
              data-testid="clear-confirm-input"
            />
            <div className="flex flex-wrap gap-2">
              <Button type="submit" variant="danger" icon={<Eraser className="size-4" />} disabled={busy || !matched} data-testid="clear-submit">
                確定清除全部成績
              </Button>
              <Button variant="ghost" onClick={cancel} disabled={busy}>
                取消
              </Button>
            </div>
          </form>
        )}

        {last && (
          <div className="flex flex-wrap items-center gap-2 rounded-lg bg-white/70 px-3 py-2 text-sm text-slate-600" data-testid="clear-last">
            {canUndo ? (
              <>
                <span className="min-w-0 flex-1">
                  {last.kind === 'undo' ? '上一次復原時先收起來的成績：' : '上一次清除：'}
                  {describe(last)}
                </span>
                <Button size="md" icon={<Undo2 className="size-4" />} onClick={() => void undo(last)} disabled={busy} data-testid="clear-undo">
                  復原上一次清除
                </Button>
              </>
            ) : (
              <span>
                上一次清除（{formatTime(last.createdAt)}）已經在 {formatTime(last.restoredAt!)} 復原
              </span>
            )}
          </div>
        )}
      </section>
    </div>
  );
}
