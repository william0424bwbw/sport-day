// 顯示設定：管理者勾選導師、工作人員在畫面上看得到哪些欄位（存在 settings.visibility，同步到雲端）
// 只是讓畫面精簡，不是保密：資料仍可透過 API 讀取。管理者一律看得到全部。
import { RotateCcw } from 'lucide-react';
import { HOME_VIEWS, homeViewOf, type HomeView } from '@shared/meetDate';
import { DEFAULT_VISIBILITY, VISIBILITY_FIELDS, visibilityOf, withVisibility, type ViewerRole, type VisibilityField } from '@shared/visibility';
import { useProject } from '../../stores/project';
import { useSession } from '../../stores/session';
import { Button } from '../../ui/Button';
import { confirmDialog } from '../../ui/ConfirmDialog';
import { SelectField } from '../../ui/Field';
import { toast } from '../../ui/Toast';

const ROLES: { id: ViewerRole; label: string }[] = [
  { id: 'teacher', label: '導師' },
  { id: 'staff', label: '工作人員' },
];

function CheckCell({ label, checked, disabled, onChange }: { label: string; checked: boolean; disabled?: boolean; onChange?: (v: boolean) => void }) {
  return (
    <td className="p-0 text-center">
      {/* 整格都可以點（至少 44px），方便手機操作 */}
      <label className={disabled ? 'flex min-h-11 items-center justify-center' : 'flex min-h-11 cursor-pointer items-center justify-center hover:bg-blue-50'}>
        <input
          type="checkbox"
          className="size-5 accent-blue-600 disabled:opacity-50"
          aria-label={label}
          checked={checked}
          disabled={disabled}
          onChange={(e) => onChange?.(e.target.checked)}
        />
      </label>
    </td>
  );
}

/** 打開網站先顯示哪一頁（導師、工作人員；管理者維持原本） */
function HomeViewSetting() {
  const settings = useProject((s) => s.settings);
  const value = homeViewOf(settings);
  return (
    <div className="space-y-1">
      <SelectField
        label="打開網站先顯示"
        value={value}
        onChange={(e) => useProject.getState().updateSettings({ homeView: e.target.value as HomeView })}
        data-testid="home-view-setting"
      >
        {HOME_VIEWS.map((v) => (
          <option key={v.id} value={v.id}>
            {v.label}
          </option>
        ))}
      </SelectField>
      <p className="text-sm text-slate-600">
        {HOME_VIEWS.find((v) => v.id === value)?.hint}。比賽日看比賽日名稱裡的日期（例如 12/14）；管理者維持原本。
      </p>
    </div>
  );
}

export function VisibilitySettings() {
  const settings = useProject((s) => s.settings);
  const current = { teacher: visibilityOf(settings, 'teacher'), staff: visibilityOf(settings, 'staff') };

  const toggle = (role: ViewerRole, field: VisibilityField, checked: boolean) => {
    useProject.getState().updateSettings({ visibility: withVisibility(useProject.getState().settings, role, field, checked) });
  };

  const reset = async () => {
    const ok = await confirmDialog({
      title: '恢復預設的顯示設定？',
      message: '導師看不到器材、志工與公差、細流表；工作人員看得到全部。',
      confirmText: '恢復預設',
    });
    if (!ok) return;
    useProject.getState().updateSettings({
      visibility: { teacher: { ...DEFAULT_VISIBILITY.teacher }, staff: { ...DEFAULT_VISIBILITY.staff } },
    });
    toast('已恢復預設的顯示設定', 'success');
  };

  const preview = (role: ViewerRole, label: string) => {
    // 只切換畫面身分，管理者密碼仍保留在這台裝置
    useSession.getState().setRole(role);
    toast(`正在用${label}身分預覽。要回到管理者，請到設定 → 角色切回管理者。`);
  };

  return (
    <div className="space-y-3">
      <HomeViewSetting />
      <p className="text-sm text-slate-600">勾選導師、工作人員在畫面上看得到哪些欄位。管理者一律看得到全部。這只是讓畫面精簡，不是保密。</p>
      <table className="w-full table-fixed border-collapse text-sm">
        <thead>
          <tr className="border-b border-slate-200 text-slate-500">
            <th scope="col" className="py-1.5 pr-2 text-left font-semibold">欄位</th>
            {ROLES.map((r) => (
              <th key={r.id} scope="col" className="w-20 py-1.5 text-center font-semibold">
                {r.label}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          <tr className="border-b border-slate-100 bg-slate-50">
            <th scope="row" className="py-1 pr-2 text-left font-normal text-slate-500">
              比賽時間、項目名稱
              <span className="block text-xs">一律顯示</span>
            </th>
            {ROLES.map((r) => (
              <CheckCell key={r.id} label={`${r.label}一律看得到比賽時間、項目名稱`} checked disabled />
            ))}
          </tr>
          {VISIBILITY_FIELDS.map((f) => (
            <tr key={f.id} className="border-b border-slate-100 last:border-b-0">
              <th scope="row" className="py-1 pr-2 text-left font-medium break-words text-slate-800">
                {f.label}
              </th>
              {ROLES.map((r) => (
                <CheckCell
                  key={r.id}
                  label={`${r.label}可以看到${f.label}`}
                  checked={current[r.id][f.id]}
                  onChange={(v) => toggle(r.id, f.id, v)}
                />
              ))}
            </tr>
          ))}
        </tbody>
      </table>
      <div className="flex flex-wrap gap-2">
        <Button onClick={() => preview('teacher', '導師')}>
          用導師身分預覽
        </Button>
        <Button onClick={() => preview('staff', '工作人員')}>
          用工作人員身分預覽
        </Button>
        <Button variant="ghost" icon={<RotateCcw className="size-4" aria-hidden />} onClick={() => void reset()}>
          恢復預設
        </Button>
      </div>
    </div>
  );
}
