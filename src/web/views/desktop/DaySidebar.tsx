// 左欄：比賽日清單（舊版日期樹狀目錄）＋ 聯絡窗口（有設定才顯示）；身分顯示在頂部列
import { CalendarCog } from 'lucide-react';
import { useState } from 'react';
import { DayPicker } from '../../components/common/DayPicker';
import { DayManager } from '../../components/manage/DayManager';
import { useCanEdit } from '../../hooks/useCanEdit';
import { useProject } from '../../stores/project';
import { Modal } from '../../ui/Modal';

export function DaySidebar() {
  const contact = useProject((s) => s.settings?.contact ?? '');
  const canEdit = useCanEdit();
  const [managing, setManaging] = useState(false);

  return (
    <aside data-testid="day-sidebar" className="w-56 bg-white border-r border-slate-200 flex flex-col shrink-0 z-20 min-h-0">
      <div className="px-3.5 py-3 border-b border-slate-100 flex items-center justify-between shrink-0">
        <span className="text-xs font-bold tracking-wider text-slate-400">賽程日期分類</span>
        {canEdit && (
          <button
            type="button"
            data-testid="manage-days"
            onClick={() => setManaging(true)}
            className="flex items-center gap-1 text-blue-600 hover:bg-blue-50 px-2 py-1 rounded-lg text-xs font-semibold transition-colors"
            title="新增、改名或刪除比賽日"
          >
            <CalendarCog className="size-4" />
            管理
          </button>
        )}
      </div>

      <div className="flex-1 overflow-y-auto p-2.5 min-h-0">
        <DayPicker layout="list" />
      </div>

      {contact.trim() && (
        <div className="p-3 border-t border-slate-100 bg-slate-50/80 shrink-0">
          <p className="px-1 text-xs leading-relaxed text-slate-600 break-words" data-testid="sidebar-contact">
            有問題請聯絡：<strong className="text-slate-800">{contact}</strong>
          </p>
        </div>
      )}

      <Modal open={managing && canEdit} onClose={() => setManaging(false)} title="管理比賽日" width="lg">
        <DayManager />
      </Modal>
    </aside>
  );
}
