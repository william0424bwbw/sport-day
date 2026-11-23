// 決賽排道規則（settings.finalLaneRule.order）：「第 N 名 → 第 _ 道」一行一個名次，管理者可以臨時改。
// 檢查：每一道只能用一次、道次 1～12；改好按「儲存規則」才存進設定（見 shared/laneRule.ts）。
import { Minus, Plus, RotateCcw, Save } from 'lucide-react';
import { useState } from 'react';
import { DEFAULT_LANE_ORDER, laneOrderError, MAX_RULE_LANES } from '@shared/laneRule';
import { Button } from '../../ui/Button';
import { cn } from '../../ui/cn';

export interface LaneRuleEditorProps {
  order: number[];
  /** 選單列到第幾道（抽籤分組設定的每組道數，至少 6） */
  maxLane: number;
  onSave: (order: number[]) => void;
}

export function LaneRuleEditor({ order, maxLane, onSave }: LaneRuleEditorProps) {
  const [draft, setDraft] = useState(order);
  const [synced, setSynced] = useState(order);
  if (synced.join() !== order.join()) {
    setSynced(order);
    setDraft(order);
  }
  const error = laneOrderError(draft);
  const changed = draft.join() !== order.join();
  const lanes = Math.min(MAX_RULE_LANES, Math.max(maxLane, ...draft));
  const used = new Map<number, number>();
  for (const v of draft) used.set(v, (used.get(v) ?? 0) + 1);

  const setAt = (i: number, lane: number) => setDraft((d) => d.map((v, k) => (k === i ? lane : v)));
  const addRank = () => {
    const free = Array.from({ length: MAX_RULE_LANES }, (_, i) => i + 1).find((l) => !draft.includes(l));
    if (free !== undefined) setDraft((d) => [...d, free]);
  };

  return (
    <div className="space-y-2" data-testid="lane-rule-editor">
      <ol className="grid gap-1.5 sm:grid-cols-2">
        {draft.map((lane, i) => (
          <li key={i} className="flex items-center gap-2 text-sm text-slate-700">
            <span className="w-14 font-semibold">第 {i + 1} 名</span>
            <span aria-hidden>→</span>
            <label className="flex items-center gap-1">
              第
              <select
                value={lane}
                onChange={(e) => setAt(i, Number(e.target.value))}
                aria-label={`第 ${i + 1} 名排第幾道`}
                data-testid={`lane-rule-${i + 1}`}
                className={cn(
                  'min-h-9 rounded-lg border bg-white px-1.5 text-base font-bold tabular-nums sm:text-sm',
                  (used.get(lane) ?? 0) > 1 ? 'border-red-400 bg-red-50 text-red-800' : 'border-slate-300 text-slate-900',
                )}
              >
                {Array.from({ length: lanes }, (_, k) => k + 1).map((l) => (
                  <option key={l} value={l}>
                    {l}
                  </option>
                ))}
              </select>
              道
            </label>
          </li>
        ))}
      </ol>
      {error && (
        <p className="text-sm font-semibold text-red-700" role="alert" data-testid="lane-rule-error">
          {error}
        </p>
      )}
      <div className="flex flex-wrap gap-2">
        <Button size="sm" icon={<Plus className="size-3.5" />} onClick={addRank} disabled={draft.length >= MAX_RULE_LANES}>
          加一個名次
        </Button>
        <Button size="sm" icon={<Minus className="size-3.5" />} onClick={() => setDraft((d) => d.slice(0, -1))} disabled={draft.length <= 1}>
          刪掉最後一個
        </Button>
        <Button size="sm" variant="ghost" icon={<RotateCcw className="size-3.5" />} onClick={() => setDraft([...DEFAULT_LANE_ORDER])}>
          改回預設（3、4、2、5、6、1）
        </Button>
        <Button
          size="sm"
          variant="primary"
          icon={<Save className="size-3.5" />}
          onClick={() => onSave(draft)}
          disabled={!changed || error !== null}
          data-testid="lane-rule-save"
        >
          儲存規則
        </Button>
      </div>
    </div>
  );
}
