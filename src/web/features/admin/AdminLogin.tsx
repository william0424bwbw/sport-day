// 後台登入（P6）：先選身分（管理者或某一組），再輸入那個身分的密碼。
// 選身分是五格：中間管理者，四個角是各組（多的組別排在下面）；網址 ?as=<組別 id 或 admin> 直接選好（各組的分享連結）。
// 各組：組別密碼（管理者在「賽前準備 → 管理組別」設定；紀錄組的密碼就是紀錄組密碼），
//   登入後看得到「賽前準備」和分工分給這一組的頁面（見 StaffJobs.tsx、shared/staffJobs.ts）。
// 管理者密碼和前台「設定」是同一個：存在這台裝置，由同步服務確認對不對。
import { ArrowLeft, KeyRound, LayoutDashboard, Users } from 'lucide-react';
import { useState, type FormEvent, type ReactNode } from 'react';
import { useSearchParams } from 'react-router';
import { useMeetName } from '../../hooks/useMeetName';
import { prepGroupsOf, type PrepGroup } from '@shared/prepTodos';
import { jobOwners } from '@shared/staffJobs';
import { usePrepSession } from '../../stores/prep';
import { useProject } from '../../stores/project';
import { useSession } from '../../stores/session';
import { lastAdminLockMessage } from '../../services/sync';
import { Button } from '../../ui/Button';
import { cn } from '../../ui/cn';
import { ADMIN_SECTIONS, sectionsForJobs } from './sections';

const inputCls =
  'min-h-11 w-full rounded-xl border border-slate-300 bg-white px-3 text-base focus:border-blue-500 focus:ring-2 focus:ring-blue-500 focus:outline-none';

function Panel({
  icon,
  title,
  hint,
  children,
  testId,
  onSubmit,
}: {
  icon: ReactNode;
  title: string;
  hint: string;
  children: ReactNode;
  testId: string;
  onSubmit: (e: FormEvent) => void;
}) {
  return (
    <form
      onSubmit={onSubmit}
      className="flex flex-col gap-3 rounded-2xl border border-slate-200 bg-white p-5 shadow-sm"
      data-testid={testId}
    >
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
          autoFocus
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

/** 某一組的密碼 */
function GroupForm({ group, pages, onSubmit }: { group: PrepGroup; pages: string[]; onSubmit: () => void }) {
  const checking = usePrepSession((s) => s.checking);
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
      const ok = await usePrepSession.getState().login(group.id, password);
      if (!ok) setError('密碼不對，或管理者還沒有設定這一組的密碼');
    } catch (err) {
      setError(err instanceof Error ? err.message : '無法確認密碼');
    } finally {
      setBusy(false);
    }
  };

  return (
    <Panel
      testId="group-login"
      onSubmit={submit}
      icon={<Users className="size-5 text-blue-600" aria-hidden />}
      title={`${group.name}登入`}
      hint={`輸入管理者給${group.name}的密碼。登入後看得到：${pages.join('、')}。輸入一次後，這台裝置會記住。`}
    >
      <label className="block">
        <span className="mb-1 block text-sm font-semibold text-slate-700">{group.name}的密碼</span>
        <input
          type="password"
          value={password}
          onChange={(e) => setPassword(e.target.value)}
          autoComplete="current-password"
          autoFocus
          className={inputCls}
          data-testid="group-login-password"
        />
      </label>
      {error && <ErrorText>{error}</ErrorText>}
      <Button type="submit" variant="primary" block disabled={busy || checking || !password.trim()}>
        {busy || checking ? '確認中…' : '登入'}
      </Button>
    </Panel>
  );
}

export function AdminChecking() {
  return <p className="py-16 text-center text-sm text-slate-500">確認密碼中…</p>;
}

/** 五格的位置：手機兩欄（兩組 → 管理者 → 兩組），平板以上三欄（四個角是組別、中間是管理者） */
const SLOT_CLS = [
  'order-1 sm:order-none sm:col-start-1 sm:row-start-1',
  'order-2 sm:order-none sm:col-start-3 sm:row-start-1',
  'order-4 sm:order-none sm:col-start-1 sm:row-start-2',
  'order-5 sm:order-none sm:col-start-3 sm:row-start-2',
];
const ADMIN_SLOT_CLS =
  'order-3 col-span-2 sm:order-none sm:col-span-1 sm:col-start-2 sm:row-start-1 sm:row-span-2';

/** 選身分的卡片 */
function IdentityCard({
  badge,
  title,
  sub,
  pages,
  onClick,
  admin,
  id,
  className,
}: {
  badge: ReactNode;
  title: string;
  sub?: string;
  pages: string;
  onClick: () => void;
  admin?: boolean;
  id: string;
  className?: string;
}) {
  if (admin) {
    return (
      <button
        type="button"
        onClick={onClick}
        data-testid="login-identity"
        data-id={id}
        className={cn(
          'flex w-full flex-col items-center justify-center gap-2 rounded-3xl border-2 border-violet-300 bg-violet-50 p-4 text-center shadow-sm transition-colors hover:border-violet-600 hover:bg-violet-100',
          className,
        )}
      >
        <span
          className="flex size-16 items-center justify-center rounded-full bg-violet-600 text-white shadow"
          aria-hidden
        >
          {badge}
        </span>
        <span className="text-lg font-black text-violet-900">{title}</span>
        <span className="text-xs leading-snug text-violet-800/80">{pages}</span>
      </button>
    );
  }
  return (
    <button
      type="button"
      onClick={onClick}
      data-testid="login-identity"
      data-id={id}
      className={cn(
        'flex min-h-20 w-full items-start gap-3 rounded-2xl border-2 border-slate-200 bg-white p-4 text-left shadow-sm transition-colors hover:border-blue-500',
        className,
      )}
    >
      <span
        className="flex size-10 shrink-0 items-center justify-center rounded-xl bg-blue-50 text-lg font-black text-blue-700"
        aria-hidden
      >
        {badge}
      </span>
      <span className="min-w-0 flex-1">
        <span className="block text-base font-bold text-slate-900">{title}</span>
        {sub && <span className="block text-xs text-slate-500">{sub}</span>}
        <span className="mt-1 block text-sm leading-snug text-slate-600">{pages}</span>
      </span>
    </button>
  );
}

/**
 * 還沒登入：先選身分再輸入密碼；needAdmin = 已經用某一組登入，但打開的頁面不是這一組的。
 * checking = 正在確認這台裝置記住的密碼：先顯示「確認中」；使用者自己按了登入之後就不再切換，表單才不會被清掉。
 */
export function AdminLogin({
  needAdmin,
  checking,
  action,
  who = '這一組',
  allowedLabels = [],
}: {
  needAdmin?: boolean;
  checking?: boolean;
  action?: ReactNode;
  /** needAdmin 時，目前登入的組別名稱 */
  who?: string;
  /** needAdmin 時，這一組看得到的頁面 */
  allowedLabels?: readonly string[];
}) {
  const [tried, setTried] = useState(false);
  const [params] = useSearchParams();
  // 分享連結 ?as=：直接選好身分（不存在的組別就不選）
  const [chosen, setChosen] = useState<string | null>(() => params.get('as'));
  const onSubmit = () => setTried(true);
  const meetName = useMeetName();
  const settings = useProject((s) => s.settings);
  const groups = prepGroupsOf(settings);
  const owners = jobOwners(settings);
  const pagesOf = (groupId: string) =>
    sectionsForJobs(
      (Object.keys(owners) as (keyof typeof owners)[]).filter((j) => owners[j] === groupId),
    ).map((s) => s.label);

  if (checking && !tried) return <AdminChecking />;
  if (needAdmin) {
    return (
      <div className="mx-auto mt-4 max-w-md space-y-4" data-testid="need-admin">
        <div className="rounded-2xl border border-amber-200 bg-amber-50 p-4 text-sm leading-relaxed text-amber-900">
          <p className="font-bold">這一頁沒有分給{who}</p>
          <p>
            {who}可以使用：{allowedLabels.join('、')}。需要這一頁請找管理者調整「分工」，或用管理者密碼登入。
          </p>
          {action && <div className="mt-3">{action}</div>}
        </div>
        <AdminForm onSubmit={onSubmit} />
      </div>
    );
  }

  const group = groups.find((g) => g.id === chosen);
  const picked = chosen === 'admin' || group ? chosen : null;
  return (
    <div className="mx-auto mt-4 max-w-3xl space-y-3" data-testid="admin-login-card">
      {meetName && (
        <h2 className="text-lg font-black text-slate-900" data-testid="admin-login-meet">
          {meetName}
        </h2>
      )}
      {picked === null ? (
        <>
          <p className="text-base font-bold text-slate-800">
            後台給大會工作人員使用。你是哪一組？點自己的組別，輸入密碼才進得去。
          </p>
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-3" data-testid="login-identities">
            {groups.map((g, i) => (
              <IdentityCard
                key={g.id}
                id={g.id}
                badge={String.fromCharCode(65 + i)}
                title={g.name}
                sub={g.leader ? `組長 ${g.leader}` : undefined}
                pages={pagesOf(g.id).join('、')}
                onClick={() => setChosen(g.id)}
                className={SLOT_CLS[i] ?? 'order-6 col-span-2 sm:order-none sm:col-span-1'}
              />
            ))}
            <IdentityCard
              id="admin"
              admin
              badge={<LayoutDashboard className="size-8" />}
              title="管理者"
              pages={`全部：${ADMIN_SECTIONS.map((s) => s.label).join('、')}`}
              onClick={() => setChosen('admin')}
              className={ADMIN_SLOT_CLS}
            />
          </div>
        </>
      ) : (
        <div className="mx-auto max-w-md space-y-3">
          <button
            type="button"
            onClick={() => setChosen(null)}
            className="inline-flex min-h-10 items-center gap-1 rounded-xl px-2 text-sm font-semibold text-slate-700 hover:bg-slate-100"
            data-testid="login-change-identity"
          >
            <ArrowLeft className="size-4" aria-hidden />
            換身分
          </button>
          {group ? (
            <GroupForm key={group.id} group={group} pages={pagesOf(group.id)} onSubmit={onSubmit} />
          ) : (
            <AdminForm onSubmit={onSubmit} />
          )}
        </div>
      )}
    </div>
  );
}
