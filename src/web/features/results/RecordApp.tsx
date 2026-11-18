// /record：紀錄組的成績登錄頁（不放在底部分頁；手機、電腦都能用）。
// 輸入紀錄組密碼一次後記在這台裝置；管理者（已輸入管理者密碼）可以直接進來。
// 選年級 → 項目清單（未登錄／輸入中／已公布）→ 照紙本輸入成績、拍照上傳 → 儲存。
import { Camera, ChevronRight, ClipboardList, LogOut, RefreshCw } from 'lucide-react';
import { useEffect, useMemo, useState, type FormEvent } from 'react';
import { useSearchParams } from 'react-router';
import { GRADES } from '@shared/competition';
import type { UnitDef } from '@shared/results';
import { useDraws } from '../../stores/draws';
import { useProject } from '../../stores/project';
import { recordAuth, useRecordSession, useResults } from '../../stores/results';
import { useRoster } from '../../stores/roster';
import { useSession } from '../../stores/session';
import { Button } from '../../ui/Button';
import { cn } from '../../ui/cn';
import { toast } from '../../ui/Toast';
import { unitProgress, useUnitDefs } from './resultData';
import { ProgressChip } from './ResultBits';
import { UnitEditor } from './UnitEditor';

export function RecordApp() {
  const projectId = useSession((s) => s.projectId);
  const adminVerified = useSession((s) => s.sync.adminVerified && Boolean(s.adminToken));
  const adminToken = useSession((s) => s.adminToken);
  const record = useRecordSession();
  const isAdmin = adminVerified;
  const signedIn = isAdmin || record.verified;

  useEffect(() => {
    void useRecordSession.getState().restore();
  }, [projectId]);

  useEffect(() => {
    document.title = '成績登錄（紀錄組）';
  }, []);

  const logout = () => {
    record.logout();
    if (isAdmin) toast('已登出紀錄組；這台裝置有管理者密碼，仍可以登錄成績（到「設定」清除管理者密碼）');
  };

  return (
    <div className="min-h-dvh bg-slate-50" data-testid="record-app">
      <header className="sticky top-0 z-30 border-b border-slate-200 bg-white/95 pt-safe backdrop-blur">
        <div className="mx-auto flex min-h-14 max-w-5xl items-center gap-2 px-4 py-1.5">
          <ClipboardList className="size-5 shrink-0 text-blue-600" aria-hidden />
          <h1 className="min-w-0 flex-1 truncate text-base font-bold text-slate-900">成績登錄（紀錄組）</h1>
          {signedIn && (
            <>
              {isAdmin && <span className="hidden rounded-full bg-blue-50 px-2 py-0.5 text-xs font-bold text-blue-700 sm:inline">管理者</span>}
              {record.verified && (
                <Button size="md" variant="ghost" icon={<LogOut className="size-4" />} onClick={logout} className="px-2">
                  登出
                </Button>
              )}
            </>
          )}
        </div>
      </header>
      <main className="mx-auto w-full max-w-5xl px-4 pt-4 pb-[calc(2rem+env(safe-area-inset-bottom,0px))]">
        {signedIn ? (
          <RecordWorkspace key={`${projectId}-${isAdmin ? adminToken : record.password}`} isAdmin={isAdmin} />
        ) : (
          <LoginCard checking={record.checking} />
        )}
      </main>
    </div>
  );
}

function LoginCard({ checking }: { checking: boolean }) {
  const [password, setPassword] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    if (!password.trim()) return;
    setBusy(true);
    setError(null);
    try {
      const ok = await useRecordSession.getState().login(password);
      if (!ok) setError('密碼不對，或管理者還沒有設定紀錄組密碼');
    } catch (err) {
      setError(err instanceof Error ? err.message : '無法確認密碼');
    } finally {
      setBusy(false);
    }
  };

  return (
    <form onSubmit={submit} className="mx-auto mt-6 max-w-sm space-y-4 rounded-2xl border border-slate-200 bg-white p-5 shadow-sm" data-testid="record-login">
      <div className="space-y-1">
        <h2 className="text-lg font-bold text-slate-900">紀錄組登入</h2>
        <p className="text-sm leading-relaxed text-slate-600">請輸入管理者給的「紀錄組密碼」。輸入一次後，這台裝置會記住。</p>
      </div>
      <label className="block">
        <span className="mb-1 block text-sm font-semibold text-slate-700">紀錄組密碼</span>
        <input
          type="password"
          value={password}
          onChange={(e) => setPassword(e.target.value)}
          autoComplete="current-password"
          autoFocus
          className="min-h-11 w-full rounded-xl border border-slate-300 bg-white px-3 text-base focus:border-blue-500 focus:ring-2 focus:ring-blue-500 focus:outline-none"
        />
      </label>
      {error && (
        <p className="text-sm font-semibold text-rose-700" role="alert">
          {error}
        </p>
      )}
      <Button type="submit" variant="primary" block disabled={busy || checking || !password.trim()}>
        {busy || checking ? '確認中…' : '登入'}
      </Button>
      <p className="text-xs leading-relaxed text-slate-500">已在這台裝置輸入管理者密碼的話，會自動進入，不用另外輸入。</p>
    </form>
  );
}

function RecordWorkspace({ isAdmin }: { isAdmin: boolean }) {
  const auth = recordAuth();
  const loaded = useProject((s) => s.loaded);
  const results = useResults();
  const rosterLoaded = useRoster((s) => s.loaded);
  const rosterError = useRoster((s) => s.error);
  const defs = useUnitDefs();
  const [params, setParams] = useSearchParams();
  const unitParam = params.get('unit');

  useEffect(() => {
    const a = recordAuth();
    void useRoster.getState().load(a);
    void useResults.getState().load(a);
    if (!useDraws.getState().loaded) void useDraws.getState().load();
  }, []);

  const grades = useMemo(() => GRADES.filter((g) => defs.some((d) => d.grade === g.n)), [defs]);
  const current = defs.find((d) => d.id === unitParam) ?? null;
  const [pickedGrade, setPickedGrade] = useState<number | null>(null);
  const grade = current?.grade ?? pickedGrade ?? grades[0]?.n ?? 6;

  const openUnit = (id: string | null) => {
    const next = new URLSearchParams(params);
    if (id) next.set('unit', id);
    else next.delete('unit');
    setParams(next);
    window.scrollTo({ top: 0 });
  };

  if (!loaded || !rosterLoaded || !results.loaded) {
    const error = rosterError ?? results.error;
    return (
      <div className="py-16 text-center text-sm text-slate-500">
        {error ? (
          <div className="space-y-3">
            <p className="font-semibold text-rose-700">{error}</p>
            <Button icon={<RefreshCw className="size-4" />} onClick={() => location.reload()}>
              重新載入
            </Button>
          </div>
        ) : (
          '載入名單與成績中…'
        )}
      </div>
    );
  }

  if (current) {
    return <UnitEditor key={current.id} def={current} defs={defs} auth={auth} isAdmin={isAdmin} onBack={() => openUnit(null)} />;
  }

  const list = defs.filter((d) => d.grade === grade);
  return (
    <div className="space-y-4" data-testid="record-list">
      <div className="flex flex-wrap items-center gap-1.5" role="group" aria-label="選擇年級">
        {(grades.length ? grades : GRADES).map((g) => {
          const has = grades.some((x) => x.n === g.n);
          return (
            <button
              key={g.n}
              type="button"
              onClick={() => setPickedGrade(g.n)}
              aria-pressed={grade === g.n}
              disabled={!has}
              className={cn(
                'min-h-10 rounded-xl border px-3 text-sm font-bold disabled:opacity-40',
                grade === g.n ? 'border-blue-600 bg-blue-600 text-white' : 'border-slate-300 bg-white text-slate-700 hover:bg-slate-50',
              )}
            >
              {g.label}
            </button>
          );
        })}
        <Button
          size="md"
          variant="ghost"
          icon={<RefreshCw className={cn('size-4', results.loading && 'animate-spin')} />}
          onClick={() => void results.load(auth)}
          className="ml-auto px-2"
        >
          重新整理
        </Button>
      </div>

      {defs.length === 0 ? (
        <p className="rounded-xl border border-dashed border-slate-300 bg-white p-6 text-center text-sm text-slate-500">
          還沒有比賽項目：管理者匯入選手名單後才會出現。
        </p>
      ) : (
        <UnitList defs={list} onOpen={openUnit} />
      )}
    </div>
  );
}

function UnitList({ defs, onOpen }: { defs: UnitDef[]; onOpen: (id: string) => void }) {
  const units = useResults((s) => s.units);
  return (
    <ul className="grid grid-cols-1 gap-2 sm:grid-cols-2 lg:grid-cols-3">
      {defs.map((d) => {
        const progress = unitProgress(units[d.id]);
        return (
          <li key={d.id}>
            <button
              type="button"
              onClick={() => onOpen(d.id)}
              data-testid="unit-item"
              data-unit-id={d.id}
              className="flex min-h-14 w-full items-center gap-2 rounded-xl border border-slate-200 bg-white px-3 py-2 text-left shadow-sm hover:border-blue-300 hover:bg-blue-50/40"
            >
              <span className="min-w-0 flex-1">
                <span className="block truncate font-bold text-slate-900">{d.label}</span>
                <span className="mt-0.5 flex items-center gap-2">
                  <ProgressChip progress={progress} />
                  {progress.photos > 0 && (
                    <span className="inline-flex items-center gap-0.5 text-xs text-slate-500">
                      <Camera className="size-3.5" aria-hidden />
                      {progress.photos}
                    </span>
                  )}
                </span>
              </span>
              <ChevronRight className="size-5 shrink-0 text-slate-400" aria-hidden />
            </button>
          </li>
        );
      })}
    </ul>
  );
}
