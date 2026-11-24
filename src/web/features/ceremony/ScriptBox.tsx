// P11 司儀稿：每一天一份，司儀自己打字、隨時改（致詞流程、誰要致詞、臨時要講的話）。
// 存在設定 settings.awardScripts（比賽日 id → 文字）；負責「頒獎・司令台」的組別、管理者可以改（離開欄位就存），其他人只能看。
import { ChevronDown, ScrollText } from 'lucide-react';
import { AWARD_SCRIPT_MAX, awardScriptsOf } from '@shared/awardProgress';
import { useProject } from '../../stores/project';
import { saveSettings } from '../../stores/staff';

export function ScriptBox({ dayKey, dayLabel, editable }: { dayKey: string; dayLabel: string; editable: boolean }) {
  const script = useProject((s) => awardScriptsOf(s.settings)[dayKey] ?? '');
  if (!editable && !script) return null;
  const save = (value: string) => {
    const v = value.trim();
    if (v === script) return;
    const next = { ...awardScriptsOf(useProject.getState().settings) };
    if (v) next[dayKey] = v;
    else delete next[dayKey];
    void saveSettings({ awardScripts: Object.keys(next).length ? next : undefined });
  };
  return (
    <details className="group rounded-2xl border border-sky-200 bg-sky-50" data-testid="ceremony-script" open={!editable || undefined}>
      <summary className="flex min-h-12 cursor-pointer list-none items-center gap-2 px-3 font-bold text-sky-950 [&::-webkit-details-marker]:hidden">
        <ScrollText className="size-5 shrink-0 text-sky-600" aria-hidden />
        <span className="min-w-0 flex-1">司儀稿・{dayLabel}</span>
        {!script && <span className="text-xs font-semibold text-sky-700">還沒寫</span>}
        <ChevronDown className="size-4 shrink-0 text-sky-500 transition-transform group-open:rotate-180" aria-hidden />
      </summary>
      <div className="border-t border-sky-100 px-3 py-2">
        {editable ? (
          <>
            <textarea
              key={script}
              defaultValue={script}
              maxLength={AWARD_SCRIPT_MAX}
              rows={10}
              placeholder={'例如：\n1. 主持人開場\n2. 請校長致詞（約 3 分鐘）\n3. 頒發一年級獎項，頒獎人：家長會長\n4. 臨時提醒：…'}
              onBlur={(e) => save(e.target.value)}
              className="block w-full resize-y rounded-lg border border-sky-200 bg-white px-2 py-1.5 text-base leading-relaxed"
              data-testid="ceremony-script-input"
            />
            <p className="mt-1 text-xs text-sky-800">離開輸入框就會存；所有打開這一頁的平板都看得到。</p>
          </>
        ) : (
          <p className="text-base leading-relaxed whitespace-pre-wrap text-slate-900">{script}</p>
        )}
      </div>
    </details>
  );
}
