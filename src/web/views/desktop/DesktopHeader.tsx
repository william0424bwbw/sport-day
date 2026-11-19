// 電腦版頂部列：標題、同步狀態、角色切換、雲端同步／場地管理／細流表／JSON 匯出匯入
import { CalendarRange, ClipboardList, GraduationCap, LayoutGrid, Cloud, Download, Eye, FileSpreadsheet, MapPin, Megaphone, SlidersHorizontal, Table, Upload, LayoutDashboard } from 'lucide-react';
import { useRef, useState, type ReactNode } from 'react';
import { Link } from 'react-router';
import type { Role } from '@shared/types';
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
import { useVisibility } from '../../hooks/useVisibility';
import { useGradeView, type DesktopView } from '../../features/gradeSchedule/useGradeView';

const VIEWS: { id: DesktopView; label: string; icon: ReactNode }[] = [
  { id: 'grid', label: '時間表', icon: <LayoutGrid className="size-3.5" /> },
  { id: 'grade', label: '年級賽程', icon: <GraduationCap className="size-3.5" /> },
];

const ROLES: { id: Role; label: string; hint: string; icon: ReactNode }[] = [
  { id: 'admin', label: '管理者', hint: '（編輯）', icon: <SlidersHorizontal className="size-3.5" /> },
  { id: 'staff', label: '工作人員', hint: '（完整細節）', icon: <ClipboardList className="size-3.5" /> },
  { id: 'teacher', label: '導師', hint: '（精簡視角）', icon: <Eye className="size-3.5" /> },
];

const toolBtn = 'flex items-center gap-1.5 px-2.5 py-1.5 rounded-xl border text-xs font-bold transition-colors';

export function DesktopHeader() {
  const role = useSession((s) => s.role);
  const show = useVisibility();
  const setRole = useSession((s) => s.setRole);
  const clearFilter = useSession((s) => s.clearFilter);
  const canEdit = useCanEdit();
  const [dialog, setDialog] = useState<'settings' | 'venues' | 'rundown' | 'export' | 'announce' | null>(null);
  const importRef = useRef<HTMLInputElement>(null);
  const view = useGradeView((s) => s.desktopView);
  const setView = useGradeView((s) => s.setDesktopView);
  const meetName = useMeetName();
  const title = meetName || DEFAULT_APP_TITLE;

  return (
    <header className="bg-white border-b border-slate-200 px-4 py-1.5 flex flex-nowrap items-center justify-between gap-2 shrink-0 z-30 shadow-sm">
      {/* 標題區：圖示、活動名稱（寬螢幕 ≥1280px 才顯示，太長截斷；窄的只留給螢幕報讀）、同步狀態。
          工具按鈕（雲端同步、管理場地、細流表、自訂匯出）在 1536px 以下只顯示圖示，讓出空間給活動名稱 */}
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

      {/* 角色視角切換 */}
      <div className="flex items-center bg-slate-100 p-1 rounded-xl border border-slate-200/80 shrink-0" role="group" aria-label="切換視角">
        {ROLES.map((r) => (
          <button
            key={r.id}
            type="button"
            data-testid={`role-${r.id}`}
            aria-pressed={role === r.id}
            onClick={() => {
              if (role === r.id) return;
              setRole(r.id);
              clearFilter(); // 與舊版相同：切換視角時清除篩選
            }}
            className={cn(
              'flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold transition-all',
              role === r.id ? 'bg-white text-blue-600 shadow-sm' : 'text-slate-600 hover:text-slate-900',
            )}
          >
            {r.icon}
            <span>
              {r.label}
              <span className="hidden 2xl:inline">{r.hint}</span>
            </span>
          </button>
        ))}
      </div>

      <div className="flex items-center gap-1.5 shrink-0">
        <button
          type="button"
          onClick={() => setDialog('settings')}
          title="查看雲端同步狀態、輸入管理者密碼"
          aria-label="雲端同步"
          className={cn(toolBtn, 'bg-sky-50 hover:bg-sky-100 text-sky-700 border-sky-200')}
        >
          <Cloud className="size-3.5" />
          <span className="hidden 2xl:inline">雲端同步</span>
        </button>
        {canEdit && (
          <button
            type="button"
            onClick={() => setDialog('announce')}
            title="發布公告：所有人畫面上方的跑馬燈"
            aria-label="公告"
            className={cn(toolBtn, 'bg-amber-50 hover:bg-amber-100 text-amber-800 border-amber-200')}
          >
            <Megaphone className="size-3.5" />
            <span className="hidden xl:inline">公告</span>
          </button>
        )}
        {canEdit && (
          <Link
            to="/admin"
            title="後台：班級、選手名單、抽籤分組、成績登錄與公布、表格列印"
            aria-label="後台"
            data-testid="open-admin"
            className={cn(toolBtn, 'bg-violet-50 hover:bg-violet-100 text-violet-700 border-violet-200')}
          >
            <LayoutDashboard className="size-3.5" />
            <span className="hidden xl:inline">後台</span>
          </Link>
        )}
        {canEdit && (
          <button
            type="button"
            onClick={() => setDialog('venues')}
            title="新增、刪除或修改場地、檢錄地點與地圖"
            aria-label="管理場地"
            className={cn(toolBtn, 'bg-indigo-50 hover:bg-indigo-100 text-indigo-700 border-indigo-200')}
          >
            <MapPin className="size-3.5" />
            <span className="hidden 2xl:inline">管理場地</span>
          </button>
        )}
        {show.rundown && (
          <button
            type="button"
            onClick={() => setDialog('rundown')}
            title="從排程細節生成公文格式細流表"
            aria-label="輸出細流表"
            className={cn(toolBtn, 'bg-amber-50 hover:bg-amber-100 text-amber-800 border-amber-200')}
          >
            <FileSpreadsheet className="size-3.5" />
            <span className="hidden 2xl:inline">輸出細流表</span>
          </button>
        )}
        {canEdit && (
          <button
            type="button"
            onClick={() => setDialog('export')}
            title="匯出器材清單、志工表、公差表、裁判分工表，或自己選欄位"
            aria-label="自訂匯出"
            className={cn(toolBtn, 'bg-emerald-50 hover:bg-emerald-100 text-emerald-800 border-emerald-200')}
          >
            <Table className="size-3.5" />
            <span className="hidden 2xl:inline">自訂匯出</span>
          </button>
        )}
        <button
          type="button"
          onClick={exportBackup}
          title="匯出 JSON 備份檔"
          aria-label="匯出 JSON"
          className={cn(toolBtn, 'bg-slate-100 hover:bg-slate-200 text-slate-700 border-transparent font-semibold')}
        >
          <Download className="size-3.5" />
          <span className="hidden 2xl:inline">匯出 JSON</span>
        </button>
        {canEdit && (
          <button
            type="button"
            onClick={() => importRef.current?.click()}
            title="匯入 JSON 備份檔還原"
            aria-label="匯入 JSON"
            className={cn(toolBtn, 'bg-slate-100 hover:bg-slate-200 text-slate-700 border-transparent font-semibold')}
          >
            <Upload className="size-3.5" />
            <span className="hidden 2xl:inline">匯入 JSON</span>
          </button>
        )}
        {canEdit && (
          <input ref={importRef} type="file" accept=".json,application/json" hidden data-testid="import-json-input" onChange={onImportFileChange} />
        )}
      </div>

      <Modal open={dialog === 'settings'} onClose={() => setDialog(null)} title="雲端同步與設定" width="lg">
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
