// P11 司儀稿：每一天可以有好幾位主持人，各寫各的稿（致詞流程、誰要致詞、臨時要講的話），可以新增、改名、刪除。
// 存在設定 settings.awardScripts（比賽日 id → [{ id, name, text }]；舊資料是一段文字，讀成一位「主持人」）。
// 負責「頒獎・司令台」的組別、管理者可以改（離開欄位就存），其他人只能看。
// 這台裝置上次看哪一位主持人記在 localStorage，主持人用自己的平板打開就直接是自己的稿。
import { useMemo, useState } from 'react';
import { ChevronDown, Plus, ScrollText, Trash2 } from 'lucide-react';
import {
  AWARD_HOST_NAME_MAX,
  AWARD_HOSTS_PER_DAY,
  AWARD_SCRIPT_MAX,
  DEFAULT_HOST_NAME,
  LEGACY_HOST_ID,
  awardScriptsOf,
  newHostId,
  type HostScript,
} from '@shared/awardProgress';
import { useProject } from '../../stores/project';
import { saveSettings } from '../../stores/staff';
import { confirmDialog } from '../../ui/ConfirmDialog';
import { cn } from '../../ui/cn';

const pickedKey = (dayKey: string) => `sport-day:script-host:${dayKey}`;
function readPicked(dayKey: string): string | null {
  try {
    return localStorage.getItem(pickedKey(dayKey));
  } catch {
    return null;
  }
}
function writePicked(dayKey: string, id: string) {
  try {
    localStorage.setItem(pickedKey(dayKey), id);
  } catch {
    /* 無痕模式等存不了就算了 */
  }
}

/** 讀最新的設定改這一天的主持人清單再存（避免蓋掉別台剛改的） */
function updateHosts(dayKey: string, change: (hosts: HostScript[]) => HostScript[]) {
  const all = awardScriptsOf(useProject.getState().settings);
  const current = all[dayKey]?.length ? all[dayKey] : [{ id: LEGACY_HOST_ID, name: DEFAULT_HOST_NAME, text: '' }];
  const nextHosts = change(current);
  const next: Record<string, HostScript[]> = { ...all };
  if (nextHosts.length) next[dayKey] = nextHosts;
  else delete next[dayKey];
  void saveSettings({ awardScripts: Object.keys(next).length ? next : undefined });
}

export function ScriptBox({ dayKey, dayLabel, editable }: { dayKey: string; dayLabel: string; editable: boolean }) {
  const raw = useProject((s) => s.settings?.awardScripts);
  const saved = useMemo(() => awardScriptsOf({ awardScripts: raw })[dayKey], [raw, dayKey]);
  const [picked, setPicked] = useState<string | null>(() => readPicked(dayKey));
  // 還沒有人寫過：可以編輯的人先看到一位空白的「主持人」
  const hosts: HostScript[] = saved?.length ? saved : editable ? [{ id: LEGACY_HOST_ID, name: DEFAULT_HOST_NAME, text: '' }] : [];
  const shownHosts = editable ? hosts : hosts.filter((h) => h.text.trim());
  if (!shownHosts.length) return null;
  const active = shownHosts.find((h) => h.id === picked) ?? shownHosts[0];
  const written = hosts.filter((h) => h.text.trim()).length;
  const pick = (id: string) => {
    setPicked(id);
    writePicked(dayKey, id);
  };

  const saveText = (value: string) => {
    const v = value.trim();
    if (v === active.text.trim()) return;
    updateHosts(dayKey, (list) => list.map((h) => (h.id === active.id ? { ...h, text: v } : h)));
  };
  const saveName = (value: string) => {
    const v = value.trim().slice(0, AWARD_HOST_NAME_MAX);
    if (v === active.name) return;
    updateHosts(dayKey, (list) => list.map((h) => (h.id === active.id ? { ...h, name: v } : h)));
  };
  const addHost = () => {
    const id = newHostId(hosts);
    updateHosts(dayKey, (list) => [...list, { id, name: `主持人 ${list.length + 1}`, text: '' }]);
    pick(id);
  };
  const removeHost = async () => {
    const ok = await confirmDialog({
      title: `刪除「${active.name || DEFAULT_HOST_NAME}」的司儀稿？`,
      message: active.text.trim() ? '這位主持人寫的稿會一起刪掉（後台 → 系統 → 版本紀錄可以還原）。' : '這位主持人還沒寫稿。',
      confirmText: '刪除',
      danger: true,
    });
    if (!ok) return;
    updateHosts(dayKey, (list) => list.filter((h) => h.id !== active.id));
  };

  return (
    <details className="group rounded-2xl border border-sky-200 bg-sky-50" data-testid="ceremony-script" open={!editable || undefined}>
      <summary className="flex min-h-12 cursor-pointer list-none items-center gap-2 px-3 font-bold text-sky-950 [&::-webkit-details-marker]:hidden">
        <ScrollText className="size-5 shrink-0 text-sky-600" aria-hidden />
        <span className="min-w-0 flex-1">司儀稿・{dayLabel}</span>
        <span className="text-xs font-semibold text-sky-700">
          {written ? `${hosts.length} 位主持人` : '還沒寫'}
        </span>
        <ChevronDown className="size-4 shrink-0 text-sky-500 transition-transform group-open:rotate-180" aria-hidden />
      </summary>
      <div className="space-y-2 border-t border-sky-100 px-3 py-2">
        <div className="flex flex-wrap items-center gap-1.5" role="tablist" aria-label="主持人">
          {shownHosts.map((h) => (
            <button
              key={h.id}
              type="button"
              role="tab"
              aria-selected={h.id === active.id}
              onClick={() => pick(h.id)}
              className={cn(
                'min-h-10 rounded-full border px-3 text-sm font-bold',
                h.id === active.id ? 'border-sky-600 bg-sky-600 text-white' : 'border-sky-200 bg-white text-sky-900 hover:bg-sky-100',
              )}
              data-testid="ceremony-script-host"
            >
              {h.name || DEFAULT_HOST_NAME}
              {editable && !h.text.trim() && <span className="ml-1 text-xs font-semibold opacity-75">（空白）</span>}
            </button>
          ))}
          {editable && hosts.length < AWARD_HOSTS_PER_DAY && (
            <button
              type="button"
              onClick={addHost}
              className="inline-flex min-h-10 items-center gap-1 rounded-full border border-dashed border-sky-400 px-3 text-sm font-bold text-sky-700 hover:bg-sky-100"
              data-testid="ceremony-script-add"
            >
              <Plus className="size-4" aria-hidden />
              新增主持人
            </button>
          )}
        </div>
        {editable ? (
          <>
            <div className="flex items-center gap-2">
              <label className="flex min-w-0 flex-1 items-center gap-2 text-sm font-semibold text-sky-900">
                名稱
                <input
                  key={`${active.id}:${active.name}`}
                  defaultValue={active.name}
                  maxLength={AWARD_HOST_NAME_MAX}
                  placeholder="例如：王老師、上午場"
                  onBlur={(e) => saveName(e.target.value)}
                  onKeyDown={(e) => e.key === 'Enter' && e.currentTarget.blur()}
                  className="min-h-10 min-w-0 flex-1 rounded-lg border border-sky-200 bg-white px-2 text-base"
                  data-testid="ceremony-script-name"
                />
              </label>
              {(hosts.length > 1 || active.text.trim()) && (
                <button
                  type="button"
                  onClick={() => void removeHost()}
                  className="inline-flex min-h-10 items-center gap-1 rounded-lg px-2 text-sm font-semibold text-rose-700 hover:bg-rose-50"
                  data-testid="ceremony-script-remove"
                >
                  <Trash2 className="size-4" aria-hidden />
                  刪除
                </button>
              )}
            </div>
            <textarea
              key={`${active.id}:${active.text}`}
              defaultValue={active.text}
              maxLength={AWARD_SCRIPT_MAX}
              rows={10}
              placeholder={'例如：\n1. 主持人開場\n2. 請校長致詞（約 3 分鐘）\n3. 頒發一年級獎項，頒獎人：家長會長\n4. 臨時提醒：…'}
              onBlur={(e) => saveText(e.target.value)}
              className="block w-full resize-y rounded-lg border border-sky-200 bg-white px-2 py-1.5 text-base leading-relaxed"
              data-testid="ceremony-script-input"
            />
            <p className="text-xs text-sky-800">每位主持人寫自己的稿；離開輸入框就會存，所有打開這一頁的平板都看得到。這台平板會記住上次選的主持人。</p>
          </>
        ) : (
          <p className="text-base leading-relaxed whitespace-pre-wrap text-slate-900">{active.text}</p>
        )}
      </div>
    </details>
  );
}
