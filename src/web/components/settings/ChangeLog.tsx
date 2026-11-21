// 異動紀錄：誰、什麼時候、改了什麼（存檔、公布成績、匯入名單、抽籤、還原版本、清除成績…）
// 管理者密碼只有一組，所以「誰」是身分（管理者／紀錄組／某一組）加上這台裝置自己取的名稱。
// 資料在 D1 的 change_log（每個專案保留最新約 500 筆）；文字說明在 src/shared/changeLog.ts。
import { useState } from 'react';
import {
  actorLabel,
  describeDetails,
  describeHeadline,
  MAX_DEVICE_NAME,
  UNNAMED_DEVICE,
  type ChangeLogItem,
} from '@shared/changeLog';
import { prepGroupsOf } from '@shared/prepTodos';
import { formatDateWeekday } from '@shared/time';
import { ApiError, fetchChanges, readDeviceName, saveDeviceName } from '../../services/api';
import { useProject } from '../../stores/project';
import { useSession } from '../../stores/session';
import { Button } from '../../ui/Button';
import { TextField } from '../../ui/Field';
import { toast } from '../../ui/Toast';

const errorText = (err: unknown) => (err instanceof ApiError ? err.message : '讀取失敗，請稍後再試');
const pad = (n: number) => String(n).padStart(2, '0');
const clockOf = (at: number) => {
  const d = new Date(at);
  return `${pad(d.getHours())}:${pad(d.getMinutes())}`;
};

/** 這台裝置的名稱：存在這台裝置（localStorage），之後的修改都會帶上 */
function DeviceName() {
  const [saved, setSaved] = useState(() => readDeviceName());
  const [value, setValue] = useState(saved ?? '');
  const dirty = value.trim() !== (saved ?? '');
  const save = () => {
    const name = saveDeviceName(value);
    setSaved(name);
    setValue(name ?? '');
    toast(name ? `這台裝置叫「${name}」` : `已清除裝置名稱（紀錄上會顯示「${UNNAMED_DEVICE}」）`, 'success');
  };
  return (
    <div className="space-y-2 rounded-xl border border-slate-200 bg-slate-50 p-3">
      <div className="flex items-end gap-2">
        <TextField
          className="min-w-0 flex-1"
          label="這台裝置的名稱"
          value={value}
          maxLength={MAX_DEVICE_NAME}
          placeholder="例如：體育組長的手機"
          data-testid="device-name"
          onChange={(e) => setValue(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Enter' && dirty) save();
          }}
        />
        <Button onClick={save} disabled={!dirty} data-testid="device-name-save">
          儲存
        </Button>
      </div>
      <p className="text-xs text-slate-600">
        管理者密碼大家共用，所以紀錄只分得出「管理者」和是哪一台裝置。替這台裝置取個名字，別人看紀錄就知道是誰改的；
        沒取名會顯示「{UNNAMED_DEVICE}」。名稱只存在這台裝置的瀏覽器裡。
      </p>
    </div>
  );
}

export function ChangeLog() {
  const projectId = useSession((s) => s.projectId);
  const token = useSession((s) => s.adminToken);
  const settings = useProject((s) => s.settings);
  const [items, setItems] = useState<ChangeLogItem[] | null>(null);
  const [next, setNext] = useState<number | null>(null);
  const [loading, setLoading] = useState(false);

  const load = async (more: boolean) => {
    setLoading(true);
    try {
      const page = await fetchChanges(projectId, token, more ? next : null);
      setItems((old) => (more && old ? [...old, ...page.changes] : page.changes));
      setNext(page.next);
    } catch (err) {
      toast(errorText(err), 'error');
    } finally {
      setLoading(false);
    }
  };

  if (items === null) {
    return (
      <div className="space-y-3">
        <p className="text-sm text-slate-600">
          誰、什麼時候改了什麼：存檔（改了哪幾筆賽程、哪些欄位）、公布成績、匯入名單、抽籤、還原版本、清除成績都會記下來。
        </p>
        <DeviceName />
        <Button onClick={() => void load(false)} disabled={loading} data-testid="change-log-load">
          {loading ? '讀取中…' : '查看異動紀錄'}
        </Button>
      </div>
    );
  }

  const groups = prepGroupsOf(settings);
  // 依日期分組（新的在前）
  const days: { day: string; list: ChangeLogItem[] }[] = [];
  for (const item of items) {
    const day = formatDateWeekday(new Date(item.at));
    const last = days[days.length - 1];
    if (last?.day === day) last.list.push(item);
    else days.push({ day, list: [item] });
  }

  return (
    <div className="space-y-3">
      <DeviceName />
      <div className="flex items-center justify-between gap-2">
        <h4 className="text-sm font-bold text-slate-700">最近的異動（新的在上面）</h4>
        <Button size="sm" variant="ghost" onClick={() => void load(false)} disabled={loading}>
          重新整理
        </Button>
      </div>
      {items.length === 0 && <p className="text-sm text-slate-500">還沒有異動紀錄，下次存檔後就會出現。</p>}
      <div className="space-y-3" data-testid="change-log-list">
        {days.map(({ day, list }) => (
          <section key={day} className="space-y-1">
            <h5 className="text-xs font-bold text-slate-500">{day}</h5>
            <ul className="divide-y divide-slate-100">
              {list.map((item) => {
                const details = describeDetails(item.summary);
                return (
                  <li key={item.id} className="py-2" data-testid="change-log-item">
                    <p className="text-sm break-words text-slate-900">
                      <span className="mr-2 font-semibold tabular-nums">{clockOf(item.at)}</span>
                      {describeHeadline(item.summary)}
                    </p>
                    <p className="text-xs text-slate-500">
                      {actorLabel(item.actor, groups)}・{item.device ?? UNNAMED_DEVICE}
                    </p>
                    {details.length > 0 && (
                      <ul className="mt-1 list-disc space-y-0.5 pl-5 text-xs break-words text-slate-700">
                        {details.map((line, i) => (
                          <li key={i}>{line}</li>
                        ))}
                      </ul>
                    )}
                  </li>
                );
              })}
            </ul>
          </section>
        ))}
      </div>
      {next !== null && (
        <Button size="sm" variant="ghost" onClick={() => void load(true)} disabled={loading} data-testid="change-log-more">
          {loading ? '讀取中…' : '載入更多'}
        </Button>
      )}
      <p className="text-xs text-slate-500">每個運動會保留最新約 500 筆。</p>
    </div>
  );
}
