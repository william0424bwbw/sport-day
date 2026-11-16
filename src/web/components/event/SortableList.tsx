// 可調整順序的清單（賽程表單的裁判、器材）
// 每列左側有拖曳把手（滑鼠／觸控拖曳），右側有「上移／下移」按鈕（手機與鍵盤操作）
// 只用 @dnd-kit/core：每列同時是拖曳來源與放置目標，放開時用 moveItem 重新排列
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
import { ArrowDown, ArrowUp, Equal } from 'lucide-react';
import { useRef, useState, type ReactNode } from 'react';
import { IconButton } from '../../ui/Button';
import { cn } from '../../ui/cn';
import { moveItem } from './editorUtils';

export interface SortableListProps<T> {
  items: T[];
  /** 清單 id 前綴（同一畫面有多個清單時區分拖曳目標） */
  idPrefix: string;
  /** 依新順序回傳整份清單 */
  onReorder: (next: T[]) => void;
  /** 給按鈕說明用的項目名稱，例如「裁判 2」 */
  itemLabel: (item: T, index: number) => string;
  /** 把手與上下移按鈕之間的內容 */
  renderItem: (item: T, index: number) => ReactNode;
  /** 最右側的操作（例如移除按鈕） */
  renderActions?: (item: T, index: number) => ReactNode;
  /** 手機上把上移／下移按鈕上下疊放（列內容本身有兩行時使用，省橫向空間） */
  stackArrows?: boolean;
  className?: string;
  itemClassName?: string;
}

/** 只允許上下拖曳 */
const verticalOnly: Modifier = ({ transform }) => ({ ...transform, x: 0 });

const indexOf = (data: { current?: Record<string, unknown> } | null | undefined) => {
  const v = data?.current?.index;
  return typeof v === 'number' ? v : null;
};

export function SortableList<T>({
  items,
  idPrefix,
  onReorder,
  itemLabel,
  renderItem,
  renderActions,
  stackArrows,
  className,
  itemClassName,
}: SortableListProps<T>) {
  const listRef = useRef<HTMLUListElement>(null);
  const [activeIdx, setActiveIdx] = useState<number | null>(null);
  const [overIdx, setOverIdx] = useState<number | null>(null);
  // 移動一點距離才開始拖曳，避免點把手就觸發
  const sensors = useSensors(useSensor(PointerSensor, { activationConstraint: { distance: 4 } }));

  const reset = () => {
    setActiveIdx(null);
    setOverIdx(null);
  };

  const move = (from: number, to: number) => {
    if (from === to) return;
    onReorder(moveItem(items, from, to));
  };

  /** 按鈕移動後讓焦點跟著項目走（到頂或到底時改到另一個按鈕） */
  const moveByButton = (from: number, dir: -1 | 1) => {
    const to = from + dir;
    move(from, to);
    requestAnimationFrame(() => {
      const row = listRef.current?.querySelector(`[data-sortable-index="${to}"]`);
      const prefer = row?.querySelector<HTMLButtonElement>(`[data-move="${dir < 0 ? 'up' : 'down'}"]`);
      const other = row?.querySelector<HTMLButtonElement>(`[data-move="${dir < 0 ? 'down' : 'up'}"]`);
      (prefer && !prefer.disabled ? prefer : other)?.focus();
    });
  };

  const onDragStart = (e: DragStartEvent) => setActiveIdx(indexOf(e.active.data));
  const onDragOver = (e: DragOverEvent) => setOverIdx(indexOf(e.over?.data));
  const onDragEnd = (e: DragEndEvent) => {
    const from = indexOf(e.active.data);
    const to = indexOf(e.over?.data);
    reset();
    if (from !== null && to !== null) move(from, to);
  };

  return (
    <DndContext sensors={sensors} collisionDetection={closestCenter} modifiers={[verticalOnly]}
      onDragStart={onDragStart} onDragOver={onDragOver} onDragEnd={onDragEnd} onDragCancel={reset}>
      <ul ref={listRef} className={cn('space-y-2', className)}>
        {items.map((item, idx) => {
          const label = itemLabel(item, idx);
          // 放置位置提示線：往下拖畫在目標下方，往上拖畫在目標上方
          const indicator =
            activeIdx !== null && overIdx === idx && activeIdx !== idx ? (activeIdx < idx ? 'after' : 'before') : null;
          return (
            <SortableRow key={idx} id={`sortable-${idPrefix}-${idx}`} index={idx} label={label} indicator={indicator}
              className={itemClassName}>
              <div className="min-w-0 flex-1">{renderItem(item, idx)}</div>
              <div className={cn('flex shrink-0', stackArrows ? 'flex-col sm:flex-row' : 'flex-row')}>
                <IconButton label={`上移${label}`} data-move="up" disabled={idx === 0}
                  onClick={() => moveByButton(idx, -1)}>
                  <ArrowUp className="size-4" />
                </IconButton>
                <IconButton label={`下移${label}`} data-move="down" disabled={idx === items.length - 1}
                  onClick={() => moveByButton(idx, 1)}>
                  <ArrowDown className="size-4" />
                </IconButton>
              </div>
              {renderActions?.(item, idx)}
            </SortableRow>
          );
        })}
      </ul>
    </DndContext>
  );
}

function SortableRow({
  id,
  index,
  label,
  indicator,
  className,
  children,
}: {
  id: string;
  index: number;
  label: string;
  indicator: 'before' | 'after' | null;
  className?: string;
  children: ReactNode;
}) {
  const { attributes, listeners, setNodeRef: setDragNode, setActivatorNodeRef, transform, isDragging } = useDraggable({
    id,
    data: { index },
  });
  const { setNodeRef: setDropNode } = useDroppable({ id, data: { index } });
  const setRef = (el: HTMLLIElement | null) => {
    setDragNode(el);
    setDropNode(el);
  };

  return (
    <li ref={setRef} data-sortable-index={index}
      style={{ transform: CSS.Translate.toString(transform) }}
      className={cn(
        'relative flex items-center gap-1.5',
        isDragging && 'z-10 rounded-xl bg-white shadow-lg ring-2 ring-blue-400',
        className,
      )}>
      {indicator && (
        <span aria-hidden
          className={cn('pointer-events-none absolute inset-x-0 h-0.5 rounded-full bg-blue-500', indicator === 'before' ? '-top-1.5' : '-bottom-1.5')} />
      )}
      {/* 拖曳把手：觸控時不捲動頁面（touch-none）；鍵盤使用者改用上移／下移按鈕，所以不放進 Tab 順序 */}
      <button type="button" ref={setActivatorNodeRef} {...attributes} {...listeners}
        tabIndex={-1} aria-label={`拖曳排序${label}`} title="拖曳調整順序"
        className={cn(
          'flex min-h-11 w-7 shrink-0 touch-none items-center justify-center self-stretch rounded-lg text-slate-400 hover:bg-slate-100 hover:text-slate-600',
          isDragging ? 'cursor-grabbing' : 'cursor-grab',
        )}>
        <Equal className="size-5" />
      </button>
      {children}
    </li>
  );
}
