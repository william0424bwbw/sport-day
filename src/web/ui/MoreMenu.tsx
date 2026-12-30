// 「更多」選單：把少用的工具收在一起，每一項都有圖示＋文字（電腦版頂部列用）。
// 選一項、點外面、按 Esc 都會關起來。
import { ChevronDown, Ellipsis } from 'lucide-react';
import { useEffect, useRef, useState, type ReactNode } from 'react';
import { cn } from './cn';

export interface MoreMenuItem {
  id: string;
  label: string;
  /** 滑鼠移上去的說明 */
  title?: string;
  icon: ReactNode;
  onSelect: () => void;
}

export function MoreMenu({ items, className }: { items: MoreMenuItem[]; className?: string }) {
  const [open, setOpen] = useState(false);
  const rootRef = useRef<HTMLDivElement>(null);
  const buttonRef = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    if (!open) return;
    const onDown = (e: PointerEvent) => {
      if (!rootRef.current?.contains(e.target as Node)) setOpen(false);
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return;
      setOpen(false);
      buttonRef.current?.focus();
    };
    document.addEventListener('pointerdown', onDown);
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('pointerdown', onDown);
      document.removeEventListener('keydown', onKey);
    };
  }, [open]);

  if (!items.length) return null;
  return (
    <div ref={rootRef} className="relative">
      <button
        ref={buttonRef}
        type="button"
        data-testid="more-menu"
        aria-expanded={open}
        onClick={() => setOpen((v) => !v)}
        className={className}
      >
        <Ellipsis className="size-3.5" aria-hidden />
        <span>更多</span>
        <ChevronDown className={cn('size-3 transition-transform motion-reduce:transition-none', open && 'rotate-180')} aria-hidden />
      </button>
      {open && (
        <div
          data-testid="more-menu-list"
          className="absolute top-full right-0 z-40 mt-1.5 w-52 rounded-xl border border-slate-200 bg-white p-1.5 shadow-lg"
        >
          {items.map((it) => (
            <button
              key={it.id}
              type="button"
              title={it.title}
              onClick={() => {
                setOpen(false);
                it.onSelect();
              }}
              className="flex min-h-11 w-full items-center gap-2.5 rounded-lg px-3 text-left text-sm font-semibold text-slate-700 hover:bg-slate-100"
            >
              <span className="text-slate-500" aria-hidden>
                {it.icon}
              </span>
              {it.label}
            </button>
          ))}
        </div>
      )}
    </div>
  );
}
