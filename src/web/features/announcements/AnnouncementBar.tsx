// 公告跑馬燈：畫面最上方一條，顯示還沒過期的公告（例如「60M 複賽名單已公布」）。
//   電腦版 ticker：黃底深褐字跑馬燈，文字由右往左捲動（2026-11-19 使用者要求和手機一樣用黃底，比紅底不突兀）
//   手機版 banner：黃底深褐字，不捲動，多則公告每 5 秒輪流，右邊有「查看」按鈕
// 有連結的公告可以點：站內頁面交給 onNavigate，外部網址開新分頁。
import { ChevronRight, Megaphone } from 'lucide-react';
import { useEffect, useState } from 'react';
import { activeAnnouncements, announcementsOf, isInternalLink, isSafeUrl, type Announcement, type InternalLink } from '@shared/announcements';
import { useNow } from '../../hooks/useNow';
import { useProject } from '../../stores/project';
import { cn } from '../../ui/cn';
import { GRADES } from '@shared/competition';
import { useGradeView } from '../gradeSchedule/useGradeView';

export interface AnnouncementBarProps {
  variant: 'ticker' | 'banner';
  /** 點了站內連結（年級賽程、賽程清單、成績公告、總錦標） */
  onNavigate: (to: InternalLink) => void;
  /** 預覽用：指定要顯示的公告 */
  previewItems?: Announcement[];
  className?: string;
}

export function AnnouncementBar({ variant, onNavigate, previewItems, className }: AnnouncementBarProps) {
  const settings = useProject((s) => s.settings);
  const now = useNow();
  const items = previewItems ?? activeAnnouncements(announcementsOf(settings), now);
  if (items.length === 0) return null;

  const open = (a: Announcement) => {
    const link = (a.link ?? '').trim();
    // 成績公布的公告（有 unitId）：直接看那一項，不管現在是什麼身分、選了哪個年級（使用者 11/29）
    const grade = a.unitId ? GRADES.find((g) => g.n === Number(a.unitId!.split('-')[0])) : undefined;
    if (a.unitId && grade) {
      const view = useGradeView.getState();
      view.setAudience(grade.label);
      view.setFocusUnit(a.unitId);
      onNavigate('results');
      return;
    }
    if (isInternalLink(link)) onNavigate(link);
    else if (isSafeUrl(link)) window.open(link, '_blank', 'noopener,noreferrer');
  };

  return (
    <div role="region" aria-label="公告" data-testid="announcement-bar" data-style={variant} className={cn('shrink-0', className)}>
      {variant === 'banner' ? <Banner items={items} onOpen={open} /> : <Ticker items={items} onOpen={open} />}
    </div>
  );
}

const hasLink = (a: Announcement) => {
  const link = (a.link ?? '').trim();
  return Boolean(a.unitId) || isInternalLink(link) || isSafeUrl(link);
};

/** 紅色跑馬燈：內容複製兩份接起來，無縫循環；滑鼠移上去暫停；減少動態效果時不捲動 */
function Ticker({ items, onOpen }: { items: Announcement[]; onOpen: (a: Announcement) => void }) {
  const chars = items.reduce((n, a) => n + a.text.length, 0);
  // 速度固定（約每秒 6 個字），公告越長一圈越久
  const duration = Math.max(14, chars / 6 + items.length * 3);
  const track = (copy: number) => (
    <div className="flex shrink-0 items-center" aria-hidden={copy > 0 || undefined}>
      {items.map((a) => (
        <span key={`${copy}-${a.id}`} className="flex shrink-0 items-center">
          <button
            type="button"
            tabIndex={copy > 0 ? -1 : 0}
            onClick={() => onOpen(a)}
            disabled={!hasLink(a)}
            data-testid={copy === 0 ? 'announcement-item' : undefined}
            className={cn(
              'flex items-center gap-1 whitespace-nowrap px-2 font-bold disabled:cursor-default',
              hasLink(a) && 'underline decoration-amber-700/50 underline-offset-4',
            )}
          >
            {a.text}
            {hasLink(a) && <ChevronRight className="size-4 shrink-0" aria-hidden />}
          </button>
          <span aria-hidden className="px-4 text-amber-600/70">
            ◆
          </span>
        </span>
      ))}
    </div>
  );

  return (
    <div className="flex h-9 items-center overflow-hidden border-b border-amber-300 bg-amber-100 text-sm text-amber-950">
      <span className="z-10 flex h-full shrink-0 items-center gap-1.5 bg-amber-300 px-3 text-xs font-black text-amber-950">
        <Megaphone className="size-4" aria-hidden />
        公告
      </span>
      <div className="relative min-w-0 flex-1 overflow-hidden">
        <div
          className="sd-marquee flex w-max hover:[animation-play-state:paused] focus-within:[animation-play-state:paused]"
          style={{ animationDuration: `${duration}s` }}
        >
          {track(0)}
          {track(1)}
        </div>
      </div>
    </div>
  );
}

/** 黃底深褐字：一次一則，每 5 秒換下一則 */
function Banner({ items, onOpen }: { items: Announcement[]; onOpen: (a: Announcement) => void }) {
  const [index, setIndex] = useState(0);
  useEffect(() => {
    if (items.length <= 1) return;
    const t = setInterval(() => setIndex((i) => (i + 1) % items.length), 5000);
    return () => clearInterval(t);
  }, [items.length]);
  const a = items[index % items.length];

  return (
    <div className="flex min-h-10 items-center gap-2 border-b border-amber-300 bg-amber-100 px-3 py-1.5 text-sm text-amber-950">
      <Megaphone className="size-4 shrink-0 text-amber-700" aria-hidden />
      <p key={a.id} className="sd-fade-in min-w-0 flex-1 font-bold" data-testid="announcement-item">
        {a.text}
      </p>
      {items.length > 1 && (
        <span className="shrink-0 text-xs font-semibold text-amber-700 tabular-nums">
          {(index % items.length) + 1}/{items.length}
        </span>
      )}
      {hasLink(a) && (
        <button
          type="button"
          onClick={() => onOpen(a)}
          className="flex min-h-9 shrink-0 items-center gap-0.5 rounded-lg bg-amber-500 px-2.5 text-xs font-bold text-white hover:bg-amber-600"
        >
          查看
          <ChevronRight className="size-3.5" aria-hidden />
        </button>
      )}
    </div>
  );
}
