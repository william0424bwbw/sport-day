// 電腦版篩選區：預設收合成一行（只顯示目前的篩選條件），點「篩選」才展開完整篩選列，
// 避免擋住下方的時間 × 場地格狀表。展開／收合狀態記在這台電腦（localStorage）。
import { ChevronDown, ChevronUp, SlidersHorizontal, X } from 'lucide-react';
import { useState } from 'react';
import { audiencesOf } from '@shared/blocks';
import { FilterBar } from '../../components/filters/FilterBar';
import { KEYS, readString, writeString } from '../../services/storage';
import { useProject } from '../../stores/project';
import { useSession } from '../../stores/session';
import { Button } from '../../ui/Button';
import { cn } from '../../ui/cn';

/** 目前套用中的篩選條件（收合時顯示成可個別移除的標籤） */
function useActiveFilters() {
  const filter = useSession((s) => s.filter);
  const setFilter = useSession((s) => s.setFilter);
  const venues = useProject((s) => s.venues);
  const audiences = audiencesOf(useProject((s) => s.settings));
  const items: { key: string; label: string; clear: () => void }[] = [];
  if (filter.grade) {
    const g = audiences.find((x) => x.id === filter.grade);
    items.push({ key: 'grade', label: g?.label ?? filter.grade, clear: () => setFilter({ grade: null }) });
  }
  if (filter.venueId) {
    const v = venues.find((x) => x.id === filter.venueId);
    items.push({ key: 'venue', label: v?.name ?? '場地', clear: () => setFilter({ venueId: null }) });
  }
  const q = filter.query.trim();
  if (q) items.push({ key: 'query', label: `搜尋「${q}」`, clear: () => setFilter({ query: '' }) });
  return items;
}

export function DesktopFilter() {
  const [open, setOpen] = useState(() => readString(KEYS.filterOpen) === '1');
  const active = useActiveFilters();
  const clearFilter = useSession((s) => s.clearFilter);

  const toggle = () => {
    setOpen((o) => {
      writeString(KEYS.filterOpen, o ? '0' : '1');
      return !o;
    });
  };

  return (
    <div className="bg-white/95 border-b border-slate-200 px-4 py-1.5 shrink-0" data-testid="desktop-filter">
      <div className="flex min-h-9 items-center gap-2">
        <Button
          size="sm"
          variant={active.length ? 'primary' : 'secondary'}
          icon={<SlidersHorizontal className="size-4" />}
          data-testid="filter-toggle"
          aria-expanded={open}
          onClick={toggle}
        >
          篩選{active.length ? `（${active.length}）` : ''}
          {open ? <ChevronUp className="size-4" aria-hidden /> : <ChevronDown className="size-4" aria-hidden />}
        </Button>

        {!open && (
          <div className="flex min-w-0 flex-1 items-center gap-1.5 overflow-x-auto" data-testid="filter-summary">
            {active.length === 0 ? (
              <span className="text-xs text-slate-400">受眾、場地、人員搜尋</span>
            ) : (
              <>
                {active.map((f) => (
                  <span key={f.key}
                    className="inline-flex shrink-0 items-center gap-1 rounded-full bg-blue-50 py-0.5 pl-2.5 pr-1 text-xs font-semibold text-blue-700">
                    {f.label}
                    <button type="button" aria-label={`移除篩選：${f.label}`} onClick={f.clear}
                      className="rounded-full p-0.5 hover:bg-blue-100">
                      <X className="size-3.5" />
                    </button>
                  </span>
                ))}
                <button type="button" onClick={clearFilter}
                  className={cn('shrink-0 px-1 text-xs font-semibold text-slate-500 hover:text-slate-800')}>
                  全部清除
                </button>
              </>
            )}
          </div>
        )}
      </div>

      {open && (
        <div className="pt-2 pb-1">
          <FilterBar layout="horizontal" />
        </div>
      )}
    </div>
  );
}
