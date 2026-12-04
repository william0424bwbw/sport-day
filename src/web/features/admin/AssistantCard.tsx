// 後台「系統 → AI 小助手」（限管理者，使用者 11/29 想法、12/4 開始做）：打字說要改什麼 → 列出要改的設定（前後對照）→ 按「確定修改」才存。
// 只能改 shared/assistant.ts 列出的顯示設定；存檔走一般流程（有版本紀錄可還原），改完也可以按「復原」改回來。
import { ASSISTANT_SETTINGS, changeLines, type AssistantChange, type AssistantProposal } from '@shared/assistant';
import type { ProjectSettings } from '@shared/types';
import { Check, RotateCcw, Send, Sparkles } from 'lucide-react';
import { useState } from 'react';
import { askAssistant } from '../../services/api';
import { useProject } from '../../stores/project';
import { useSession } from '../../stores/session';
import { Button } from '../../ui/Button';

const EXAMPLES = ['導師看得到器材', '學生姓名改成顯示全名', '大會名稱改成大灣國小109周年校慶運動會'];

/** null（清掉）→ undefined：存檔時這個設定就不見，回到預設 */
const toSettingsPatch = (patch: Record<string, unknown>) =>
  Object.fromEntries(Object.entries(patch).map(([k, v]) => [k, v === null ? undefined : v])) as Partial<ProjectSettings>;

function ChangeRow({ c }: { c: AssistantChange }) {
  return (
    <li className="rounded-xl border border-violet-200 bg-violet-50 px-3 py-2 text-sm" data-testid="assistant-change" data-key={c.key}>
      {changeLines(c).map(([label, before, after]) => (
        <div key={label} className="flex flex-wrap items-baseline gap-x-2">
          <span className="font-semibold text-slate-900">{label}</span>
          <span className="break-all text-slate-600">
            <span className="line-through decoration-slate-400">{before}</span>
            <span className="mx-1.5 text-violet-600">→</span>
            <b className="text-slate-900">{after}</b>
          </span>
        </div>
      ))}
    </li>
  );
}

export function AssistantCard({ token }: { token: string }) {
  const projectId = useSession((s) => s.projectId);
  const [message, setMessage] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [proposal, setProposal] = useState<AssistantProposal | null>(null);
  /** 剛剛套用的修改（可以復原） */
  const [applied, setApplied] = useState<AssistantChange[] | null>(null);

  const ask = async () => {
    if (!message.trim() || busy) return;
    setBusy(true);
    setError(null);
    setProposal(null);
    setApplied(null);
    try {
      setProposal(await askAssistant(projectId, token, message.trim()));
    } catch (err) {
      setError(err instanceof Error ? err.message : '小助手沒有回應，請再試一次');
    } finally {
      setBusy(false);
    }
  };

  const apply = () => {
    if (!proposal?.changes.length) return;
    useProject.getState().updateSettings(toSettingsPatch(proposal.patch));
    setApplied(proposal.changes);
    setProposal(null);
    setMessage('');
  };

  const undo = () => {
    if (!applied) return;
    useProject.getState().updateSettings(toSettingsPatch(Object.fromEntries(applied.map((c) => [c.key, c.before]))));
    setApplied(null);
  };

  return (
    <section className="space-y-3 rounded-2xl border border-violet-200 bg-white p-4" aria-label="AI 小助手" data-testid="assistant-card">
      <div className="flex flex-wrap items-center gap-2">
        <Sparkles className="size-5 shrink-0 text-violet-600" aria-hidden />
        <h3 className="text-base font-bold text-slate-900">AI 小助手</h3>
        <span className="text-sm text-slate-500">打字說要改什麼，確認後才會改</span>
      </div>
      <p className="text-xs text-slate-500">
        現在可以改：{ASSISTANT_SETTINGS.map((s) => s.label).join('、')}。賽程、名單、成績和版面樣式不會動；改錯可以按「復原」，或到「版本紀錄」還原。
      </p>

      <form
        className="flex flex-col gap-2 sm:flex-row"
        onSubmit={(e) => {
          e.preventDefault();
          void ask();
        }}
      >
        <input
          className="min-h-11 flex-1 rounded-xl border border-slate-300 px-3 text-base focus:border-violet-500 focus:outline-none"
          placeholder={`例如：${EXAMPLES[0]}`}
          value={message}
          maxLength={500}
          onChange={(e) => setMessage(e.target.value)}
          data-testid="assistant-input"
        />
        <Button type="submit" variant="primary" icon={<Send className="size-4" />} disabled={busy || !message.trim()} data-testid="assistant-ask">
          {busy ? '想一下…' : '問小助手'}
        </Button>
      </form>
      {!proposal && !applied && !busy && (
        <div className="flex flex-wrap gap-1.5">
          {EXAMPLES.map((ex) => (
            <button key={ex} type="button" className="rounded-full bg-slate-100 px-2.5 py-1 text-xs text-slate-600 hover:bg-slate-200" onClick={() => setMessage(ex)}>
              {ex}
            </button>
          ))}
        </div>
      )}

      {error && (
        <p className="rounded-lg border border-rose-200 bg-rose-50 px-3 py-2 text-sm text-rose-800" role="alert" data-testid="assistant-error">
          {error}
        </p>
      )}

      {proposal && (
        <div className="space-y-2" data-testid="assistant-proposal">
          {proposal.reply && <p className="text-sm text-slate-800" data-testid="assistant-reply">{proposal.reply}</p>}
          {proposal.changes.length > 0 ? (
            <>
              <ul className="space-y-1.5">
                {proposal.changes.map((c) => (
                  <ChangeRow key={c.key} c={c} />
                ))}
              </ul>
              <div className="flex gap-2">
                <Button variant="success" icon={<Check className="size-4" />} onClick={apply} data-testid="assistant-apply">
                  確定修改
                </Button>
                <Button variant="ghost" onClick={() => setProposal(null)}>
                  不要改
                </Button>
              </div>
            </>
          ) : (
            <p className="text-xs text-slate-500">這次沒有要改的設定。</p>
          )}
        </div>
      )}

      {applied && (
        <div className="flex flex-wrap items-center gap-2 rounded-xl bg-emerald-50 px-3 py-2 text-sm text-emerald-900" data-testid="assistant-applied">
          <Check className="size-4" aria-hidden />
          <span>已修改：{applied.map((c) => c.label).join('、')}</span>
          <Button size="sm" icon={<RotateCcw className="size-3.5" />} onClick={undo} className="ml-auto" data-testid="assistant-undo">
            復原
          </Button>
        </div>
      )}
    </section>
  );
}
