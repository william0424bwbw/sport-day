// I6：手機版排版（今日、賽程、場地時間軸、設定、底部導覽）
// 寬度 < 1024px 使用；所有功能（含管理者功能）都要能在手機上操作（docs/mobile-ux.md）
import { CalendarClock, GraduationCap, ListOrdered, MapPin, Plus, Settings } from 'lucide-react';
import { Navigate, NavLink, Route, Routes, useLocation, useNavigate } from 'react-router';
import { DayPicker } from '../components/common/DayPicker';
import { OfflineBanner } from '../components/common/OfflineBanner';
import { SyncBadge } from '../components/common/SyncBadge';
import { AdminEntry } from '../components/common/AdminEntry';
import { AnnouncementBar } from '../features/announcements/AnnouncementBar';
import { useGradeView } from '../features/gradeSchedule/useGradeView';
import { useCanEdit } from '../hooks/useCanEdit';
import { useCurrentDay } from '../hooks/useCurrentDay';
import { useNowMin } from '../hooks/useNowMin';
import { useStartPage } from '../hooks/useStartPage';
import { useProject } from '../stores/project';
import { useSession } from '../stores/session';
import { cn } from '../ui/cn';
import { AgendaView } from '../views/mobile/AgendaView';
import { GradeView } from '../views/mobile/GradeView';
import { MobileOverlays } from '../views/mobile/MobileOverlays';
import { useMobileUi, useMobileVenue } from '../views/mobile/mobileUi';
import { SettingsView } from '../views/mobile/SettingsView';
import { NEW_EVENT_DURATION, nextFreeSlot } from '../views/mobile/slots';
import { TodayView } from '../views/mobile/TodayView';
import { PracticeBanner } from '../features/practice/PracticeBanner';
import { VenueView } from '../views/mobile/VenueView';
import { adminPath } from '../features/admin/sections';

const TABS = [
  { to: '/', label: '今日', icon: CalendarClock },
  { to: '/grade', label: '年級', icon: GraduationCap },
  { to: '/agenda', label: '賽程', icon: ListOrdered },
  { to: '/venue', label: '場地', icon: MapPin, adminOnly: true },
  { to: '/settings', label: '設定', icon: Settings },
] as const;

export function MobileApp() {
  const { pathname, search } = useLocation();
  const navigate = useNavigate();
  const canEdit = useCanEdit();
  // 「場地」分頁只給管理者（看身分，不等密碼驗證完成，重新整理時才不會被轉走）；導師、工作人員 4 個分頁
  const isAdmin = useSession((s) => s.role === 'admin');
  const tabs = TABS.filter((t) => !('adminOnly' in t) || isAdmin);
  const loaded = useProject((s) => s.loaded);
  const hasDays = useProject((s) => s.dates.length > 0);
  const onSettings = pathname === '/settings';
  // 年級賽程跨好幾天，不需要選比賽日
  const onGrade = pathname === '/grade';
  const deepView = ['results', 'champion'].includes(new URLSearchParams(search).get('view') ?? '');
  // 打開網站時先顯示哪一頁（只在首頁、沒有分享網址的 ?view= 時）
  useStartPage((grade) => {
    if (grade) navigate({ pathname: '/grade', search }, { replace: true });
  }, pathname === '/' && !deepView);
  // 管理者的「新增賽程」浮動按鈕（設定頁不需要）
  const showFab = canEdit && hasDays && !onSettings && !onGrade;

  return (
    <div className="flex min-h-dvh flex-col overflow-x-clip">
      <header className="sticky top-0 z-30 border-b border-slate-200 bg-white/95 pt-safe backdrop-blur">
        <PracticeBanner />
        <OfflineBanner />
        <div className="flex min-h-14 items-center gap-2 px-3 py-1.5">
          <div className="min-w-0 flex-1">
            {onGrade ? <span className="px-1 text-sm font-semibold text-slate-700">依年級查詢所有比賽日</span> : <DayPicker layout="chips" />}
          </div>
          <div className="flex shrink-0 items-center gap-1.5">
            <SyncBadge mini onClick={() => navigate({ pathname: '/settings', search })} />
            <AdminEntry compact />
          </div>
        </div>
        <AnnouncementBar
          variant="banner"
          onNavigate={(to) => {
            // 成績公告、總錦標是「年級」分頁的模式
            if (to === 'agenda') return navigate({ pathname: '/agenda', search });
            useGradeView.getState().setMode(to === 'grade' ? 'schedule' : to);
            navigate({ pathname: '/grade', search });
          }}
        />
      </header>

      <main
        className={cn(
          'mx-auto w-full max-w-2xl min-w-0 flex-1 px-4 pt-4',
          // 底部預留導覽列高度（+ 浮動按鈕），內容捲到底不會被遮住
          showFab ? 'pb-[calc(9.5rem+env(safe-area-inset-bottom,0px))]' : 'pb-[calc(5.5rem+env(safe-area-inset-bottom,0px))]',
        )}
      >
        {!loaded && !onSettings ? (
          <p className="py-16 text-center text-sm text-slate-500">載入賽程資料中…</p>
        ) : !hasDays && !onSettings ? (
          <NoDays />
        ) : (
          <Routes>
            {/* 分享的網址 /?view=results、/?view=champion：到「年級」的成績、總錦標 */}
            <Route index element={deepView ? <Navigate to={{ pathname: '/grade', search }} replace /> : <TodayView />} />
            <Route path="grade" element={<GradeView />} />
            <Route path="agenda" element={<AgendaView />} />
            <Route path="venue" element={isAdmin ? <VenueView /> : <Navigate to={{ pathname: '/agenda', search }} replace />} />
            <Route path="settings" element={<SettingsView />} />
            <Route path="*" element={<Navigate to={{ pathname: '/', search }} replace />} />
          </Routes>
        )}
      </main>

      {showFab && <AddEventFab />}

      <nav
        aria-label="主選單"
        className="fixed inset-x-0 bottom-0 z-30 border-t border-slate-200 bg-white/95 pb-safe backdrop-blur"
      >
        <ul className={cn('mx-auto grid max-w-2xl', tabs.length === 5 ? 'grid-cols-5' : 'grid-cols-4')} data-testid="mobile-tabs">
          {tabs.map(({ to, label, icon: Icon }) => (
            <li key={to}>
              <NavLink
                to={{ pathname: to, search }}
                end
                className={({ isActive }) =>
                  cn(
                    'flex min-h-16 flex-col items-center justify-center gap-0.5 text-xs font-semibold transition-colors',
                    isActive ? 'text-blue-700' : 'text-slate-600 active:text-slate-800',
                  )
                }
              >
                <Icon className="size-6" aria-hidden />
                {label}
              </NavLink>
            </li>
          ))}
        </ul>
      </nav>

      <MobileOverlays />
    </div>
  );
}

/** 沒有比賽日時的提示 */
function NoDays() {
  const canEdit = useCanEdit();
  const { search } = useLocation();
  return (
    <div className="rounded-2xl border border-dashed border-slate-300 bg-white p-6 text-center text-sm text-slate-500">
      <p>目前還沒有比賽日。</p>
      {canEdit && (
        <NavLink to={{ pathname: adminPath('venues'), search }} className="mt-3 inline-flex min-h-11 items-center font-semibold text-blue-700">
          到後台「場地・比賽日」新增比賽日
        </NavLink>
      )}
    </div>
  );
}

/** 新增賽程：帶入目前比賽日、目前場地、該場地下一個 10 分鐘空檔 */
function AddEventFab() {
  const { pathname } = useLocation();
  const day = useCurrentDay();
  const events = useProject((s) => s.events);
  const venues = useProject((s) => s.venues);
  const filterVenue = useSession((s) => s.filter.venueId);
  const mobileVenue = useMobileVenue();
  const openEditor = useMobileUi((s) => s.openEditor);
  const nowMin = useNowMin();

  const open = () => {
    if (!day) return;
    // 場地頁用正在看的場地；其他頁用篩選中的場地，否則第一個場地
    const venueId =
      pathname === '/venue' ? (mobileVenue?.id ?? null) : (venues.find((v) => v.id === filterVenue)?.id ?? venues[0]?.id ?? null);
    const startMin = nextFreeSlot(events, day.id, venueId, nowMin);
    openEditor({
      init: {
        dateId: day.id,
        venueIds: venueId ? [venueId] : [],
        startMin,
        endMin: startMin + NEW_EVENT_DURATION,
      },
    });
  };

  return (
    <button
      type="button"
      onClick={open}
      className="fixed right-4 bottom-[calc(5rem+env(safe-area-inset-bottom,0px))] z-30 inline-flex h-14 items-center gap-2 rounded-full bg-blue-600 pr-5 pl-4 text-base font-bold text-white shadow-lg shadow-blue-600/30 active:bg-blue-700"
    >
      <Plus className="size-6" aria-hidden />
      新增賽程
    </button>
  );
}
