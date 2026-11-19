// 後台「表格列印・匯出」的挑選清單（成績記錄表、檢錄名單）：勾選要印的項目，例如補印漏掉的一張。
// 收起來：一顆「要印的項目：已選 N／M ▾」按鈕、旁邊「全選」「取消全選」，下面已選項目的小標籤（可按 × 取消；全選時顯示「全部項目」）。
// 打開：下拉面板（手機是底部面板）—— 搜尋（項目名稱、年級、日期，例如「60M」「六年級」「12/19」）、
// 快速按鈕（全選、取消全選、只選某年級、只選某一天）、依年級分組（可收合）、「完成」。點外面或按 Esc 關閉。
// 還不能印的項目（有預賽的決賽，預賽還沒公布或還沒排道次）灰色、不能勾，並寫原因。
// 選擇記在這台裝置（localStorage 存「沒勾的」，新出現的項目預設勾選；讀不到 = 全選）。
import { ChevronDown, Search, X } from 'lucide-react';
import { useEffect, useId, useRef, useState, type KeyboardEvent } from 'react';
import { GRADES } from '@shared/competition';
import type { Day } from '@shared/types';
import { Chip } from '../../ui/Chip';
import { cn } from '../../ui/cn';
import { isPicked, type PickItem } from './printPick';

/** 收起來時最多顯示幾個已選項目 */
const MAX_CHIPS = 8;

/** 分組的名稱：一個年級；檢錄名單跨年級時「多個年級」 */
const groupOf = (item: PickItem) =>
  item.grades.length === 1 ? (GRADES[item.grades[0] - 1]?.label ?? `${item.grades[0]}年級`) : '多個年級';

const norm = (s: string) => s.toLowerCase().replace(/\s+/g, '');

/** 搜尋：每個關鍵字（空白分隔）都要出現在名稱、年級、日期時間或原因裡 */
function matches(item: PickItem, query: string): boolean {
  const words = query.split(/\s+/).map(norm).filter(Boolean);
  if (!words.length) return true;
  const gradeText = item.grades.map((g) => GRADES[g - 1]?.label ?? '').join(' ');
  const hay = norm([item.label, groupOf(item), gradeText, item.when, item.disabled ?? ''].join(' '));
  return words.every((w) => hay.includes(w));
}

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
  const [query, setQuery] = useState('');
  /** 展開的分組（打開面板時依目前的選擇決定） */
  const [expanded, setExpanded] = useState<Set<string>>(new Set());
  const rootRef = useRef<HTMLDivElement>(null);
  const buttonRef = useRef<HTMLButtonElement>(null);
  const searchRef = useRef<HTMLInputElement>(null);
  const panelId = useId();

  const usable = items.filter((i) => !i.disabled);
  const pickedItems = usable.filter((i) => !excluded.has(i.id));
  const allPicked = usable.length > 0 && pickedItems.length === usable.length;

  const only = (keep: (i: PickItem) => boolean) =>
    onChange(new Set(items.filter((i) => !keep(i)).map((i) => i.id)));
  const toggle = (id: string) => {
    const next = new Set(excluded);
    if (next.has(id)) next.delete(id);
    else next.add(id);
    onChange(next);
  };
  const setMany = (list: PickItem[], pick: boolean) => {
    const next = new Set(excluded);
    for (const i of list) {
      if (pick) next.delete(i.id);
      else next.add(i.id);
    }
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
  const searching = query.trim() !== '';
  const shown = groups
    .map((g) => ({ ...g, items: g.items.filter((i) => matches(i, query)) }))
    .filter((g) => g.items.length > 0);

  const openPanel = () => {
    // 全選（或取消全選）時分組都收起來；只選一部分時展開有勾的分組
    const partial = pickedItems.length > 0 && !allPicked;
    setExpanded(
      new Set(
        partial ? groups.filter((g) => g.items.some((i) => isPicked(i, excluded))).map((g) => g.name) : [],
      ),
    );
    setQuery('');
    setOpen(true);
  };
  const close = (focusButton = true) => {
    setOpen(false);
    if (focusButton) buttonRef.current?.focus();
  };

  // 點外面關閉
  useEffect(() => {
    if (!open) return;
    const onDown = (e: PointerEvent) => {
      if (rootRef.current && !rootRef.current.contains(e.target as Node)) setOpen(false);
    };
    document.addEventListener('pointerdown', onDown);
    return () => document.removeEventListener('pointerdown', onDown);
  }, [open]);

  // 打開時游標放在搜尋框（電腦）；手機不自動跳鍵盤
  useEffect(() => {
    if (open && window.matchMedia('(min-width: 640px)').matches) searchRef.current?.focus();
  }, [open]);

  // Esc 只關下拉面板，不要連外層的對話框（自訂匯出）一起關掉
  const onKeyDown = (e: KeyboardEvent) => {
    if (e.key === 'Escape' && open) {
      e.preventDefault();
      e.stopPropagation();
      close();
    }
  };

  const toggleGroup = (name: string) =>
    setExpanded((prev) => {
      const next = new Set(prev);
      if (next.has(name)) next.delete(name);
      else next.add(name);
      return next;
    });

  return (
    <div
      ref={rootRef}
      className="relative"
      data-testid="print-picker"
      role="group"
      aria-label="選擇要印的項目"
      onKeyDown={onKeyDown}
    >
      <div className="flex flex-wrap items-center gap-1.5">
        <button
          ref={buttonRef}
          type="button"
          className={cn(
            'flex min-h-11 min-w-0 flex-1 items-center justify-between gap-2 rounded-xl border bg-white px-3 py-2 text-left sm:flex-none sm:min-w-[20rem]',
            open ? 'border-blue-400 ring-2 ring-blue-100' : 'border-slate-300 hover:bg-slate-50',
          )}
          onClick={() => (open ? close(false) : openPanel())}
          aria-expanded={open}
          aria-controls={panelId}
          aria-haspopup="dialog"
          data-testid="print-picker-toggle"
        >
          <span className="text-sm font-bold text-slate-800">
            要印的項目：
            <span className="font-semibold text-blue-700" data-testid="print-picker-count">
              已選 {pickedItems.length}／{usable.length}
            </span>
          </span>
          <ChevronDown
            className={cn('size-4 text-slate-500 transition-transform', open && 'rotate-180')}
            aria-hidden
          />
        </button>
        {/* 不用打開下拉選單就能全選、取消全選 */}
        <Chip className="min-h-11 px-3" onClick={() => onChange(new Set())} data-testid="print-picker-all">
          全選
        </Chip>
        <Chip
          className="min-h-11 px-3"
          onClick={() => onChange(new Set(items.map((i) => i.id)))}
          data-testid="print-picker-none"
        >
          取消全選
        </Chip>
      </div>

      <div className="mt-1.5 flex flex-wrap items-center gap-1.5" data-testid="print-picker-chips">
        {allPicked ? (
          <span className="rounded-full bg-blue-50 px-2.5 py-1 text-xs font-semibold text-blue-700">
            全部項目
          </span>
        ) : pickedItems.length === 0 ? (
          <span className="text-xs text-slate-500">還沒有選任何項目</span>
        ) : (
          <>
            {pickedItems.slice(0, MAX_CHIPS).map((i) => (
              <span
                key={i.id}
                className="inline-flex max-w-full items-center gap-0.5 rounded-full border border-blue-200 bg-blue-50 py-0.5 pr-0.5 pl-2.5 text-xs font-semibold text-blue-800"
                data-testid="pick-chip"
                data-id={i.id}
              >
                <span className="truncate">{i.label}</span>
                <button
                  type="button"
                  className="grid size-6 shrink-0 place-items-center rounded-full text-blue-600 hover:bg-blue-100"
                  onClick={() => toggle(i.id)}
                  aria-label={`不印 ${i.label}`}
                >
                  <X className="size-3.5" aria-hidden />
                </button>
              </span>
            ))}
            {pickedItems.length > MAX_CHIPS && (
              <button
                type="button"
                className="rounded-full px-2 py-1 text-xs font-semibold text-slate-600 hover:bg-slate-100"
                onClick={openPanel}
                data-testid="pick-chip-more"
              >
                ＋{pickedItems.length - MAX_CHIPS} 項
              </button>
            )}
          </>
        )}
      </div>

      {open && (
        <>
          {/* 手機：半透明背景，點一下關閉 */}
          <div
            className="fixed inset-0 z-40 bg-slate-900/40 sm:hidden"
            aria-hidden
            onClick={() => close(false)}
          />
          <div
            id={panelId}
            role="dialog"
            aria-label="選擇要印的項目"
            className={cn(
              'z-50 flex flex-col bg-white shadow-2xl',
              'fixed inset-x-0 bottom-0 max-h-[85dvh] rounded-t-2xl pb-safe',
              'sm:absolute sm:inset-x-auto sm:bottom-auto sm:top-12 sm:left-0 sm:max-h-none sm:w-[34rem] sm:max-w-[calc(100vw-2rem)] sm:rounded-xl sm:border sm:border-slate-200 sm:pb-0',
            )}
            data-testid="print-picker-panel"
          >
            <div className="mx-auto mt-2 h-1.5 w-10 rounded-full bg-slate-300 sm:hidden" aria-hidden />
            <div className="shrink-0 space-y-2 border-b border-slate-100 p-3">
              <label className="relative block">
                <span className="sr-only">搜尋項目</span>
                <Search
                  className="pointer-events-none absolute top-1/2 left-2.5 size-4 -translate-y-1/2 text-slate-400"
                  aria-hidden
                />
                <input
                  ref={searchRef}
                  type="search"
                  value={query}
                  onChange={(e) => setQuery(e.target.value)}
                  placeholder="搜尋：60M、六年級、12/19…"
                  className="min-h-10 w-full rounded-lg border border-slate-300 bg-white pr-3 pl-8 text-sm"
                  data-testid="print-picker-search"
                />
              </label>
              <div className="flex flex-wrap gap-1.5" role="group" aria-label="快速選擇">
                <Chip className="min-h-8 px-2.5" onClick={() => onChange(new Set())}>
                  全選
                </Chip>
                <Chip className="min-h-8 px-2.5" onClick={() => onChange(new Set(items.map((i) => i.id)))}>
                  取消全選
                </Chip>
                {grades.map((g) => (
                  <Chip
                    key={g.n}
                    className="min-h-8 px-2.5"
                    onClick={() => only((i) => i.grades.includes(g.n))}
                    title={`只選${g.label}`}
                  >
                    {g.label}
                  </Chip>
                ))}
                {dayList.length > 1 &&
                  dayList.map((d) => (
                    <Chip
                      key={d.id}
                      className="min-h-8 px-2.5"
                      onClick={() => only((i) => i.dayId === d.id)}
                      title={`只選 ${d.label}`}
                    >
                      {d.label.split(/\s/)[0] || d.label}
                    </Chip>
                  ))}
              </div>
            </div>

            <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain px-2 py-2 sm:max-h-[60vh] sm:flex-none">
              {shown.length === 0 && (
                <p className="px-2 py-4 text-center text-sm text-slate-500">找不到符合的項目</p>
              )}
              {shown.map((g) => {
                const isOpen = searching || expanded.has(g.name);
                const groupUsable = g.items.filter((i) => !i.disabled);
                const groupPicked = groupUsable.filter((i) => !excluded.has(i.id)).length;
                const all = groupUsable.length > 0 && groupPicked === groupUsable.length;
                return (
                  <section key={g.name} className="mb-1" data-testid="pick-group" data-group={g.name}>
                    <div className="flex items-center gap-1 rounded-lg hover:bg-slate-50">
                      <input
                        type="checkbox"
                        className="ml-1.5 size-4 shrink-0 accent-blue-600"
                        checked={all}
                        ref={(el) => {
                          if (el) el.indeterminate = groupPicked > 0 && !all;
                        }}
                        disabled={groupUsable.length === 0}
                        onChange={() => setMany(groupUsable, !all)}
                        aria-label={`${g.name}${searching ? '（搜尋結果）' : ''}全部`}
                      />
                      <button
                        type="button"
                        className="flex min-h-9 flex-1 items-center gap-2 px-1.5 text-left text-sm font-bold text-slate-700"
                        onClick={() => toggleGroup(g.name)}
                        aria-expanded={isOpen}
                        disabled={searching}
                      >
                        <span className="flex-1">{g.name}</span>
                        <span className="text-xs font-semibold text-slate-500">
                          {groupPicked}／{groupUsable.length}
                        </span>
                        {!searching && (
                          <ChevronDown
                            className={cn(
                              'size-4 text-slate-400 transition-transform',
                              isOpen && 'rotate-180',
                            )}
                            aria-hidden
                          />
                        )}
                      </button>
                    </div>
                    {isOpen && (
                      <ul className="ml-3 border-l border-slate-100 pl-1">
                        {g.items.map((i) => (
                          <li key={i.id}>
                            <label
                              className={cn(
                                'flex min-h-9 items-start gap-2 rounded-lg px-1.5 py-1 text-sm',
                                i.disabled
                                  ? 'cursor-not-allowed text-slate-400'
                                  : 'cursor-pointer hover:bg-slate-50',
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
                                <span className={cn('font-semibold', !i.disabled && 'text-slate-800')}>
                                  {i.label}
                                </span>
                                <span className="ml-2 text-xs text-slate-500">{i.when}</span>
                                {i.disabled && (
                                  <span
                                    className="block text-xs font-semibold text-amber-700"
                                    data-testid="pick-reason"
                                  >
                                    還不能印：{i.disabled}
                                  </span>
                                )}
                              </span>
                            </label>
                          </li>
                        ))}
                      </ul>
                    )}
                  </section>
                );
              })}
            </div>

            <div className="flex shrink-0 items-center justify-between gap-2 border-t border-slate-100 px-3 py-2">
              <span className="text-xs text-slate-500">
                已選 {pickedItems.length}／{usable.length}
              </span>
              <button
                type="button"
                className="min-h-9 rounded-lg bg-blue-600 px-4 text-sm font-semibold text-white hover:bg-blue-700"
                onClick={() => close()}
              >
                完成
              </button>
            </div>
          </div>
        </>
      )}
    </div>
  );
}
