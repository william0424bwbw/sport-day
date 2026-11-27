// 數位時鐘（HH:MM:SS）：手機「今日」頂部的大時鐘、電腦版頂部列的小時鐘。
// 用裝置時間，每秒更新（共用 useSecondTicker；只有這個元件每秒重畫）。
// 練習場開了模擬時間時，改顯示模擬時間（到分鐘，秒數固定 00），旁邊標「模擬」。
import { simDateTime } from '@shared/simClock';
import { formatClock, formatDateWeekday, minToTime } from '@shared/time';
import { useSecondTicker } from '../../hooks/useSecondTicker';
import { isSimClock, useSession } from '../../stores/session';
import { cn } from '../../ui/cn';

export interface DigitalClockProps {
  /** large：手機「今日」；compact：電腦版頂部列 */
  size?: 'large' | 'compact';
  className?: string;
}

export function DigitalClock({ size = 'compact', className }: DigitalClockProps) {
  const sim = useSession(isSimClock);
  return sim ? <SimClock size={size} className={className} /> : <RealClock size={size} className={className} />;
}

function RealClock({ size, className }: Required<Pick<DigitalClockProps, 'size'>> & { className?: string }) {
  const sec = useSecondTicker();
  const now = new Date(sec * 1000);
  return <ClockFace size={size} className={className} time={formatClock(now)} date={formatDateWeekday(now)} />;
}

function SimClock({ size, className }: Required<Pick<DigitalClockProps, 'size'>> & { className?: string }) {
  const simMin = useSession((s) => s.clock.simMin);
  const simDate = useSession((s) => s.clock.simDate);
  // 有模擬日期就顯示模擬日期，沒有沿用今天
  return <ClockFace size={size} className={className} time={`${minToTime(simMin)}:00`} date={formatDateWeekday(simDateTime(simDate, simMin, new Date()))} sim />;
}

function ClockFace({ size, className, time, date, sim }: { size: 'large' | 'compact'; className?: string; time: string; date: string; sim?: boolean }) {
  const simTag = sim && (
    <span className="rounded-md bg-amber-100 px-1.5 py-0.5 text-xs font-bold text-amber-800" data-testid="clock-sim-tag">
      模擬
    </span>
  );
  if (size === 'large') {
    return (
      <div className={cn('flex items-center gap-2', className)} data-testid="digital-clock" data-sim={sim ? 'true' : undefined}>
        <div className="flex flex-col items-end leading-tight">
          <span className="text-xs font-semibold text-slate-500" data-testid="clock-date">
            {date}
          </span>
          {simTag}
        </div>
        <time
          className={cn('font-mono text-[1.9rem] leading-none font-bold tracking-tight tabular-nums', sim ? 'text-amber-700' : 'text-slate-900')}
          data-testid="clock-time"
          aria-label={`${sim ? '模擬時間' : '現在時間'} ${time}`}
        >
          {time}
        </time>
      </div>
    );
  }
  return (
    <div
      className={cn('inline-flex shrink-0 items-center gap-1 rounded-lg bg-slate-100 px-2 py-1', className)}
      data-testid="digital-clock"
      data-sim={sim ? 'true' : undefined}
      title={`${date} ${sim ? '模擬時間' : '現在時間'}`}
    >
      {simTag}
      <time className={cn('font-mono text-sm font-bold tabular-nums', sim ? 'text-amber-700' : 'text-slate-800')} data-testid="clock-time">
        {time}
      </time>
    </div>
  );
}
