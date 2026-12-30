// 電腦版頂部列：標題、同步狀態、換畫面（時間表／年級賽程）、檢視身分（下拉）、後台、設定、公告；少用的工具收在「更多」
import { CalendarRange, Download, Eye, FileSpreadsheet, GraduationCap, LayoutGrid, MapPin, Megaphone, Settings, Table, Upload } from 'lucide-react';
import { useState, type ReactNode } from 'react';
import { useNavigate } from 'react-router';
import type { Role } from '@shared/types';
import { AdminEntry } from '../../components/common/AdminEntry';
import { DigitalClock } from '../../components/common/DigitalClock';
import { SyncBadge } from '../../components/common/SyncBadge';
import { VenueManager } from '../../components/manage/VenueManager';
import { SettingsPanel } from '../../components/settings/SettingsPanel';
import { exportBackup, onImportFileChange } from '../../features/backup';
import { AnnouncementManager } from '../../features/announcements/AnnouncementManager';
import { CustomExportPanel } from '../../features/customExport/CustomExportPanel';
import { RundownPanel } from '../../features/Rundown';
import { useCanEdit } from '../../hooks/useCanEdit';
import { DEFAULT_APP_TITLE, useMeetName } from '../../hooks/useMeetName';
import { useSession } from '../../stores/session';
import { cn } from '../../ui/cn';
import { Modal } from '../../ui/Modal';
import { MoreMenu, type MoreMenuItem } from '../../ui/MoreMenu';
import { useVisibility } from '../../hooks/useVisibility';
import { useGradeView, type DesktopView } from '../../features/gradeSchedule/useGradeView';

const VIEWS: { id: DesktopView; label: string; icon: ReactNode }[] = [
  { id: 'grid', label: '時間表', icon: <LayoutGrid className="size-3.5" /> },
  { id: 'grade', label: '年級賽程', icon: <GraduationCap className="size-3.5" /> },
];

const ROLES: { id: Role; label: string }[] = [
  { id: 'admin', label: '管理者' },
  { id: 'staff', label: '工作人員' },
  { id: 'teacher', label: '導師' },
];

const toolBtn = 'flex min-h-9 items-center gap-1.5 px-2.5 py-1.5 rounded-xl border text-xs font-bold transition-colors';
/** 工具按鈕一律白底：紫色只留給「後台」 */
const plainBtn = 'bg-white hover:bg-slate-100 text-slate-700 border-slate-300';

export function DesktopHeader() {
  const role = useSession((s) => s.role);
  const show = useVisibility();
  const setRole = useSession((s) => s.setRole);
  const clearFilter = useSession((s) => s.clearFilter);
  const canEdit = useCanEdit();
  const navigate = useNavigate();
  // 管理者視角要先登入：還沒登入（也沒有正在確認的密碼）就到後台登入頁
  const adminReady = useSession((s) => s.sync.adminVerified || s.sync.adminChecking);
  const [dialog, setDialog] = useState<'settings' | 'venues' | 'rundown' | 'export' | 'announce' | null>(null);
  const [importInput, setImportInput] = useState<HTMLInputElement | null>(null);
  const view = useGradeView((s) => s.desktopView);
  const setView = useGradeView((s) => s.setDesktopView);
  const meetName = useMeetName();
  const title = meetName || DEFAULT_APP_TITLE;

  const changeRole = (next: Role) => {
    if (next === role) return;
    if (next === 'admin' && !adminReady) {
      navigate('/admin?as=admin');
      return;
    }
    setRole(next);
    clearFilter(); // 與舊版相同：切換視角時清除篩選
  };

  // 少用的工具：收進「更多」，每一項都有文字
  const more: MoreMenuItem[] = [];
  if (canEdit) {
    more.push({ id: 'venues', label: '管理場地', title: '新增、刪除或修改場地、檢錄地點與地圖', icon: <MapPin className="size-4" />, onSelect: () => setDialog('venues') });
    more.push({ id: 'export', label: '自訂匯出', title: '匯出器材清單、志工表、公差表、裁判分工表，或自己選欄位', icon: <Table className="size-4" />, onSelect: () => setDialog('export') });
  }
  if (show.rundown) {
    more.push({ id: 'rundown', label: '輸出細流表', title: '從排程細節生成公文格式細流表', icon: <FileSpreadsheet className="size-4" />, onSelect: () => setDialog('rundown') });
  }
  more.push({ id: 'json-export', label: '匯出 JSON', title: '匯出 JSON 備份檔', icon: <Download className="size-4" />, onSelect: exportBackup });
  if (canEdit) {
    more.push({ id: 'json-import', label: '匯入 JSON', title: '匯入 JSON 備份檔還原', icon: <Upload className="size-4" />, onSelect: () => importInput?.click() });
  }

  return (
    <header className="bg-white border-b border-slate-200 px-4 py-1.5 flex flex-nowrap items-center justify-between gap-2 shrink-0 z-30 shadow-sm">
      {/* 標題區：圖示、活動名稱（寬螢幕 ≥1280px 才顯示，太長截斷；窄的只留給螢幕報讀）、同步狀態 */}
      <div className="flex items-center gap-2 min-w-0 flex-1" data-testid="desktop-title">
        <div
          className="size-8 rounded-xl bg-blue-600 text-white flex items-center justify-center shadow-sm shrink-0"
          title={title}
          aria-hidden
        >
          <CalendarRange className="size-4.5" />
        </div>
        <h1
          className={cn(
            'sr-only',
            meetName &&
              'xl:not-sr-only xl:max-w-[22rem] xl:truncate xl:text-sm xl:font-bold xl:text-slate-800',
          )}
          title={title}
          data-testid="app-title"
        >
          {title}
        </h1>
        <SyncBadge compact onClick={() => setDialog('settings')} />
        {/* 數位時鐘：寬度 ≥1100px 才顯示（窄的時候讓位給按鈕） */}
        <span className="hidden shrink-0 min-[1100px]:block">
          <DigitalClock />
        </span>
      </div>

      {/* 畫面切換：時間表／年級賽程 */}
      <div className="flex items-center bg-slate-100 p-1 rounded-xl border border-slate-200/80 shrink-0" role="group" aria-label="切換畫面">
        {VIEWS.map((v) => (
          <button
            key={v.id}
            type="button"
            data-testid={`view-${v.id}`}
            aria-pressed={view === v.id}
            onClick={() => setView(v.id)}
            className={cn(
              'flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold transition-all',
              view === v.id ? 'bg-white text-blue-600 shadow-sm' : 'text-slate-600 hover:text-slate-900',
            )}
          >
            {v.icon}
            <span>{v.label}</span>
          </button>
        ))}
      </div>

      {/* 檢視身分：下拉選單，跟左邊「換畫面」的按鈕分得出來 */}
      <label className="flex min-h-9 shrink-0 items-center gap-1.5 text-xs font-semibold text-slate-500" title="用誰的角度看賽程（管理者要先登入）">
        <Eye className="size-3.5" aria-hidden />
        檢視
        <select
          data-testid="role-select"
          value={role}
          onChange={(e) => changeRole(e.target.value as Role)}
          className="min-h-9 rounded-xl border border-slate-300 bg-white px-2 text-sm font-bold text-slate-800"
        >
          {ROLES.map((r) => (
            <option key={r.id} value={r.id}>
              {r.id === 'admin' && !adminReady ? '管理者（要登入）' : r.label}
            </option>
          ))}
        </select>
      </label>

      <div className="flex items-center gap-1.5 shrink-0">
        <AdminEntry />
        <button
          type="button"
          onClick={() => setDialog('settings')}
          title="設定：雲端同步狀態、顯示設定"
          aria-label="設定"
          className={cn(toolBtn, plainBtn)}
        >
          <Settings className="size-3.5" />
          <span>設定</span>
        </button>
        {canEdit && (
          <button
            type="button"
            onClick={() => setDialog('announce')}
            title="發布公告：所有人畫面上方的跑馬燈"
            aria-label="公告"
            className={cn(toolBtn, plainBtn)}
          >
            <Megaphone className="size-3.5" />
            <span>公告</span>
          </button>
        )}
        <MoreMenu items={more} className={cn(toolBtn, plainBtn)} />
        {canEdit && (
          <input ref={setImportInput} type="file" accept=".json,application/json" hidden data-testid="import-json-input" onChange={onImportFileChange} />
        )}
      </div>

      <Modal open={dialog === 'settings'} onClose={() => setDialog(null)} title="設定" width="lg">
        <SettingsPanel />
      </Modal>
      <Modal open={dialog === 'rundown' && show.rundown} onClose={() => setDialog(null)} title="賽務工作細流表" width="2xl">
        <RundownPanel />
      </Modal>
      <Modal open={dialog === 'export' && canEdit} onClose={() => setDialog(null)} title="自訂匯出" width="2xl">
        <CustomExportPanel />
      </Modal>
      <Modal open={dialog === 'announce' && canEdit} onClose={() => setDialog(null)} title="公告（跑馬燈）" width="lg">
        <AnnouncementManager />
      </Modal>
      <Modal open={dialog === 'venues' && canEdit} onClose={() => setDialog(null)} title="管理場地" width="lg">
        <VenueManager />
      </Modal>
    </header>
  );
}
