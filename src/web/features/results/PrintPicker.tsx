// 後台「表格列印・匯出」的挑選清單（成績記錄表、檢錄名單）：勾選要印的項目，例如補印漏掉的一張。
// 依年級分組、顯示日期時間；快速按鈕：全選、全不選、只選某年級、只選某一天。
// 還不能印的項目（有預賽的決賽，預賽還沒公布或還沒排道次）灰色、不能勾，並寫原因。
// 選擇記在這台裝置（localStorage 存「沒勾的」，新出現的項目預設勾選；讀不到 = 全選）。
// 電腦：清單在左、預覽在右；手機：清單可以收合，放在預覽上面。
import { ChevronDown } from 'lucide-react';
import { useState } from 'react';
import { GRADES } from '@shared/competition';
import type { Day } from '@shared/types';
import { Chip } from '../../ui/Chip';
import { cn } from '../../ui/cn';
import { isPicked, type PickItem } from './printPick';

/** 分組的名稱：一個年級；檢錄名單跨年級時「多個年級」 */
const groupOf = (item: PickItem) =>
  item.grades.length === 1 ? (GRADES[item.grades[0] - 1]?.label ?? `${item.grades[0]}年級`) : '多個年級';

export function PrintPicker({
  items,
  excluded,
  onChange,
  days,
}: {
  items: PickItem[];
  excluded: Set<string>;
  onChange: (next: Set<string>) => void;
  days: Day[];
}) {
  const [open, setOpen] = useState(false);
  const usable = items.filter((i) => !i.disabled);
  const picked = usable.filter((i) => !excluded.has(i.id)).length;
  const only = (keep: (i: PickItem) => boolean) =>
    onChange(new Set(items.filter((i) => !keep(i)).map((i) => i.id)));
  const toggle = (id: string) => {
    const next = new Set(excluded);
    if (next.has(id)) next.delete(id);
    else next.add(id);
    onChange(next);
  };
  const grades = GRADES.filter((g) => items.some((i) => i.grades.includes(g.n)));
  const dayList = days.filter((d) => items.some((i) => i.dayId === d.id));
  const groups: { name: string; items: PickItem[] }[] = [];
  for (const item of items) {
    const name = groupOf(item);
    const g = groups.find((x) => x.name === name);
    if (g) g.items.push(item);
    else groups.push({ name, items: [item] });
  }

  return (
    <section
      className="rounded-xl border border-slate-200 bg-white lg:sticky lg:top-2"
      data-testid="print-picker"
      aria-label="選擇要印的項目"
    >
      <button
        type="button"
        className="flex w-full items-center justify-between gap-2 px-3 py-2.5 text-left lg:pointer-events-none"
        onClick={() => setOpen((o) => !o)}
        aria-expanded={open}
        data-testid="print-picker-toggle"
      >
        <span className="text-sm font-bold text-slate-800">
          要印的項目{' '}
          <span className="font-semibold text-blue-700" data-testid="print-picker-count">
            已選 {picked}／{usable.length}
          </span>
        </span>
        <ChevronDown
          className={cn('size-4 text-slate-500 transition-transform lg:hidden', open && 'rotate-180')}
          aria-hidden
        />
      </button>
      <div
        className={cn(
          'space-y-3 border-t border-slate-100 px-3 pt-2 pb-3',
          open ? 'block' : 'hidden lg:block',
        )}
      >
        <div className="flex flex-wrap gap-1.5" role="group" aria-label="快速選擇">
          <Chip onClick={() => onChange(new Set())}>全選</Chip>
          <Chip onClick={() => onChange(new Set(items.map((i) => i.id)))}>全不選</Chip>
          {grades.map((g) => (
            <Chip key={g.n} onClick={() => only((i) => i.grades.includes(g.n))} title={`只選${g.label}`}>
              {g.label}
            </Chip>
          ))}
          {dayList.length > 1 &&
            dayList.map((d) => (
              <Chip key={d.id} onClick={() => only((i) => i.dayId === d.id)} title={`只選 ${d.label}`}>
                {d.label.split(/\s/)[0] || d.label}
              </Chip>
            ))}
        </div>
        <div className="space-y-2.5 lg:max-h-[70vh] lg:overflow-y-auto">
          {groups.map((g) => (
            <div key={g.name}>
              <h4 className="mb-1 text-xs font-bold text-slate-500">{g.name}</h4>
              <ul className="space-y-0.5">
                {g.items.map((i) => (
                  <li key={i.id}>
                    <label
                      className={cn(
                        'flex min-h-9 items-start gap-2 rounded-lg px-1.5 py-1 text-sm',
                        i.disabled ? 'cursor-not-allowed text-slate-400' : 'cursor-pointer hover:bg-slate-50',
                      )}
                      data-testid="pick-item"
                      data-id={i.id}
                    >
                      <input
                        type="checkbox"
                        className="mt-0.5 size-4 shrink-0 accent-blue-600"
                        checked={isPicked(i, excluded)}
                        disabled={i.disabled !== null}
                        onChange={() => toggle(i.id)}
                        aria-label={i.label}
                      />
                      <span className="min-w-0 flex-1">
                        <span className={cn('block font-semibold', !i.disabled && 'text-slate-800')}>
                          {i.label}
                        </span>
                        <span className="block text-xs text-slate-500">
                          {i.when}
                          {i.disabled && (
                            <span className="ml-1.5 font-semibold text-amber-700" data-testid="pick-reason">
                              還不能印：{i.disabled}
                            </span>
                          )}
                        </span>
                      </span>
                    </label>
                  </li>
                ))}
              </ul>
            </div>
          ))}
        </div>
      </div>
    </section>
  );
}
