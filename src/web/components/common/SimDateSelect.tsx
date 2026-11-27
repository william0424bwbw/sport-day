// 練習場的模擬日期：選一個比賽日（例如 12/19），所有裝置就當作今天是那一天。
import { dayDateOf } from '@shared/meetDate';
import { isoDate } from '@shared/simClock';
import { useProject } from '../../stores/project';
import { useSession } from '../../stores/session';
import { changeSimClock } from '../../stores/simClockSync';
import { cn } from '../../ui/cn';

/** 比賽日 → 選項（看不出日期的比賽日不列） */
export function useSimDateOptions(): { value: string; label: string }[] {
  const dates = useProject((s) => s.dates);
  const now = new Date();
  const seen = new Set<string>();
  const out: { value: string; label: string }[] = [];
  for (const d of dates) {
    const date = dayDateOf(d, now);
    if (!date) continue;
    const value = isoDate(date);
    if (seen.has(value)) continue;
    seen.add(value);
    out.push({ value, label: d.label || value });
  }
  return out;
}

export function SimDateSelect({ canSave, compact, className }: { canSave: boolean; compact?: boolean; className?: string }) {
  const simDate = useSession((s) => s.clock.simDate);
  const options = useSimDateOptions();
  // 雲端存的日期不在比賽日裡（比賽日改過）：也列出來，才看得出現在是哪一天
  const list = simDate && !options.some((o) => o.value === simDate) ? [...options, { value: simDate, label: simDate }] : options;
  return (
    <label className={cn('flex items-center gap-1.5', className)}>
      <span className={cn('shrink-0 font-semibold', compact ? 'text-xs text-rose-700' : 'text-sm text-slate-700')}>模擬日期</span>
      <select
        value={simDate ?? ''}
        disabled={!canSave}
        onChange={(e) => changeSimClock({ simDate: e.target.value || null }, canSave)}
        className={cn(
          'min-w-0 rounded-lg border bg-white font-semibold disabled:opacity-70',
          compact ? 'border-rose-200 px-1 py-0.5 text-xs text-rose-700' : 'min-h-10 border-slate-300 px-2 text-base sm:text-sm',
        )}
        data-testid="sim-date"
      >
        <option value="">每一天都當今天</option>
        {list.map((o) => (
          <option key={o.value} value={o.value}>
            {o.label}
          </option>
        ))}
      </select>
    </label>
  );
}
