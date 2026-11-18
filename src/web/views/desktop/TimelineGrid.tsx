// 時間 × 場地格狀表（舊版 §11 renderTimeAxisLabels / renderCanvasGridAndEvents）
// 時間軸 07:00–17:00、每 10 分鐘一列；每個場地一欄；賽程方塊絕對定位，跨場地者橫跨連續欄位。
import { ChevronsLeftRight, MousePointerClick } from 'lucide-react';
import { useLayoutEffect, useMemo, useRef, useState, type PointerEvent as ReactPointerEvent, type RefObject } from 'react';
import { DAY_END_MIN, DAY_START_MIN } from '@shared/constants';
import { checkInOverlaps, checkInStart, matchesFilter } from '@shared/schedule';
import { minToTime } from '@shared/time';
import type { ScheduleEvent, Venue } from '@shared/types';
import type { SessionStore } from '../../stores/contracts';
import { cn } from '../../ui/cn';
import { GridEventBlock } from './GridEventBlock';
import {
  eventColumns,
  GRID_HEIGHT,
  layoutColumnStyle,
  layoutMaxWidth,
  layoutMinWidth,
  layoutTemplate,
  minToY,
  NEW_EVENT_MINUTES,
  SLOT_HEIGHT,
  SLOT_STARTS,
  TIME_AXIS_WIDTH,
  venueLayout,
} from './gridLayout';
import type { DragPreview } from './useGridDrag';

/** 連點兩下的判定時間（ms），滑鼠雙擊與平板連點都適用 */
const DOUBLE_TAP_MS = 400;

export interface TimelineGridProps {
  scrollRef: RefObject<HTMLDivElement | null>;
  canvasRef: RefObject<HTMLDivElement | null>;
  venues: Venue[];
  /** 全部賽程（判斷檢錄重疊用） */
  allEvents: ScheduleEvent[];
  /** 本日賽程 */
  dayEvents: ScheduleEvent[];
  filter: SessionStore['filter'];
  canEdit: boolean;
  selectedId: string | null;
  nowMin: number;
  preview: DragPreview | null;
  onSelect: (id: string) => void;
  onCreateAt: (venueId: string, startMin: number) => void;
  onEventPointerDown: (e: ReactPointerEvent<HTMLElement>, ev: ScheduleEvent, mode: 'move' | 'top' | 'bottom') => void;
  consumeSuppressedClick: () => boolean;
}

export function TimelineGrid(props: TimelineGridProps) {
  const { venues, dayEvents, allEvents, filter, canEdit, preview, nowMin, scrollRef, canvasRef } = props;
  const lastTap = useRef<{ key: string; at: number } | null>(null);
  const hasActiveFilter = Boolean(filter.grade || filter.venueId || filter.query.trim());
  // 使用者點開的細條場地（換比賽日時由 CenterPane 的 key 重設）
  const [expanded, setExpanded] = useState<ReadonlySet<string>>(() => new Set());
  const toggleExpanded = (id: string) =>
    setExpanded((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  // 欄寬：有篩選時依「符合篩選」的賽程，沒篩選時依當天全部賽程
  const layout = useMemo(() => {
    const relevant = hasActiveFilter ? dayEvents.filter((ev) => matchesFilter(ev, filter)) : dayEvents;
    // 沒有篩選時每個人都看到完整的場地（和管理者一樣）；有篩選時才把沒有符合賽程的場地縮成細條
    const keepAll = !hasActiveFilter;
    return venueLayout(venues, relevant, keepAll ? new Set(venues.map((v) => v.id)) : expanded);
  }, [venues, dayEvents, filter, hasActiveFilter, expanded]);
  const template = layoutTemplate(layout);
  const sorted = [...dayEvents].sort((a, b) => a.startMin - b.startMin);
  const showNow = nowMin >= DAY_START_MIN && nowMin <= DAY_END_MIN;

  // 打開一天時自動捲到第一個賽程（含檢錄），不用每次從 07:00 往下捲；換比賽日時由 CenterPane 的 key 重新執行
  useLayoutEffect(() => {
    const el = scrollRef.current;
    if (!el || dayEvents.length === 0) return;
    const first = Math.min(...dayEvents.map((ev) => checkInStart(ev)));
    el.scrollTop = Math.max(0, minToY(first - 10));
    // 只在剛打開時捲一次；之後新增、拖曳賽程不要跳動
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  /** 點空白時間格：連點兩下新增（舊版只允許雙擊，避免誤觸） */
  const onSlotClick = (venueId: string, startMin: number, now: number) => {
    if (!canEdit) return;
    const key = `${venueId}@${startMin}`;
    if (lastTap.current && lastTap.current.key === key && now - lastTap.current.at < DOUBLE_TAP_MS) {
      lastTap.current = null;
      props.onCreateAt(venueId, startMin);
      return;
    }
    lastTap.current = { key, at: now };
  };

  const newPreview = preview?.kind === 'new' && preview.inside ? preview : null;

  return (
    <div ref={scrollRef} data-testid="timeline-scroll" className="flex-1 overflow-auto relative min-h-0 bg-slate-50/70">
      {/* 最大寬度：只有一兩個場地有賽程時，欄位不要撐滿畫面（右側留白） */}
      <div className="flex flex-col" style={{ minWidth: TIME_AXIS_WIDTH + layoutMinWidth(layout), maxWidth: TIME_AXIS_WIDTH + layoutMaxWidth(layout) }}>
        {/* 場地欄位表頭（捲動時固定在上方） */}
        <div className="sticky top-0 z-20 flex bg-white border-b border-slate-200 shadow-sm">
          <div className="w-16 shrink-0 py-2.5 px-2 text-center text-[11px] font-bold text-slate-400 border-r border-slate-200 bg-slate-50 sticky left-0 z-30">
            時間
          </div>
          <div className="flex-1 grid" style={{ gridTemplateColumns: template }}>
            {venues.map((v, i) =>
              layout[i].collapsed ? (
                <button
                  key={v.id}
                  type="button"
                  data-testid={`venue-header-${v.id}`}
                  data-collapsed="true"
                  onClick={() => toggleExpanded(v.id)}
                  title={`${v.name}：${hasActiveFilter ? '沒有符合篩選的賽程' : '本日沒有賽程'}，點一下展開`}
                  className="flex flex-col items-center justify-center gap-0.5 py-1.5 px-0.5 border-r border-slate-200/80 last:border-r-0 min-w-0 bg-slate-100/80 text-slate-500 hover:bg-slate-200/70"
                >
                  {/* 橫寫、只留一行（完整名稱在提示文字），表頭高度和一般場地一樣，不再把下方賽程往下擠 */}
                  <span className="w-full truncate text-center text-[11px] font-bold leading-tight">{v.name}</span>
                  <ChevronsLeftRight className="size-3.5 shrink-0" aria-hidden />
                </button>
              ) : (
                <div
                  key={v.id}
                  data-testid={`venue-header-${v.id}`}
                  className={cn('relative py-2 px-2 text-center border-r border-slate-200/80 last:border-r-0 min-w-0', v.id === 'S' && 'bg-amber-50/60')}
                >
                  <div className={cn('text-xs font-extrabold truncate', v.id === 'S' ? 'text-amber-800' : 'text-slate-800')}>{v.name}</div>
                  <div className={cn('text-[10px] truncate', v.id === 'S' ? 'text-amber-600 font-semibold' : 'text-slate-400')}>
                    {v.subtitle || ' '}
                  </div>
                  {expanded.has(v.id) && layout[i].count === 0 && (
                    <button type="button" onClick={() => toggleExpanded(v.id)} aria-label={`收合 ${v.name}`}
                      className="absolute right-1 top-1 rounded p-0.5 text-slate-400 hover:bg-slate-100 hover:text-slate-700">
                      <ChevronsLeftRight className="size-3.5" />
                    </button>
                  )}
                </div>
              ),
            )}
          </div>
        </div>

        <div className="flex relative">
          {/* 左側時間刻度（每 30 分鐘顯示標籤，捲動時固定在左邊） */}
          <div className="w-16 shrink-0 bg-white border-r border-slate-200 sticky left-0 z-10" aria-hidden>
            {SLOT_STARTS.map((m) => {
              const half = m % 30 === 0;
              return (
                <div key={m} style={{ height: SLOT_HEIGHT }} className={cn('relative border-b', half ? 'border-slate-200/80' : 'border-transparent')}>
                  {half && m > DAY_START_MIN && (
                    <span className={cn('absolute -top-2 right-2 text-[11px]', m % 60 === 0 ? 'text-slate-700 font-bold' : 'text-slate-400 font-semibold')}>
                      {minToTime(m)}
                    </span>
                  )}
                  {m === DAY_START_MIN && (
                    <span className="absolute top-0.5 right-2 text-[11px] text-slate-700 font-bold">{minToTime(m)}</span>
                  )}
                </div>
              );
            })}
          </div>

          {/* 場地背景格子 + 賽程方塊 */}
          <div
            ref={canvasRef}
            data-testid="timeline-grid"
            className="flex-1 relative isolate"
            style={{ height: GRID_HEIGHT }}
          >
            <div className="grid h-full" style={{ gridTemplateColumns: template }}>
              {venues.map((v, i) => layout[i].collapsed ? (
                <div
                  key={v.id}
                  data-venue-id={v.id}
                  data-collapsed="true"
                  onClick={() => toggleExpanded(v.id)}
                  title={`${v.name}：點一下展開`}
                  className="relative border-r border-slate-200/80 last:border-r-0 cursor-pointer bg-[repeating-linear-gradient(135deg,transparent_0_6px,rgb(226_232_240/0.6)_6px_8px)] hover:bg-slate-100"
                />
              ) : (
                <div
                  key={v.id}
                  data-venue-id={v.id}
                  className={cn('relative border-r border-slate-200/80 last:border-r-0', v.id === 'S' && 'bg-amber-50/20')}
                >
                  {SLOT_STARTS.map((m) => (
                    <div
                      key={m}
                      data-slot={`${v.id}@${m}`}
                      style={{ height: SLOT_HEIGHT }}
                      onClick={canEdit ? (e) => onSlotClick(v.id, m, e.timeStamp) : undefined}
                      title={canEdit ? `連點兩下在 ${minToTime(m)} 新增賽程` : undefined}
                      className={cn(
                        m % 60 === 0
                          ? 'border-b border-slate-300/70'
                          : m % 30 === 0
                            ? 'border-b border-slate-200'
                            : 'border-b border-dashed border-slate-100',
                        canEdit && 'hover:bg-blue-500/5',
                        newPreview && newPreview.col === venues.indexOf(v) && newPreview.startMin === m && 'bg-blue-500/15',
                      )}
                    />
                  ))}
                </div>
              ))}
            </div>

            {sorted.map((ev) => {
              const p = preview?.kind === 'event' && preview.eventId === ev.id ? preview : null;
              const cols = eventColumns(ev, venues);
              const startMin = p ? p.startMin : ev.startMin;
              const endMin = p ? p.endMin : ev.endMin;
              const shown = p ? { ...ev, startMin, endMin } : ev;
              const matched = hasActiveFilter ? matchesFilter(ev, filter) : true;
              const minCol = p ? p.minCol : cols.minCol;
              // 整個落在細條裡的（不符合篩選的）賽程不畫，細條保持乾淨
              const hidden = layout.slice(minCol, minCol + cols.span).every((c) => c.collapsed);
              if (hidden && !p) return null;
              return (
                <GridEventBlock
                  key={ev.id}
                  event={ev}
                  startMin={startMin}
                  endMin={endMin}
                  span={cols.span}
                  pos={layoutColumnStyle(layout, minCol, cols.span)}
                  nowMin={nowMin}
                  venueLabel={(ev.venueIds || []).join('~')}
                  selected={ev.id === props.selectedId}
                  filterState={hasActiveFilter ? (matched ? 'match' : 'dim') : 'none'}
                  checkInWarn={checkInOverlaps(allEvents, shown)}
                  canEdit={canEdit}
                  dragging={Boolean(p)}
                  onSelect={() => {
                    if (props.consumeSuppressedClick()) return;
                    props.onSelect(ev.id);
                  }}
                  onBodyPointerDown={(e) => props.onEventPointerDown(e, ev, 'move')}
                  onResizePointerDown={(e, edge) => props.onEventPointerDown(e, ev, edge)}
                />
              );
            })}

            {/* 拖曳新增：放開位置預覽 */}
            {newPreview && (
              <div
                data-testid="grid-drop-preview"
                className="absolute z-30 pointer-events-none rounded-xl border-2 border-dashed border-blue-500 bg-blue-500/10 px-2 py-1 text-[11px] font-bold text-blue-700"
                style={{
                  top: minToY(newPreview.startMin) + 2,
                  height: (Math.min(NEW_EVENT_MINUTES, DAY_END_MIN - newPreview.startMin) / 10) * SLOT_HEIGHT - 4,
                  ...layoutColumnStyle(layout, newPreview.col, 1),
                }}
              >
                新增於 {minToTime(newPreview.startMin)}
              </div>
            )}

            {/* 現在時間線（貫穿所有場地） */}
            {showNow && (
              <div
                data-testid="now-line"
                className="absolute inset-x-0 z-40 pointer-events-none flex items-center -translate-y-1/2"
                style={{ top: minToY(nowMin) }}
              >
                <div className="size-2.5 rounded-full bg-rose-600 -ml-1.5 shadow ring-2 ring-white" />
                <div className="flex-1 h-[2px] bg-rose-500 shadow-[0_0_8px_rgba(244,63,94,0.8)]" />
                <span className="mr-2 px-1.5 py-0.5 rounded bg-rose-600 text-white text-[10px] font-mono font-bold shadow">
                  {minToTime(Math.floor(nowMin))} LIVE
                </span>
              </div>
            )}

            {/* 空白狀態提示 */}
            {dayEvents.length === 0 && venues.length > 0 && (
              <div className="absolute inset-0 z-30 flex items-start justify-center pt-24 pointer-events-none p-6">
                <div className="bg-white/95 backdrop-blur-sm border border-dashed border-slate-300 rounded-2xl p-6 text-center max-w-sm shadow-sm">
                  <div className="size-12 rounded-2xl bg-blue-50 text-blue-600 flex items-center justify-center mx-auto mb-3">
                    <MousePointerClick className="size-6" />
                  </div>
                  <h3 className="text-sm font-bold text-slate-800 mb-1">本日目前沒有賽程</h3>
                  <p className="text-xs text-slate-500 leading-relaxed">
                    {canEdit ? (
                      <>
                        可以從右上角拖拉「<b>拖曳新增項目</b>」到任意時間格，或在空白時間格<b>連點兩下</b>建立賽程。
                      </>
                    ) : (
                      '管理者排定賽程後會自動顯示在這裡。'
                    )}
                  </p>
                </div>
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
