// I5：比賽日管理（新增、改名、分類、排序、刪除）與大會人員（主持、紀錄、場控）
// 排序：拖曳左側把手（滑鼠／觸控，可拖到別的分類），或按「上移／下移」（手機與鍵盤）；
// 分類可整段上移／下移；「依日期排序」一鍵照日期排好。順序規則與計算都在 @shared/dayOrder。
import {
  closestCenter,
  DndContext,
  PointerSensor,
  useDraggable,
  useDroppable,
  useSensor,
  useSensors,
  type DragEndEvent,
  type DragOverEvent,
  type DragStartEvent,
  type Modifier,
} from '@dnd-kit/core';
import { CSS } from '@dnd-kit/utilities';
import { ArrowDown, ArrowDownUp, ArrowUp, ChevronDown, Equal, Plus, Trash2 } from 'lucide-react';
import { useState } from 'react';
import {
  categoryOf,
  moveCategory,
  moveDayBy,
  moveDayTo,
  orderDays,
  sameDayOrder,
  setDayCategory,
  sortDaysByDate,
  UNCATEGORIZED,
} from '@shared/dayOrder';
import type { Day, GeneralStaff } from '@shared/types';
import { useCanEdit } from '../../hooks/useCanEdit';
import { useProject } from '../../stores/project';
import { useSession } from '../../stores/session';
import { Button, IconButton } from '../../ui/Button';
import { cn } from '../../ui/cn';
import { confirmDialog } from '../../ui/ConfirmDialog';
import { SelectField, TextField } from '../../ui/Field';
import { toast } from '../../ui/Toast';
import { DAY_CATEGORIES, groupByCategory } from '../common/labels';

const STAFF_FIELDS: { key: keyof GeneralStaff; label: string; placeholder: string }[] = [
  { key: 'hosts', label: '司儀主持', placeholder: '例如：佩琳、珠芸' },
  { key: 'recorders', label: '成績紀錄', placeholder: '例如：美蓉、郁婷' },
  { key: 'stageControl', label: '大會場控', placeholder: '例如：合萍｜拍照：志工*2' },
];

function categoryOptions(dates: Day[]): string[] {
  const out = [...DAY_CATEGORIES];
  for (const d of dates) if (d.category && !out.includes(d.category)) out.push(d.category);
  return out;
}

const dayName = (d: Day) => d.label || '未命名';

/** 整份比賽日換成新順序（順序沒變不會存檔） */
const arrange = (next: Day[]) => useProject.getState().arrangeDays(next);

/** 只允許上下拖曳 */
const verticalOnly: Modifier = ({ transform }) => ({ ...transform, x: 0 });

/** 拖曳的來源／放置目標：某一天（放在它前面或後面），或某個分類的標題（放到該分類最上面） */
type DragData = { kind: 'day'; dayId: string } | { kind: 'group'; category: string };

const dragDataOf = (data: { current?: Record<string, unknown> } | null | undefined): DragData | null => {
  const v = data?.current;
  if (v?.kind === 'day' && typeof v.dayId === 'string') return { kind: 'day', dayId: v.dayId };
  if (v?.kind === 'group' && typeof v.category === 'string') return { kind: 'group', category: v.category };
  return null;
};

/** 按鈕移動後讓焦點跟著走（到頂或到底時改到另一個按鈕） */
function refocus(selector: string, dir: -1 | 1) {
  requestAnimationFrame(() => {
    const box = document.querySelector(selector);
    const prefer = box?.querySelector<HTMLButtonElement>(`[data-move="${dir < 0 ? 'up' : 'down'}"]`);
    const other = box?.querySelector<HTMLButtonElement>(`[data-move="${dir < 0 ? 'down' : 'up'}"]`);
    (prefer && !prefer.disabled ? prefer : other)?.focus();
  });
}

function DayRow({
  day,
  count,
  categories,
  first,
  last,
  indicator,
}: {
  day: Day;
  count: number;
  categories: string[];
  first: boolean;
  last: boolean;
  indicator: 'before' | 'after' | null;
}) {
  const update = (patch: Partial<Day>) => useProject.getState().updateDay(day.id, patch);
  const staff = day.generalStaff ?? {};
  const name = dayName(day);
  const dndId = `day:${day.id}`;
  const { attributes, listeners, setNodeRef: setDragNode, setActivatorNodeRef, transform, isDragging } = useDraggable({
    id: dndId,
    data: { kind: 'day', dayId: day.id },
  });
  const { setNodeRef: setDropNode } = useDroppable({ id: dndId, data: { kind: 'day', dayId: day.id } });
  const setRef = (el: HTMLLIElement | null) => {
    setDragNode(el);
    setDropNode(el);
  };

  const move = (dir: -1 | 1) => {
    arrange(moveDayBy(useProject.getState().dates, day.id, dir));
    refocus(`[data-day-id="${globalThis.CSS.escape(day.id)}"]`, dir);
  };

  const changeCategory = (category: string) => {
    arrange(setDayCategory(useProject.getState().dates, day.id, category, new Date()));
    toast(`「${name}」已移到「${category || UNCATEGORIZED}」，依日期排好位置`);
  };

  const remove = async () => {
    if (useProject.getState().dates.length <= 1) {
      toast('至少需保留一個比賽日', 'error');
      return;
    }
    const ok = await confirmDialog({
      title: '刪除比賽日？',
      message: count
        ? `確定要刪除「${day.label}」嗎？這一天的 ${count} 個賽程也會一起刪除，無法復原。`
        : `確定要刪除「${day.label}」嗎？`,
      confirmText: '刪除',
      danger: true,
    });
    if (!ok) return;
    useProject.getState().deleteDay(day.id);
    toast(`已刪除比賽日「${day.label}」`);
  };

  return (
    <li ref={setRef} data-day-id={day.id} data-testid={`day-row-${day.id}`}
      style={{ transform: CSS.Translate.toString(transform) }}
      className={cn(
        'relative rounded-xl border border-slate-200 bg-white p-3 pl-1.5',
        isDragging && 'z-10 shadow-lg ring-2 ring-blue-400',
      )}>
      {indicator && (
        <span aria-hidden
          className={cn('pointer-events-none absolute inset-x-0 h-0.5 rounded-full bg-blue-500', indicator === 'before' ? '-top-1.5' : '-bottom-1.5')} />
      )}
      <div className="flex items-start gap-1.5">
        {/* 拖曳把手：觸控時不捲動頁面（touch-none）；鍵盤使用者改用上移／下移按鈕 */}
        <button type="button" ref={setActivatorNodeRef} {...attributes} {...listeners}
          tabIndex={-1} aria-label={`拖曳排序 ${name}`} title="拖曳調整順序（可拖到別的分類）"
          className={cn(
            'flex min-h-11 w-7 shrink-0 touch-none items-center justify-center self-stretch rounded-lg text-slate-400 hover:bg-slate-100 hover:text-slate-600',
            isDragging ? 'cursor-grabbing' : 'cursor-grab',
          )}>
          <Equal className="size-5" />
        </button>
        <div className="flex shrink-0 flex-col">
          <IconButton label={`上移 ${name}`} data-move="up" disabled={first} onClick={() => move(-1)}>
            <ArrowUp className="size-4" />
          </IconButton>
          <IconButton label={`下移 ${name}`} data-move="down" disabled={last} onClick={() => move(1)}>
            <ArrowDown className="size-4" />
          </IconButton>
        </div>
        <div className="grid min-w-0 flex-1 gap-2 sm:grid-cols-[1fr_12rem]">
          <TextField label="名稱" value={day.label} hint={`${count} 個賽程`} onChange={(e) => update({ label: e.target.value })} />
          <SelectField label="分類" value={day.category ?? ''} onChange={(e) => changeCategory(e.target.value)}>
            {!day.category && <option value="">（未分類）</option>}
            {categories.map((c) => (
              <option key={c} value={c}>
                {c}
              </option>
            ))}
          </SelectField>
        </div>
        <IconButton label={`刪除比賽日 ${day.label}`} className="mt-6 shrink-0 hover:text-rose-600" onClick={() => void remove()}>
          <Trash2 className="size-4" />
        </IconButton>
      </div>
      <details className="group mt-2 pl-[5.25rem]">
        <summary className="flex min-h-11 cursor-pointer list-none items-center gap-1 text-sm font-semibold text-slate-600 [&::-webkit-details-marker]:hidden">
          <ChevronDown className="size-4 transition-transform group-open:rotate-180" aria-hidden />
          大會人員
        </summary>
        <div className="grid gap-2 pt-1 sm:grid-cols-3">
          {STAFF_FIELDS.map((f) => (
            <TextField key={f.key} label={f.label} value={staff[f.key] ?? ''} placeholder={f.placeholder}
              onChange={(e) => update({ generalStaff: { hosts: '', recorders: '', stageControl: '', ...staff, [f.key]: e.target.value } })} />
          ))}
        </div>
      </details>
    </li>
  );
}

/** 分類標題：可整段上移／下移；也是拖曳的放置目標（放到這個分類最上面） */
function GroupHeader({
  category,
  canMove,
  first,
  last,
  highlight,
}: {
  category: string;
  canMove: boolean;
  first: boolean;
  last: boolean;
  highlight: boolean;
}) {
  const { setNodeRef } = useDroppable({ id: `group:${category}`, data: { kind: 'group', category } });
  const move = (dir: -1 | 1) => {
    arrange(moveCategory(useProject.getState().dates, category, dir));
    refocus(`[data-category-header="${globalThis.CSS.escape(category)}"]`, dir);
  };
  return (
    <div ref={setNodeRef} data-category-header={category}
      className={cn('mb-1.5 flex min-h-11 items-center gap-1 rounded-lg px-1', highlight && 'bg-blue-50 ring-2 ring-blue-300')}>
      <h3 className="min-w-0 flex-1 truncate text-sm font-bold text-slate-500">{category}</h3>
      {canMove && (
        <>
          <IconButton label={`上移分類 ${category}`} data-move="up" disabled={first} onClick={() => move(-1)}>
            <ArrowUp className="size-4" />
          </IconButton>
          <IconButton label={`下移分類 ${category}`} data-move="down" disabled={last} onClick={() => move(1)}>
            <ArrowDown className="size-4" />
          </IconButton>
        </>
      )}
    </div>
  );
}

function AddDayForm({ categories }: { categories: string[] }) {
  const [label, setLabel] = useState('');
  const [category, setCategory] = useState(DAY_CATEGORIES[1]);

  const add = () => {
    const text = label.trim();
    if (!text) {
      toast('請輸入比賽日名稱', 'error');
      return;
    }
    const id = useProject.getState().addDay({
      label: text,
      category,
      commandDeckEnabled: false,
      generalStaff: { hosts: '', recorders: '', stageControl: '' },
      commandSlots: [],
    });
    useSession.getState().setCurrentDay(id);
    useSession.getState().selectEvent(null);
    setLabel('');
    toast(`已新增比賽日：${text}`, 'success');
  };

  return (
    <div className="rounded-xl border border-dashed border-slate-300 bg-slate-50 p-3">
      <h3 className="mb-1 text-sm font-bold text-slate-800">新增比賽日</h3>
      <p className="mb-2 text-xs text-slate-500">名稱裡有日期（例如 12/15）會自動依日期排進所選的分類，之後也可以再調整順序。</p>
      <div className="grid gap-2 sm:grid-cols-[1fr_12rem_auto] sm:items-end">
        <TextField label="比賽日名稱" value={label} placeholder="例如：12/19 (六) 正式賽"
          onChange={(e) => setLabel(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Enter') {
              e.preventDefault();
              add();
            }
          }} />
        <SelectField label="比賽日分類" value={category} onChange={(e) => setCategory(e.target.value)}>
          {categories.map((c) => (
            <option key={c} value={c}>
              {c}
            </option>
          ))}
        </SelectField>
        <Button variant="primary" icon={<Plus className="size-4" />} onClick={add}>
          新增比賽日
        </Button>
      </div>
    </div>
  );
}

function EditableDays() {
  const dates = useProject((s) => s.dates);
  const events = useProject((s) => s.events);
  const categories = categoryOptions(dates);
  const count = (id: string) => events.filter((e) => e.dateId === id).length;
  const groups = groupByCategory(dates);
  const flat = groups.flatMap((g) => g.items);
  const movableCats = groups.filter((g) => g.items.length > 0 && g.category !== UNCATEGORIZED).map((g) => g.category);
  // 資料已經是分類排好、又依日期的順序 → 不用再排
  const sorted = sameDayOrder(dates, flat) && sameDayOrder(flat, sortDaysByDate(dates, new Date()));

  const [activeId, setActiveId] = useState<string | null>(null);
  const [over, setOver] = useState<DragData | null>(null);
  // 移動一點距離才開始拖曳，避免點把手就觸發
  const sensors = useSensors(useSensor(PointerSensor, { activationConstraint: { distance: 4 } }));

  const reset = () => {
    setActiveId(null);
    setOver(null);
  };
  const onDragStart = (e: DragStartEvent) => {
    const from = dragDataOf(e.active.data);
    setActiveId(from?.kind === 'day' ? from.dayId : null);
  };
  const onDragOver = (e: DragOverEvent) => setOver(dragDataOf(e.over?.data));
  const onDragEnd = (e: DragEndEvent) => {
    const from = dragDataOf(e.active.data);
    const to = dragDataOf(e.over?.data);
    reset();
    if (from?.kind !== 'day' || !to) return;
    const all = useProject.getState().dates;
    const day = all.find((d) => d.id === from.dayId);
    if (!day) return;
    let next: Day[];
    let category: string;
    if (to.kind === 'group') {
      category = to.category;
      next = moveDayTo(all, day.id, category, 0);
    } else {
      if (to.dayId === day.id) return;
      const ordered = orderDays(all);
      const target = ordered.find((d) => d.id === to.dayId);
      if (!target) return;
      category = categoryOf(target);
      // 往下拖放在目標後面、往上拖放在目標前面（和提示線一致）
      const down = ordered.indexOf(day) < ordered.indexOf(target);
      const rest = ordered.filter((d) => d.id !== day.id && categoryOf(d) === category);
      next = moveDayTo(all, day.id, category, rest.indexOf(target) + (down ? 1 : 0));
    }
    arrange(next);
    if (categoryOf(day) !== category) toast(`「${dayName(day)}」已移到「${category}」`);
  };

  const indicatorFor = (id: string): 'before' | 'after' | null => {
    if (!activeId || over?.kind !== 'day' || over.dayId !== id || activeId === id) return null;
    return flat.findIndex((d) => d.id === activeId) < flat.findIndex((d) => d.id === id) ? 'after' : 'before';
  };

  const sortByDate = () => {
    arrange(sortDaysByDate(useProject.getState().dates, new Date()));
    toast('已依日期排序比賽日', 'success');
  };

  return (
    <div className="space-y-4" data-testid="day-manager">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="min-w-0 flex-1 basis-48 text-xs text-slate-500">
          拖曳左側把手（可拖到別的分類）或按上移／下移調整順序；改「分類」會依日期排進新分類。
        </p>
        <Button icon={<ArrowDownUp className="size-4" />} data-testid="sort-days-by-date" disabled={sorted} onClick={sortByDate}
          title={sorted ? '已經是依日期的順序' : '每個分類裡依日期排序，分類依最早的日期排'}>
          依日期排序
        </Button>
      </div>
      <DndContext sensors={sensors} collisionDetection={closestCenter} modifiers={[verticalOnly]}
        onDragStart={onDragStart} onDragOver={onDragOver} onDragEnd={onDragEnd} onDragCancel={reset}>
        {groups.map((g) => {
          const ci = movableCats.indexOf(g.category);
          return (
            <section key={g.category} data-testid={`day-group-${g.category}`}>
              <GroupHeader category={g.category} canMove={ci >= 0 && movableCats.length > 1}
                first={ci === 0} last={ci === movableCats.length - 1}
                highlight={!!activeId && over?.kind === 'group' && over.category === g.category} />
              {g.items.length === 0 ? (
                <p className="px-1 text-sm text-slate-300">（無，可把比賽日拖到這個分類標題上）</p>
              ) : (
                <ul className="space-y-2">
                  {g.items.map((d, i) => (
                    <DayRow key={d.id} day={d} count={count(d.id)} categories={categories}
                      first={i === 0} last={i === g.items.length - 1} indicator={indicatorFor(d.id)} />
                  ))}
                </ul>
              )}
            </section>
          );
        })}
      </DndContext>
      <AddDayForm categories={categories} />
    </div>
  );
}

export function DayManager() {
  const dates = useProject((s) => s.dates);
  const events = useProject((s) => s.events);
  const canEdit = useCanEdit();
  const count = (id: string) => events.filter((e) => e.dateId === id).length;

  if (canEdit) return <EditableDays />;

  return (
    <div className="space-y-4">
      {groupByCategory(dates).map((g) => (
        <section key={g.category}>
          <h3 className="mb-1.5 text-sm font-bold text-slate-500">{g.category}</h3>
          <ul className="space-y-2">
            {g.items.map((d) => (
              <li key={d.id} className="rounded-xl border border-slate-200 bg-white p-3 text-sm">
                <div className="flex justify-between gap-2 font-semibold">
                  <span className="min-w-0 break-words">{d.label}</span>
                  <span className="shrink-0 text-slate-400">{count(d.id)} 個賽程</span>
                </div>
                {STAFF_FIELDS.some((f) => d.generalStaff?.[f.key]) && (
                  <dl className="mt-1.5 grid grid-cols-[auto_1fr] gap-x-2 gap-y-0.5 text-slate-600">
                    {STAFF_FIELDS.filter((f) => d.generalStaff?.[f.key]).map((f) => (
                      <div key={f.key} className="contents">
                        <dt className="text-slate-400">{f.label}</dt>
                        <dd className="min-w-0 break-words">{d.generalStaff?.[f.key]}</dd>
                      </div>
                    ))}
                  </dl>
                )}
              </li>
            ))}
            {g.items.length === 0 && <li className="text-sm text-slate-300">（無）</li>}
          </ul>
        </section>
      ))}
    </div>
  );
}
