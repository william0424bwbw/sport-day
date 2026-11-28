// 大隊接力播報卡（頒獎・司令台頁最上面）：比賽進行中，主持人照著念「第 1 道 紅棒・黃衣 601」。
// 大隊接力的時段（開始前 10 分鐘到結束）自動打開、選好那個年級；其他時間收起來，也可以自己打開。
// 內容就是抽籤分組頁輸入的道次和顏色，那邊改了這裡馬上跟著變。
import { ChevronDown, Flag } from 'lucide-react';
import { useEffect, useMemo, useState } from 'react';
import { bigRelayLineText, bigRelayLineup, liveBigRelayEvent } from '@shared/bigRelayCall';
import { bigRelayGrades } from '@shared/draw';
import { bigRelayOf, classesOfGrade, GRADES } from '@shared/competition';
import { useNowMin } from '../../hooks/useNowMin';
import { useDraws } from '../../stores/draws';
import { useProject } from '../../stores/project';
import { useRoster } from '../../stores/roster';
import { cn } from '../../ui/cn';

export function BigRelayCallCard() {
  const events = useProject((s) => s.events);
  const days = useProject((s) => s.dates);
  const settings = useProject((s) => s.settings);
  const entries = useRoster((s) => s.entries);
  const codes = useDraws((s) => s.codes);
  const nowMin = useNowMin();
  const grades = useMemo(() => bigRelayGrades(events), [events]);
  const live = liveBigRelayEvent(events, days, nowMin, new Date());
  const liveGrade = live
    ? grades.find(
        (g) =>
          (live.title ?? '').includes(GRADES[g - 1]?.label ?? '?') ||
          live.audienceIds?.includes(GRADES[g - 1]?.label),
      )
    : undefined;

  const [open, setOpen] = useState(Boolean(live));
  const [grade, setGrade] = useState<number | null>(null);
  // 大隊接力時段到了：自動打開、換到那個年級（只在剛進入時段時換，之後使用者可以自己切）
  const [seenLive, setSeenLive] = useState<string | null>(null);
  if (live && live.id !== seenLive) {
    setSeenLive(live.id);
    setOpen(true);
    if (liveGrade) setGrade(liveGrade);
  }

  useEffect(() => {
    if (!useDraws.getState().loaded) void useDraws.getState().load();
  }, []);

  if (!grades.length) return null;
  const g = grade && grades.includes(grade) ? grade : (liveGrade ?? grades[0]);
  const classes = [
    ...new Set([
      ...classesOfGrade(settings, g),
      ...entries.filter((e) => e.grade === g).map((e) => e.classCode),
    ]),
  ].sort();
  const lines = bigRelayLineup(classes, codes, bigRelayOf(settings)[g]);
  const withHeat = new Set(lines.map((l) => l.heat).filter((h) => h !== null)).size > 1;

  return (
    <section
      className="rounded-2xl border-2 border-rose-300 bg-rose-50"
      aria-label="大隊接力播報"
      data-testid="bigrelay-call"
      data-open={open || undefined}
    >
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        aria-expanded={open}
        className="flex min-h-12 w-full items-center gap-2 px-4 text-left"
        data-testid="bigrelay-call-toggle"
      >
        <Flag className="size-5 shrink-0 text-rose-600" aria-hidden />
        <span className="flex-1 font-black text-rose-900">
          大隊接力播報卡
          {live && (
            <span className="ml-2 rounded-full bg-rose-600 px-2 py-0.5 text-xs font-bold text-white">
              比賽中
            </span>
          )}
        </span>
        <ChevronDown
          className={cn('size-5 text-rose-400 transition-transform', open && 'rotate-180')}
          aria-hidden
        />
      </button>
      {open && (
        <div className="space-y-3 px-4 pb-4">
          <div className="flex flex-wrap gap-1.5" role="group" aria-label="選年級">
            {grades.map((n) => (
              <button
                key={n}
                type="button"
                onClick={() => setGrade(n)}
                aria-pressed={n === g}
                className={cn(
                  'min-h-10 rounded-xl border px-3 text-sm font-bold',
                  n === g
                    ? 'border-rose-600 bg-rose-600 text-white'
                    : 'border-rose-200 bg-white text-rose-800 hover:bg-rose-100',
                )}
              >
                {GRADES[n - 1]?.label}
              </button>
            ))}
          </div>
          {lines.length === 0 ? (
            <p className="text-sm text-rose-900/80">這個年級還沒有班級。</p>
          ) : (
            <ol className="space-y-1.5" data-testid="bigrelay-call-lines">
              {lines.map((l) => (
                <li
                  key={l.classCode}
                  className="rounded-xl bg-white px-3 py-2 text-2xl font-black text-slate-900 sm:text-3xl"
                  data-testid="bigrelay-call-line"
                >
                  {bigRelayLineText(l, withHeat)}
                </li>
              ))}
            </ol>
          )}
          <p className="text-xs text-rose-900/70">
            道次和顏色在「抽籤分組」輸入（大隊接力那一格）；那邊改了這裡馬上更新。
          </p>
        </div>
      )}
    </section>
  );
}
