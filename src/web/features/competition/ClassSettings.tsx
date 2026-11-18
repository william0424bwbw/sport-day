// 班級設定：各年級有幾班（年級賽程選班級、選手名單、總錦標都會用到）
import { Minus, Plus } from 'lucide-react';
import { classCode, classCountsOf, GRADES, MAX_CLASSES } from '@shared/competition';
import { useProject } from '../../stores/project';

export function ClassSettings() {
  const settings = useProject((s) => s.settings);
  const counts = classCountsOf(settings);

  const setCount = (grade: number, value: number) => {
    const next = Math.max(0, Math.min(MAX_CLASSES, value));
    useProject.getState().updateSettings({ classCounts: { ...counts, [grade]: next } });
  };

  return (
    <div className="space-y-3" data-testid="class-settings">
      <p className="text-sm text-slate-600">填每個年級有幾班，班級會自動編成 601、602…（每學年開學後改一次就好）。</p>
      <ul className="divide-y divide-slate-100 rounded-xl border border-slate-200 bg-white">
        {GRADES.map((g) => {
          const n = counts[g.n];
          return (
            <li key={g.n} className="flex flex-wrap items-center gap-x-3 gap-y-2 px-3 py-2.5" data-testid={`class-count-${g.n}`}>
              <span className="w-16 shrink-0 font-bold text-slate-800">{g.label}</span>
              <div className="flex items-center gap-1">
                <button
                  type="button"
                  aria-label={`${g.label}少一班`}
                  onClick={() => setCount(g.n, n - 1)}
                  disabled={n <= 0}
                  className="flex size-10 items-center justify-center rounded-lg border border-slate-300 text-slate-700 hover:bg-slate-50 disabled:opacity-40"
                >
                  <Minus className="size-4" />
                </button>
                <input
                  type="number"
                  inputMode="numeric"
                  min={0}
                  max={MAX_CLASSES}
                  aria-label={`${g.label}班級數`}
                  value={n}
                  onChange={(e) => setCount(g.n, Number(e.target.value) || 0)}
                  className="h-10 w-14 rounded-lg border border-slate-300 text-center text-base font-bold tabular-nums"
                />
                <button
                  type="button"
                  aria-label={`${g.label}多一班`}
                  onClick={() => setCount(g.n, n + 1)}
                  disabled={n >= MAX_CLASSES}
                  className="flex size-10 items-center justify-center rounded-lg border border-slate-300 text-slate-700 hover:bg-slate-50 disabled:opacity-40"
                >
                  <Plus className="size-4" />
                </button>
                <span className="ml-1 text-sm text-slate-500">班</span>
              </div>
              <span className="min-w-0 flex-1 text-xs text-slate-500">
                {n > 0 ? `${classCode(g.n, 1)}～${classCode(g.n, n)}` : '還沒設定'}
              </span>
            </li>
          );
        })}
      </ul>
    </div>
  );
}
