// 後台登入：管理者密碼（看全部）、紀錄組密碼（成績登錄、賽前準備）或各組的密碼（只看賽前準備）。
// 管理者密碼和前台「設定」是同一個：存在這台裝置，由同步服務確認對不對。
import { ClipboardList, KeyRound, ListChecks } from 'lucide-react';
import { useState, type FormEvent, type ReactNode } from 'react';
import { useMeetName } from '../../hooks/useMeetName';
import { prepGroupsOf } from '@shared/prepTodos';
import { usePrepSession } from '../../stores/prep';
import { useProject } from '../../stores/project';
import { useRecordSession } from '../../stores/results';
import { useSession } from '../../stores/session';
import { lastAdminLockMessage } from '../../services/sync';
import { Button } from '../../ui/Button';

const inputCls =
  'min-h-11 w-full rounded-xl border border-slate-300 bg-white px-3 text-base focus:border-blue-500 focus:ring-2 focus:ring-blue-500 focus:outline-none';

function Panel({ icon, title, hint, children, testId, onSubmit }: { icon: ReactNode; title: string; hint: string; children: ReactNode; testId: string; onSubmit: (e: FormEvent) => void }) {
  return (
    <form onSubmit={onSubmit} className="flex flex-col gap-3 rounded-2xl border border-slate-200 bg-white p-5 shadow-sm" data-testid={testId}>
      <div className="space-y-1">
        <h2 className="flex items-center gap-2 text-lg font-bold text-slate-900">
          {icon}
          {title}
        </h2>
        <p className="text-sm leading-relaxed text-slate-600">{hint}</p>
      </div>
      <div className="mt-auto space-y-3">{children}</div>
    </form>
  );
}

function ErrorText({ children }: { children: ReactNode }) {
  return (
    <p className="text-sm font-semibold text-rose-700" role="alert">
      {children}
    </p>
  );
}

/** 等同步服務確認完管理者密碼，回傳對不對 */
function adminCheckResult(): Promise<boolean> {
  return new Promise((resolve) => {
    const finish = () => {
      const { sync } = useSession.getState();
      if (sync.adminChecking) return;
      unsub();
      resolve(sync.adminVerified);
    };
    const unsub = useSession.subscribe(finish);
    finish();
  });
}

/** 管理者密碼：存進 session，同步服務確認後 adminVerified 變成 true */
function AdminForm({ onSubmit }: { onSubmit: () => void }) {
  const [password, setPassword] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    const pw = password.trim();
    if (!pw) return;
    setError(null);
    setBusy(true);
    onSubmit();
    const s = useSession.getState();
    // 進後台就是管理者視角，修改才會存到雲端
    s.setRole('admin');
    // 同一個密碼（上次沒通過）也要重新確認
    if (pw === s.adminToken) s.setAdminToken('');
    s.setAdminToken(pw);
    const ok = await adminCheckResult();
    setBusy(false);
    if (!ok) setError(lastAdminLockMessage() ?? '管理者密碼不對，或目前連不上雲端');
  };

  return (
    <Panel
      testId="admin-login"
      onSubmit={submit}
      icon={<KeyRound className="size-5 text-violet-600" aria-hidden />}
      title="管理者登入"
      hint="輸入管理者密碼，可以使用後台全部功能。"
    >
      <label className="block">
        <span className="mb-1 block text-sm font-semibold text-slate-700">管理者密碼</span>
        <input
          type="password"
          value={password}
          onChange={(e) => setPassword(e.target.value)}
          autoComplete="current-password"
          className={inputCls}
        />
      </label>
      {error && <ErrorText>{error}</ErrorText>}
      <Button type="submit" variant="primary" block disabled={busy || !password.trim()}>
        {busy ? '確認中…' : '登入'}
      </Button>
    </Panel>
  );
}

/** 紀錄組密碼：只能登錄成績 */
function RecordForm({ onSubmit }: { onSubmit: () => void }) {
  const checking = useRecordSession((s) => s.checking);
  const [password, setPassword] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    if (!password.trim()) return;
    setBusy(true);
    setError(null);
    onSubmit();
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
    <Panel
      testId="record-login"
      onSubmit={submit}
      icon={<ClipboardList className="size-5 text-blue-600" aria-hidden />}
      title="紀錄組登入"
      hint="輸入管理者給的「紀錄組密碼」，可以登錄成績、勾紀錄組的賽前準備待辦。輸入一次後，這台裝置會記住。"
    >
      <label className="block">
        <span className="mb-1 block text-sm font-semibold text-slate-700">紀錄組密碼</span>
        <input type="password" value={password} onChange={(e) => setPassword(e.target.value)} autoComplete="current-password" className={inputCls} />
      </label>
      {error && <ErrorText>{error}</ErrorText>}
      <Button type="submit" variant="primary" block disabled={busy || checking || !password.trim()}>
        {busy || checking ? '確認中…' : '登入'}
      </Button>
    </Panel>
  );
}

/** 各組的密碼（賽前準備）：選自己這一組、輸入管理者給的密碼 */
function PrepGroupForm({ onSubmit }: { onSubmit: () => void }) {
  const settings = useProject((s) => s.settings);
  const groups = prepGroupsOf(settings);
  const checking = usePrepSession((s) => s.checking);
  const [groupId, setGroupId] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const chosen = groups.some((g) => g.id === groupId) ? groupId : (groups[0]?.id ?? '');

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    if (!password.trim() || !chosen) return;
    setBusy(true);
    setError(null);
    onSubmit();
    try {
      const ok = await usePrepSession.getState().login(chosen, password);
      if (!ok) setError('密碼不對，或管理者還沒有設定這一組的密碼');
    } catch (err) {
      setError(err instanceof Error ? err.message : '無法確認密碼');
    } finally {
      setBusy(false);
    }
  };

  return (
    <Panel
      testId="prep-login"
      onSubmit={submit}
      icon={<ListChecks className="size-5 text-emerald-600" aria-hidden />}
      title="各組登入"
      hint="選你的組別，輸入管理者給這一組的密碼，可以勾自己這一組的待辦。輸入一次後，這台裝置會記住。"
    >
      <label className="block">
        <span className="mb-1 block text-sm font-semibold text-slate-700">組別</span>
        <select value={chosen} onChange={(e) => setGroupId(e.target.value)} className={inputCls} data-testid="prep-login-group">
          {groups.map((g) => (
            <option key={g.id} value={g.id}>
              {g.name}
            </option>
          ))}
        </select>
      </label>
      <label className="block">
        <span className="mb-1 block text-sm font-semibold text-slate-700">組別密碼</span>
        <input type="password" value={password} onChange={(e) => setPassword(e.target.value)} autoComplete="current-password" className={inputCls} />
      </label>
      {error && <ErrorText>{error}</ErrorText>}
      <Button type="submit" variant="primary" block disabled={busy || checking || !password.trim() || !chosen}>
        {busy || checking ? '確認中…' : '登入'}
      </Button>
    </Panel>
  );
}

export function AdminChecking() {
  return <p className="py-16 text-center text-sm text-slate-500">確認密碼中…</p>;
}

/**
 * 還沒登入：兩種密碼都可以；needAdmin = 紀錄組打開管理者才能看的區塊。
 * checking = 正在確認這台裝置記住的密碼：先顯示「確認中」；使用者自己按了登入之後就不再切換，表單才不會被清掉。
 */
export function AdminLogin({
  needAdmin,
  checking,
  action,
  who = '紀錄組',
  prepGroup,
}: {
  needAdmin?: boolean;
  checking?: boolean;
  action?: ReactNode;
  /** needAdmin 時，目前登入的身分（紀錄組、各組名稱） */
  who?: string;
  /** 打開的是賽前準備：多一個「各組登入」 */
  prepGroup?: boolean;
}) {
  const [tried, setTried] = useState(false);
  const onSubmit = () => setTried(true);
  const meetName = useMeetName();
  if (checking && !tried) return <AdminChecking />;
  if (needAdmin) {
    return (
      <div className="mx-auto mt-4 max-w-md space-y-4" data-testid="need-admin">
        <div className="rounded-2xl border border-amber-200 bg-amber-50 p-4 text-sm leading-relaxed text-amber-900">
          <p className="font-bold">這一頁需要管理者密碼</p>
          <p>{who === '紀錄組' ? '紀錄組只能使用「賽前準備」和「成績登錄」。' : `${who}只能使用「賽前準備」。`}</p>
          {action && <div className="mt-3">{action}</div>}
        </div>
        <AdminForm onSubmit={onSubmit} />
      </div>
    );
  }
  return (
    <div className="mx-auto mt-4 max-w-3xl space-y-3" data-testid="admin-login-card">
      {meetName && (
        <h2 className="text-lg font-black text-slate-900" data-testid="admin-login-meet">
          {meetName}
        </h2>
      )}
      <p className="text-sm text-slate-600">後台給大會工作人員使用。請選一種身分登入：</p>
      <div className={prepGroup ? 'grid gap-4 sm:grid-cols-2 lg:grid-cols-3' : 'grid gap-4 sm:grid-cols-2'}>
        {prepGroup && <PrepGroupForm onSubmit={onSubmit} />}
        <AdminForm onSubmit={onSubmit} />
        <RecordForm onSubmit={onSubmit} />
      </div>
    </div>
  );
}
