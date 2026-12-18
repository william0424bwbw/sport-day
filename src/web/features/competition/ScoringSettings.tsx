// 積分規則：每種規則第 1、2、3…名各幾分（預設用學校積分辦法）。
// 之後每個競賽項目選一種規則，總錦標依名次自動算分。
import { Plus, RotateCcw, Trash2 } from 'lucide-react';
import { useState } from 'react';
import { DEFAULT_SCORING_RULES, parsePoints, scoringRulesOf, TIEBREAK_NOTE, type ScoringRule } from '@shared/competition';
import { newId } from '@shared/schedule';
import { useProject } from '../../stores/project';
import { Button } from '../../ui/Button';
import { confirmDialog } from '../../ui/ConfirmDialog';
import { toast } from '../../ui/Toast';

const save = (rules: ScoringRule[]) => useProject.getState().updateSettings({ scoringRules: rules });

export function ScoringSettings() {
  const settings = useProject((s) => s.settings);
  const rules = scoringRulesOf(settings);

  const update = (id: string, patch: Partial<ScoringRule>) => save(rules.map((r) => (r.id === id ? { ...r, ...patch } : r)));
  const add = () => save([...rules, { id: newId('rule'), label: '新規則', points: [3, 2, 1] }]);
  const remove = async (r: ScoringRule) => {
    if (!(await confirmDialog({ title: '刪除積分規則', message: `確定刪除「${r.label}」？`, confirmText: '刪除', danger: true }))) return;
    save(rules.filter((x) => x.id !== r.id));
  };
  const reset = async () => {
    if (!(await confirmDialog({ title: '恢復學校積分辦法', message: '會把積分規則改回：個人前六名 7-5-4-3-2-1、個人前四名 5-3-2-1（跳高、跳遠）、團體前四名 10-6-4-2。', confirmText: '恢復' }))) return;
    save(DEFAULT_SCORING_RULES);
    toast('已恢復學校積分辦法', 'success');
  };

  return (
    <div className="space-y-3" data-testid="scoring-settings">
      <p className="text-sm text-slate-600">每個名次幾分，用逗號隔開，第一個是第 1 名。「適用項目」填哪些項目用這條規則（例：跳高、跳遠）；沒填到的項目，團體用「團體項目」、個人用「個人項目（取前六名）」。</p>
      {/* key 含內容：別人改了規則或按「恢復」時，輸入框跟著更新 */}
      <ul className="space-y-2">
        {rules.map((r) => (
          <RuleRow key={`${r.id}|${r.label}|${r.points.join()}|${(r.items ?? []).join()}`} rule={r} onChange={(patch) => update(r.id, patch)} onRemove={() => remove(r)} />
        ))}
      </ul>
      <p className="rounded-xl bg-amber-50 px-3 py-2 text-sm text-amber-900">同分：{TIEBREAK_NOTE}</p>
      <div className="flex flex-wrap justify-between gap-2">
        <Button icon={<RotateCcw className="size-4" />} onClick={reset}>
          恢復學校積分辦法
        </Button>
        <Button icon={<Plus className="size-4" />} onClick={add}>
          新增規則
        </Button>
      </div>
    </div>
  );
}

function RuleRow({ rule, onChange, onRemove }: { rule: ScoringRule; onChange: (patch: Partial<ScoringRule>) => void; onRemove: () => void }) {
  // 分數先存在輸入框，離開時才檢查、存檔（打字到一半不會被改掉）
  const [pointsText, setPointsText] = useState(rule.points.join(', '));
  const [label, setLabel] = useState(rule.label);
  const [itemsText, setItemsText] = useState((rule.items ?? []).join('、'));

  const commitPoints = () => {
    const pts = parsePoints(pointsText);
    if (!pts) {
      toast('分數格式不對，請用逗號隔開數字，例如 7, 5, 4, 3, 2, 1', 'error');
      setPointsText(rule.points.join(', '));
      return;
    }
    setPointsText(pts.join(', '));
    if (pts.join() !== rule.points.join()) onChange({ points: pts });
  };
  const commitLabel = () => {
    const v = label.trim();
    if (!v) return setLabel(rule.label);
    if (v !== rule.label) onChange({ label: v });
  };

  const commitItems = () => {
    const items = [...new Set(itemsText.split(/[,，、\s]+/).map((x) => x.trim()).filter(Boolean))];
    setItemsText(items.join('、'));
    if (items.join() !== (rule.items ?? []).join()) onChange({ items: items.length ? items : undefined });
  };

  return (
    <li className="rounded-xl border border-slate-200 bg-white p-3" data-testid="scoring-rule">
      <div className="flex items-start gap-2">
        <div className="grid min-w-0 flex-1 gap-2 sm:grid-cols-[1fr_1fr]">
          <label className="text-xs font-semibold text-slate-600">
            名稱
            <input
              value={label}
              maxLength={60}
              onChange={(e) => setLabel(e.target.value)}
              onBlur={commitLabel}
              className="mt-1 block min-h-10 w-full rounded-lg border border-slate-300 px-2.5 text-sm font-normal text-slate-900"
            />
          </label>
          <label className="text-xs font-semibold text-slate-600">
            第 1 名起的分數
            <input
              value={pointsText}
              inputMode="numeric"
              onChange={(e) => setPointsText(e.target.value)}
              onBlur={commitPoints}
              onKeyDown={(e) => e.key === 'Enter' && (e.target as HTMLInputElement).blur()}
              className="mt-1 block min-h-10 w-full rounded-lg border border-slate-300 px-2.5 font-mono text-sm font-normal text-slate-900"
            />
          </label>
          <label className="text-xs font-semibold text-slate-600 sm:col-span-2">
            適用項目（用頓號隔開，可空白）
            <input
              value={itemsText}
              placeholder="例：跳高、跳遠"
              onChange={(e) => setItemsText(e.target.value)}
              onBlur={commitItems}
              onKeyDown={(e) => e.key === 'Enter' && (e.target as HTMLInputElement).blur()}
              data-testid="scoring-rule-items"
              className="mt-1 block min-h-10 w-full rounded-lg border border-slate-300 px-2.5 text-sm font-normal text-slate-900"
            />
          </label>
        </div>
        <button
          type="button"
          aria-label={`刪除「${rule.label}」`}
          onClick={onRemove}
          className="mt-5 rounded-lg p-2 text-slate-500 hover:bg-rose-50 hover:text-rose-700"
        >
          <Trash2 className="size-4" />
        </button>
      </div>
      <p className="mt-2 flex flex-wrap gap-1.5 text-xs">
        {rule.points.map((p, i) => (
          <span key={i} className="rounded-full bg-slate-100 px-2 py-0.5 font-semibold text-slate-700">
            第 {i + 1} 名 {p} 分
          </span>
        ))}
      </p>
    </li>
  );
}
