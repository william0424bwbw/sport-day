// 後台（/admin/<區塊>）：競賽組、記錄組用的獨立頁面，不放在前台的底部分頁。
// 選單分四區（sections.ts）：賽前（賽前準備、班級、選手名單、抽籤分組）、比賽當天（成績登錄、成績公布・頒獎、頒獎・司令台）、
// 列印・匯出、系統（場地・比賽日；一鍵備份、版本紀錄、練習場、規則…，只有管理者）。管理者頂部有「備份」捷徑。
// 管理者（管理者密碼已確認）看全部；各組（組別密碼，記錄組也可以用記錄組密碼）看「賽前準備」和分工分給自己這一組的頁面（P6）。
// 電腦（≥1024px）：左側選單＋寬的內容區；手機：頂部列下方一排可以左右滑的區塊按鈕。
import {
  ArrowLeft,
  ClipboardPen,
  DatabaseBackup,
  LayoutDashboard,
  ListChecks,
  LogOut,
  MapPin,
  Mic,
  Printer,
  School,
  Settings2,
  Shuffle,
  Trophy,
  Users,
  type LucideIcon,
} from 'lucide-react';
import { useEffect } from 'react';
import { Link, Navigate, NavLink, useLocation, useParams, useSearchParams } from 'react-router';
import { SyncBadge } from '../../components/common/SyncBadge';
import { DayManager } from '../../components/manage/DayManager';
import { VenueManager } from '../../components/manage/VenueManager';
import { VersionHistory } from '../../components/settings/VersionHistory';
import { useIsDesktop } from '../../hooks/useIsDesktop';
import { useMeetName } from '../../hooks/useMeetName';
import { usePrepSession } from '../../stores/prep';
import { useProject } from '../../stores/project';
import { useRecordSession } from '../../stores/results';
import { useSession } from '../../stores/session';
import { useStaffIdentity } from '../../stores/staff';
import { Button } from '../../ui/Button';
import { cn } from '../../ui/cn';
import { toast } from '../../ui/Toast';
import { ClassSettings } from '../competition/ClassSettings';
import { DrawEditor } from '../competition/DrawEditor';
import { RecordPasswordCard } from '../competition/RecordPasswordCard';
import { FieldRuleSettings, MeetNameSettings } from '../competition/RecordSheetSettings';
import { ResultsAdmin } from '../competition/ResultsAdmin';
import { RosterImport } from '../competition/RosterImport';
import { MeetRecordSettings } from '../competition/MeetRecordSettings';
import { ScoringSettings } from '../competition/ScoringSettings';
import { AwardPlacesSettings } from '../competition/AwardPlacesSettings';
import { RecordWorkspace } from '../results/RecordWorkspace';
import { CeremonyPage } from '../ceremony/CeremonyPage';
import { AdminChecking, AdminLogin } from './AdminLogin';
import { ClearResultsCard } from './ClearResultsCard';
import { CompetitionTables } from './CompetitionTables';
import { BackupCard } from './BackupCard';
import { PrepPage } from './PrepPage';
import { PracticeCard } from '../practice/PracticeCard';
import { AssistantCard } from './AssistantCard';
import { UsageCard } from './UsageCard';
import { PrepSummary } from './PrepSummary';
import { ADMIN_GROUPS, ADMIN_SECTIONS, adminPath, canOpenSection, isAdminSection, type AdminSectionId } from './sections';
import { prepGroupsOf, RECORD_GROUP_ID } from '@shared/prepTodos';
import { isPracticeId } from '@shared/practice';
import { PracticeBanner } from '../practice/PracticeBanner';
import { withPracticePrefix } from '../practice/practiceNav';

const ICONS: Record<AdminSectionId, LucideIcon> = {
  prep: ListChecks,
  classes: School,
  roster: Users,
  draw: Shuffle,
  record: ClipboardPen,
  awards: Trophy,
  ceremony: Mic,
  tables: Printer,
  venues: MapPin,
  settings: Settings2,
};

export function AdminApp() {
  const { section } = useParams();
  const { search, state } = useLocation();
  // 從 /admin（沒指定區塊）轉來、還沒登入：管理者登入後改到「班級」；指定了區塊的網址就留在原區塊
  const fromDefault = Boolean((state as { fromDefault?: boolean } | null)?.fromDefault);
  const [params] = useSearchParams();
  // 成績登錄打開了某個項目：編輯畫面有自己的標題，不再顯示區塊名稱
  const unitOpen = section === 'record' && params.has('unit');
  const isDesktop = useIsDesktop();
  const projectId = useSession((s) => s.projectId);
  const role = useSession((s) => s.role);
  const adminToken = useSession((s) => s.adminToken);
  const isAdmin = useSession((s) => s.sync.adminVerified && Boolean(s.adminToken));
  const adminChecking = useSession((s) => s.sync.adminChecking && Boolean(s.adminToken));
  const record = useRecordSession();
  const prep = usePrepSession();
  const staff = useStaffIdentity();
  const isGroup = !isAdmin && staff.groupId !== null;
  const signedIn = isAdmin || isGroup;
  const settings = useProject((s) => s.settings);
  const groupName = prepGroupsOf(settings).find((g) => g.id === staff.groupId)?.name ?? (staff.groupId === RECORD_GROUP_ID ? '記錄組' : '各組');
  const identity = { admin: isAdmin, group: isGroup, jobs: staff.jobs };
  const visible = ADMIN_SECTIONS.filter((s) => canOpenSection(s.access, identity));
  // 各組的第一頁：分到的第一個工作（例如記錄組 → 成績登錄）；沒有分到工作 → 賽前準備
  const home: AdminSectionId = visible.find((s) => s.access !== 'prep')?.id ?? 'prep';

  useEffect(() => {
    void useRecordSession.getState().restore();
    void usePrepSession.getState().restore();
  }, [projectId]);

  const meetName = useMeetName();
  useEffect(() => {
    document.title = withPracticePrefix(`後台｜${meetName || '運動會'}`, projectId);
  }, [meetName, projectId]);

  // 後台的修改要存到雲端：管理者密碼確認後一律用管理者視角
  useEffect(() => {
    if (isAdmin && role !== 'admin') useSession.getState().setRole('admin');
  }, [isAdmin, role]);

  // /admin 或不認得的區塊：管理者到第一個區塊，各組到分到的第一個工作，還沒登入到成績登錄（登入畫面）
  if (!isAdminSection(section)) {
    if (adminChecking && !isGroup) return <AdminChecking />;
    if (isAdmin) return <Navigate to={adminPath('classes') + search} replace />;
    if (isGroup) return <Navigate to={adminPath(home) + search} replace />;
    const deepUnit = new URLSearchParams(search).has('unit');
    return <Navigate to={adminPath('record') + search} state={deepUnit ? null : { fromDefault: true }} replace />;
  }

  if (isAdmin && fromDefault && section !== 'classes') return <Navigate to={adminPath('classes') + search} replace />;

  const current = ADMIN_SECTIONS.find((s) => s.id === section)!;
  const allowed = canOpenSection(current.access, identity);

  const logout = () => {
    record.logout();
    prep.logout();
    if (isAdmin) toast('已登出各組；這台裝置有管理者密碼，仍可以使用後台（到前台「設定」清除管理者密碼）');
  };

  let body;
  if (allowed) body = <SectionBody id={current.id} isAdmin={isAdmin} sessionKey={`${projectId}-${isAdmin ? adminToken : `${staff.groupId}:${prep.password || record.password}`}`} />;
  else if (isGroup) {
    const BackIcon = ICONS[home];
    const homeLabel = ADMIN_SECTIONS.find((s) => s.id === home)!.label;
    body = (
      <AdminLogin
        needAdmin
        who={groupName}
        allowedLabels={visible.map((s) => s.label)}
        checking={adminChecking}
        action={
          <Link to={adminPath(home)} className="inline-flex min-h-10 items-center gap-1 rounded-xl bg-blue-600 px-3 text-sm font-bold text-white hover:bg-blue-700">
            <BackIcon className="size-4" aria-hidden />
            到{homeLabel}
          </Link>
        }
      />
    );
  } else body = <AdminLogin checking={adminChecking || record.checking || prep.checking} />;

  const nav = signedIn && visible.length > 1;

  return (
    <div className="min-h-dvh bg-slate-50" data-testid="admin-app" data-section={current.id}>
      <header className="sticky top-0 z-30 border-b border-slate-200 bg-white/95 pt-safe backdrop-blur">
        <PracticeBanner />
        <div className="flex min-h-14 items-center gap-2 px-4 py-1.5 lg:px-6">
          <div className="flex size-8 shrink-0 items-center justify-center rounded-xl bg-violet-600 text-white shadow-sm">
            <LayoutDashboard className="size-4.5" aria-hidden />
          </div>
          <div className="flex min-w-0 shrink flex-col leading-tight">
            <h1 className="text-base font-bold text-slate-900">後台</h1>
            {meetName && (
              <span
                className="max-w-[40vw] truncate text-xs font-semibold text-slate-500 sm:max-w-[22rem]"
                title={meetName}
                data-testid="admin-meet-name"
              >
                {meetName}
              </span>
            )}
          </div>
          {signedIn && (
            <span
              data-testid="admin-identity"
              className={cn('shrink-0 rounded-full px-2 py-0.5 text-xs font-bold', isAdmin ? 'bg-violet-50 text-violet-700' : 'bg-blue-50 text-blue-700')}
            >
              {isAdmin ? '管理者' : groupName}
            </span>
          )}
          {!isPracticeId(projectId) && (
            <span className="shrink-0 rounded-full bg-emerald-50 px-2 py-0.5 text-xs font-bold text-emerald-700" data-testid="admin-official" title="正式運動會的資料（練習場會有黃色提示條）">
              正式版
            </span>
          )}
          <span className="hidden sm:block">
            <SyncBadge compact />
          </span>
          <div className="ml-auto flex shrink-0 items-center gap-1">
            {isAdmin && (
              <Link
                to={adminPath('settings')}
                className="inline-flex min-h-10 items-center gap-1 rounded-xl px-2 text-sm font-semibold text-sky-700 hover:bg-sky-50"
                data-testid="admin-backup-shortcut"
                title="到「系統 → 一鍵備份」"
              >
                <DatabaseBackup className="size-4" aria-hidden />
                <span className="hidden sm:inline">備份</span>
              </Link>
            )}
            <Link
              to="/"
              className="inline-flex min-h-10 items-center gap-1 rounded-xl px-2 text-sm font-semibold text-slate-700 hover:bg-slate-100"
              data-testid="admin-back-to-schedule"
            >
              <ArrowLeft className="size-4" aria-hidden />
              回到賽程
            </Link>
            {(record.verified || prep.verified) && (
              <Button size="md" variant="ghost" icon={<LogOut className="size-4" />} onClick={logout} className="px-2">
                登出
              </Button>
            )}
          </div>
        </div>
        {nav && !isDesktop && <MobileNav sections={visible} current={current.id} />}
      </header>

      <div className="flex w-full">
        {nav && isDesktop && <DesktopNav sections={visible} current={current.id} practice={isPracticeId(projectId)} />}
        <main className="min-w-0 flex-1 px-4 pt-4 pb-[calc(2rem+env(safe-area-inset-bottom,0px))] lg:px-8 lg:pt-6">
          <div className="mx-auto w-full max-w-6xl">
            {allowed && !unitOpen && (
              <h2 className="mb-3 flex items-center gap-2 text-lg font-bold lg:mb-4 lg:text-xl text-slate-900" data-testid="admin-section-title">
                {current.label}
              </h2>
            )}
            {body}
          </div>
        </main>
      </div>
    </div>
  );
}

type Section = (typeof ADMIN_SECTIONS)[number];

/** 選單分區（只留有看得到的區塊的分區） */
const groupsOf = (sections: readonly Section[]) =>
  ADMIN_GROUPS.map((group) => ({ group, items: sections.filter((s) => s.group === group.id) })).filter((g) => g.items.length > 0);

function DesktopNav({ sections, current, practice }: { sections: readonly Section[]; current: AdminSectionId; practice: boolean }) {
  return (
    <nav
      aria-label="後台選單"
      className={cn(
        // 頂部列高 3.5rem；練習場多一條 2.25rem 的提示條
        practice ? 'top-[5.75rem] h-[calc(100dvh-5.75rem)]' : 'top-14 h-[calc(100dvh-3.5rem)]',
        'sticky w-56 shrink-0 overflow-y-auto border-r border-slate-200 bg-white px-3 py-4',
      )}
      data-testid="admin-nav"
    >
      <div className="space-y-4">
        {groupsOf(sections).map(({ group, items }) => (
          <div key={group.id} data-testid="admin-nav-group" data-group={group.id}>
            <p className="mb-1 px-3 text-xs font-bold tracking-wide text-slate-400">{group.label}</p>
            <ul className="space-y-1">
              {items.map((s) => {
          const Icon = ICONS[s.id];
          return (
            <li key={s.id}>
              <NavLink
                to={adminPath(s.id)}
                aria-current={s.id === current ? 'page' : undefined}
                className={cn(
                  'flex min-h-11 items-center gap-2.5 rounded-xl px-3 text-sm font-semibold transition-colors',
                  s.id === current ? 'bg-violet-50 text-violet-800' : 'text-slate-600 hover:bg-slate-100 hover:text-slate-900',
                )}
              >
                <Icon className={cn('size-4 shrink-0', s.id === current ? 'text-violet-600' : 'text-slate-400')} aria-hidden />
                {s.label}
              </NavLink>
            </li>
          );
              })}
            </ul>
          </div>
        ))}
      </div>
    </nav>
  );
}

function MobileNav({ sections, current }: { sections: readonly Section[]; current: AdminSectionId }) {
  useEffect(() => {
    // 目前的區塊捲到看得到的地方
    document.querySelector('[data-testid="admin-nav"] [aria-current="page"]')?.scrollIntoView({ block: 'nearest', inline: 'center' });
  }, [current]);
  return (
    <nav aria-label="後台選單" className="border-t border-slate-100" data-testid="admin-nav">
      <ul className="flex items-center gap-1.5 overflow-x-auto px-4 py-2 [scrollbar-width:none]">
        {sections.map((s, i) => {
          const Icon = ICONS[s.id];
          const newGroup = i === 0 || sections[i - 1].group !== s.group;
          return (
            <li key={s.id} className="flex shrink-0 items-center gap-1.5">
              {newGroup && (
                <span className={cn('text-xs font-bold whitespace-nowrap text-slate-400', i > 0 && 'ml-2 border-l border-slate-200 pl-3')} data-testid="admin-nav-group">
                  {ADMIN_GROUPS.find((g) => g.id === s.group)!.label}
                </span>
              )}
              <NavLink
                to={adminPath(s.id)}
                aria-current={s.id === current ? 'page' : undefined}
                className={cn(
                  'inline-flex min-h-10 items-center gap-1.5 rounded-full border px-3 text-sm font-semibold whitespace-nowrap',
                  s.id === current ? 'border-violet-600 bg-violet-600 text-white' : 'border-slate-200 bg-white text-slate-600 active:bg-slate-100',
                )}
              >
                <Icon className="size-4 shrink-0" aria-hidden />
                {s.label}
              </NavLink>
            </li>
          );
        })}
      </ul>
    </nav>
  );
}

function SectionBody({ id, isAdmin, sessionKey }: { id: AdminSectionId; isAdmin: boolean; sessionKey: string }) {
  const token = useSession((s) => (s.sync.adminVerified ? s.adminToken : ''));
  switch (id) {
    case 'prep':
      return <PrepPage />;
    case 'classes':
      // 後台首頁：最上方是一行「賽前準備」摘要（點了到賽前準備頁）
      return (
        <div className="space-y-6">
          <PrepSummary />
          <ClassSettings />
        </div>
      );
    case 'roster':
      return <RosterImport />;
    case 'draw':
      return <DrawEditor />;
    case 'record':
      return <RecordWorkspace key={sessionKey} isAdmin={isAdmin} />;
    case 'awards':
      return <ResultsAdmin />;
    case 'ceremony':
      return <CeremonyPage />;
    case 'tables':
      return <CompetitionTables />;
    case 'venues':
      return (
        <div className="space-y-6">
          <section className="space-y-3" aria-label="比賽日">
            <h3 className="text-base font-bold text-slate-900">比賽日</h3>
            <DayManager />
          </section>
          <section className="space-y-3" aria-label="場地">
            <h3 className="text-base font-bold text-slate-900">場地</h3>
            <VenueManager />
          </section>
        </div>
      );
    case 'settings':
      // 系統：最上面一鍵備份、版本紀錄、練習場，再來是活動名稱與各種規則
      return (
        <div className="space-y-6">
          {token && <BackupCard token={token} />}
          {token && (
            <section className="space-y-3 rounded-2xl border border-slate-200 bg-white p-4" aria-label="版本紀錄" data-testid="version-history">
              <h3 className="text-base font-bold text-slate-900">版本紀錄</h3>
              <VersionHistory />
            </section>
          )}
          {token && <PracticeCard token={token} />}
          {token && <UsageCard token={token} />}
          {token && <AssistantCard token={token} />}
          <section
            className="space-y-3 rounded-2xl border border-slate-200 bg-white p-4"
            aria-label="活動名稱"
          >
            <h3 className="text-base font-bold text-slate-900">活動名稱</h3>
            <MeetNameSettings />
          </section>
          <section
            className="space-y-3 rounded-2xl border border-slate-200 bg-white p-4"
            aria-label="積分規則"
          >
            <h3 className="text-base font-bold text-slate-900">積分規則</h3>
            <ScoringSettings />
          </section>
          <section
            className="space-y-3 rounded-2xl border border-slate-200 bg-white p-4"
            aria-label="頒獎名單取前幾名"
          >
            <h3 className="text-base font-bold text-slate-900">頒獎名單取前幾名</h3>
            <AwardPlacesSettings />
          </section>
          <section
            className="space-y-3 rounded-2xl border border-slate-200 bg-white p-4"
            aria-label="田賽記錄表規則"
          >
            <h3 className="text-base font-bold text-slate-900">田賽記錄表規則</h3>
            <FieldRuleSettings />
          </section>
          <section className="space-y-3 rounded-2xl border border-slate-200 bg-white p-4" aria-label="大會紀錄">
            <h3 className="text-base font-bold text-slate-900">大會紀錄</h3>
            <MeetRecordSettings />
          </section>
          {token && <RecordPasswordCard token={token} />}
          {token && <ClearResultsCard token={token} />}
        </div>
      );
  }
}
