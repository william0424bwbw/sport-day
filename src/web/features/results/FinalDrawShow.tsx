// 決賽抽籤展示（投影用）：/admin/draw-show?unit=<決賽單位>，例 /admin/draw-show?unit=6-60M-男-final
// 組長（管理者）在全校老師集會時投影這一頁、或螢幕錄影：按「開始抽籤」→ 晉級選手一位一位抽出道次 → 完整決賽道次表。
//   - 抽籤結果在動畫開始前就決定好（shared/finalDraw.ts 的 finalDrawShow），並馬上存成決賽的草稿道次；動畫只是呈現。
//   - 姓名一律遮名（王○明），班級顯示完整（會投影給大家看）。
//   - 「重抽」要確認；「公布決賽道次」後導師的年級賽程才看得到組道（規則同成績登錄畫面）。
//   - 減少動態效果（prefers-reduced-motion）時不滾動數字，改成淡入。
import { ArrowLeft, EyeOff, Maximize, Megaphone, Pause, Play, Shuffle, SkipForward, StepForward } from 'lucide-react';
import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { Link, useSearchParams } from 'react-router';
import { lanesOf } from '@shared/draw';
import { finalDrawBlocked, finalDrawShow, finalLaneText, type FinalDrawStep } from '@shared/finalDraw';
import { finalRosterDiff, isTeamItem, itemKind, qualifiers, updateFinalRoster, type UnitDef } from '@shared/results';
import { DEFAULT_QUALIFY_N, type ResultRow } from '@shared/resultTypes';
import { maskName } from '@shared/roster';
import { useMeetName } from '../../hooks/useMeetName';
import { ResultConflictError } from '../../services/api';
import { useDraws } from '../../stores/draws';
import { useProject } from '../../stores/project';
import { recordAuth, useResults } from '../../stores/results';
import { useRoster } from '../../stores/roster';
import { useSession } from '../../stores/session';
import { cn } from '../../ui/cn';
import { confirmDialog } from '../../ui/ConfirmDialog';
import { toast } from '../../ui/Toast';
import { peopleOf } from '@shared/sheets';
import { baseRowsOf, finalHasHeat, heatIdOf, useClassesByGrade, useUnitDefs } from './resultData';

/** 一位的數字滾動時間（毫秒） */
const ROLL_MS = 1200;
/** 自動播放：揭曉後停多久再抽下一位 */
const AUTO_PAUSE_MS = 700;

const reducedMotion = () => typeof window !== 'undefined' && Boolean(window.matchMedia?.('(prefers-reduced-motion: reduce)').matches);

/** 全螢幕（失敗或不支援就忽略） */
function toggleFullscreen() {
  try {
    if (document.fullscreenElement) void document.exitFullscreen?.().catch(() => {});
    else void document.documentElement.requestFullscreen?.().catch(() => {});
  } catch {
    // 不支援全螢幕：忽略
  }
}

export function FinalDrawShowPage() {
  const [params] = useSearchParams();
  const unitId = params.get('unit') ?? '';
  const isAdmin = useSession((s) => s.sync.adminVerified && Boolean(s.adminToken));
  const checking = useSession((s) => s.sync.adminChecking && Boolean(s.adminToken));
  const projectLoaded = useProject((s) => s.loaded);
  const rosterLoaded = useRoster((s) => s.loaded);
  const resultsLoaded = useResults((s) => s.loaded);
  const defs = useUnitDefs();

  useEffect(() => {
    document.title = '決賽抽籤';
  }, []);
  useEffect(() => {
    if (!isAdmin) return;
    const a = recordAuth();
    void useRoster.getState().load(a);
    void useResults.getState().load(a);
    if (!useDraws.getState().loaded) void useDraws.getState().load();
  }, [isAdmin]);

  const back = (
    <Link
      to={unitId ? `/admin/record?unit=${encodeURIComponent(unitId)}` : '/admin/record'}
      className="inline-flex min-h-12 items-center gap-2 rounded-2xl bg-white/15 px-4 text-xl font-bold text-white hover:bg-white/25"
      data-testid="draw-show-back"
    >
      <ArrowLeft className="size-6" aria-hidden />
      回到成績登錄
    </Link>
  );

  if (checking) return <Stage><Notice>確認管理者密碼中…</Notice></Stage>;
  if (!isAdmin) {
    return (
      <Stage>
        <Notice testId="draw-show-need-admin">只有管理者可以抽籤。請先在後台輸入管理者密碼。</Notice>
        <div className="mt-8 flex justify-center">{back}</div>
      </Stage>
    );
  }
  if (!projectLoaded || !rosterLoaded || !resultsLoaded) return <Stage><Notice>載入名單與成績中…</Notice></Stage>;

  const def = defs.find((d) => d.id === unitId);
  if (!def || def.round !== 'final' || itemKind(def.item) === 'field' || !finalHasHeat(def, defs)) {
    return (
      <Stage>
        <Notice testId="draw-show-invalid">這個項目不能抽決賽道次（只有有預賽的徑賽決賽可以抽）。</Notice>
        <div className="mt-8 flex justify-center">{back}</div>
      </Stage>
    );
  }
  return <DrawShow key={def.id} def={def} defs={defs} back={back} />;
}

function DrawShow({ def, defs, back }: { def: UnitDef; defs: UnitDef[]; back: ReactNode }) {
  const meetName = useMeetName();
  const units = useResults((s) => s.units);
  const resultsVersion = useResults((s) => s.version);
  const entries = useRoster((s) => s.entries);
  const drawCodes = useDraws((s) => s.codes);
  const settings = useProject((s) => s.settings);
  const classes = useClassesByGrade()[def.grade] ?? [];
  const laneCount = lanesOf(settings);
  const saved = units[def.id];
  const heatUnit = units[heatIdOf(def)];
  const lanesPublished = Boolean(saved?.lanesPublishedAt);
  const people = useMemo(() => peopleOf(def, entries), [def, entries]);
  const team = isTeamItem(def.item);

  // 決賽名單（和成績登錄畫面相同）；預賽改過、名單不一致時換成目前的晉級者
  const finalists = useMemo(() => {
    const base = baseRowsOf(def, defs, units, entries, drawCodes, classes).rows;
    if (heatUnit && saved?.rows.length && finalRosterDiff(def.item, heatUnit, base)) return updateFinalRoster(def.item, heatUnit, base);
    return base;
    // eslint-disable-next-line react-hooks/exhaustive-deps -- 讀到雲端內容（version）時重算
  }, [def.id, resultsVersion, entries, drawCodes]);
  const blocked = finalDrawBlocked(saved, finalists);
  const tie = heatUnit ? qualifiers(def.item, heatUnit.rows, heatUnit.qualifyN ?? DEFAULT_QUALIFY_N).tieAtCutoff.length : 0;

  /** 投影用的名字：遮名；接力、大隊接力寫「代表隊」 */
  const who = (r: Pick<ResultRow, 'key' | 'classCode'>) => {
    if (team) return '代表隊';
    const name = people(r).name;
    return name ? maskName(name) : '';
  };

  const [steps, setSteps] = useState<FinalDrawStep[]>([]);
  const [shown, setShown] = useState(0);
  const [rolling, setRolling] = useState(false);
  const [auto, setAuto] = useState(false);
  const [busy, setBusy] = useState(false);
  const started = steps.length > 0;
  const allShown = started && shown >= steps.length;
  const timer = useRef<number | null>(null);
  useEffect(() => () => {
    if (timer.current) window.clearTimeout(timer.current);
  }, []);

  /** 揭曉下一位：數字滾動約 1 秒後停在抽到的道次（減少動態效果時直接淡入） */
  const revealNext = () => {
    if (rolling || shown >= steps.length) return;
    if (reducedMotion()) {
      setShown((n) => Math.min(steps.length, n + 1));
      return;
    }
    setRolling(true);
    timer.current = window.setTimeout(() => {
      setRolling(false);
      setShown((n) => Math.min(steps.length, n + 1));
    }, ROLL_MS);
  };

  // 自動播放：揭曉後停一下再抽下一位；全部揭曉就停（重抽時關掉）
  useEffect(() => {
    if (!auto || rolling || allShown) return;
    const t = window.setTimeout(revealNext, shown === 0 ? 300 : AUTO_PAUSE_MS);
    return () => window.clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- revealNext 每次都是新的，只看狀態
  }, [auto, rolling, shown, allShown]);

  /** 抽籤：結果先決定好、存成草稿道次，再開始一位一位揭曉 */
  const draw = async (redraw: boolean) => {
    if (blocked || busy) return;
    const notes: string[] = [];
    if (redraw || finalists.some((r) => r.lane !== null)) notes.push('重新抽籤會換掉目前的道次。');
    if (lanesPublished) notes.push('道次已經公布給導師了：會先取消公布，抽完再按「公布決賽道次」。');
    if (tie) notes.push(`預賽最後一個晉級名額有 ${tie} 人同分還沒決定，他們不會抽到道次。`);
    if (notes.length) {
      const ok = await confirmDialog({
        title: redraw ? '重抽' : '開始抽籤',
        message: (
          <div className="space-y-1.5">
            {notes.map((n) => (
              <p key={n}>{n}</p>
            ))}
          </div>
        ),
        confirmText: redraw ? '重抽' : '開始抽籤',
        danger: redraw,
      });
      if (!ok) return;
    }
    if (timer.current) window.clearTimeout(timer.current);
    setAuto(false);
    setRolling(false);
    setBusy(true);
    try {
      const results = useResults.getState();
      if (lanesPublished) await results.publishLanes(def.id, false);
      const show = finalDrawShow(finalists, laneCount);
      const current = useResults.getState().units[def.id];
      await results.save(def.id, { rows: show.rows }, recordAuth(), current ? current.updatedAt : null);
      setSteps(show.steps);
      setShown(0);
    } catch (err) {
      if (err instanceof ResultConflictError) toast('其他人剛改過這個決賽，請重新整理頁面再抽', 'error');
      else toast(err instanceof Error ? err.message : '抽籤存檔失敗', 'error');
    } finally {
      setBusy(false);
    }
  };

  const publish = async (published: boolean) => {
    const ok = await confirmDialog({
      title: published ? '公布決賽道次' : '取消公布道次',
      message: published
        ? '公布後，導師的年級賽程會顯示晉級選手的決賽組道（不會顯示成績）。'
        : '取消後，導師的年級賽程不再顯示決賽組道（改回「道次待抽籤」）。',
      confirmText: published ? '公布決賽道次' : '取消公布',
      danger: !published,
    });
    if (!ok) return;
    setBusy(true);
    try {
      await useResults.getState().publishLanes(def.id, published);
      toast(published ? '已公布決賽道次，導師看得到組道了' : '已取消公布決賽道次', 'success');
    } catch (err) {
      toast(err instanceof Error ? err.message : '公布失敗', 'error');
    } finally {
      setBusy(false);
    }
  };

  // 目前（正在滾動或剛揭曉）的那一位
  const curIndex = rolling ? shown : shown - 1;
  const cur = curIndex >= 0 ? steps[curIndex] : undefined;
  const revealed = steps.slice(0, shown);
  const heats = [...new Set(steps.map((s) => s.heat))];
  // 滾動中的數字（卡片和跑道格用同一個，燈光跟著數字跑）
  const rollLane = useRollingNumber(rolling, laneCount);
  const rollHeat = useRollingNumber(rolling && heats.length > 1, heats.length);
  // 跑道格顯示哪一組：滾動中先停在上一位的組（不先洩漏），揭曉後換到這一位的組
  const trackHeat = (rolling ? steps[shown - 1]?.heat : cur?.heat) ?? heats[0] ?? null;
  const progressNo = rolling ? shown + 1 : Math.max(1, shown);
  // 完整的道次表：抽完揭曉完的結果；還沒開始時用雲端已經有的道次
  const tableRows: FinalDrawStep[] = started
    ? revealed
    : finalists.filter((r) => r.lane !== null).map((r) => ({ key: r.key, classCode: r.classCode, heat: r.heat, lane: r.lane! }));

  return (
    <Stage>
      <header className="flex flex-wrap items-start gap-3">
        <div className="min-w-0 flex-1">
          {meetName && <p className="text-2xl font-semibold text-violet-200">{meetName}</p>}
          <h1 className="text-4xl font-black tracking-wide sm:text-6xl" data-testid="draw-show-title">
            {def.label} 抽籤
          </h1>
        </div>
        <div className="flex flex-wrap gap-2">
          <button
            type="button"
            onClick={toggleFullscreen}
            className="inline-flex min-h-12 items-center gap-2 rounded-2xl bg-white/15 px-4 text-xl font-bold hover:bg-white/25"
            data-testid="draw-show-fullscreen"
          >
            <Maximize className="size-6" aria-hidden />
            全螢幕
          </button>
          {back}
        </div>
      </header>

      <p className="mt-3 text-2xl text-violet-100" data-testid="draw-show-status">
        {saved?.status === 'published'
          ? '決賽成績已公布'
          : lanesPublished
            ? '決賽道次已公布，導師看得到'
            : started
              ? '抽籤結果已存好（還沒公布，導師還看不到）'
              : `晉級 ${finalists.length} ${team ? '隊' : '人'}，每組 ${laneCount} 道`}
      </p>

      {!started && (
        <section className="mt-8 space-y-6" data-testid="draw-show-ready">
          <ul className="flex flex-wrap gap-3" aria-label="晉級名單">
            {finalists.map((r) => (
              <li key={r.key} className="rounded-2xl bg-white/10 px-5 py-3 text-3xl font-bold" data-testid="draw-show-finalist">
                <span className="tabular-nums">{r.classCode}</span> {who(r)}
              </li>
            ))}
          </ul>
          {tie > 0 && <p className="text-2xl font-bold text-amber-300">預賽最後一個晉級名額有 {tie} 人同分還沒決定。</p>}
          {blocked ? (
            <p className="rounded-2xl bg-black/30 px-5 py-4 text-2xl text-amber-200" data-testid="draw-show-blocked">
              {blocked}
            </p>
          ) : (
            <button
              type="button"
              onClick={() => void draw(false)}
              disabled={busy}
              className="inline-flex min-h-20 items-center gap-3 rounded-3xl bg-yellow-400 px-10 text-4xl font-black text-violet-950 shadow-xl hover:bg-yellow-300 disabled:opacity-50"
              data-testid="draw-show-start"
            >
              <Shuffle className="size-10" aria-hidden />
              {busy ? '抽籤中…' : '開始抽籤'}
            </button>
          )}
        </section>
      )}

      {started && !allShown && (
        <section className="mt-6 space-y-6" data-testid="draw-show-stage">
          <p className="text-2xl font-bold text-violet-200" data-testid="draw-show-progress">
            第 {progressNo} / {steps.length} 位
          </p>
          <CurrentCard step={cur} rolling={rolling} rollLane={rollLane} rollHeat={rollHeat} who={cur ? who(cur) : ''} heats={heats.length} />
          <LaneTrack
            laneCount={laneCount}
            heat={trackHeat}
            revealed={revealed}
            current={!rolling ? cur : undefined}
            light={rolling ? rollLane : null}
            who={who}
          />
          <div className="flex flex-wrap gap-3">
            <ShowButton
              primary
              icon={<StepForward className="size-7" aria-hidden />}
              onClick={revealNext}
              disabled={rolling || auto}
              testId="draw-show-next"
            >
              {shown === 0 ? '抽第一位' : '下一位'}
            </ShowButton>
            <ShowButton
              icon={auto ? <Pause className="size-7" aria-hidden /> : <Play className="size-7" aria-hidden />}
              onClick={() => setAuto((v) => !v)}
              testId="draw-show-auto"
            >
              {auto ? '暫停' : '自動播放'}
            </ShowButton>
            <ShowButton
              icon={<SkipForward className="size-7" aria-hidden />}
              onClick={() => {
                if (timer.current) window.clearTimeout(timer.current);
                setAuto(false);
                setRolling(false);
                setShown(steps.length);
              }}
              testId="draw-show-skip"
            >
              全部揭曉
            </ShowButton>
          </div>
        </section>
      )}

      {(allShown || (!started && tableRows.length > 0)) && (
        <section className="mt-8 space-y-6">
          <h2 className="text-4xl font-black text-yellow-300">決賽道次表</h2>
          <LaneTable rows={tableRows} who={who} />
          {saved?.status !== 'published' && (
            <div className="flex flex-wrap gap-3">
              {started && !blocked && (
                <ShowButton icon={<Shuffle className="size-7" aria-hidden />} onClick={() => void draw(true)} disabled={busy} testId="draw-show-redraw">
                  重抽
                </ShowButton>
              )}
              {!lanesPublished ? (
                <ShowButton
                  primary
                  icon={<Megaphone className="size-7" aria-hidden />}
                  onClick={() => void publish(true)}
                  disabled={busy || tableRows.length === 0}
                  testId="draw-show-publish"
                >
                  公布決賽道次
                </ShowButton>
              ) : (
                <ShowButton icon={<EyeOff className="size-7" aria-hidden />} onClick={() => void publish(false)} disabled={busy} testId="draw-show-unpublish">
                  取消公布道次
                </ShowButton>
              )}
            </div>
          )}
        </section>
      )}
    </Stage>
  );
}

/** 舞台底色（深色、活潑；投影在禮堂後面也看得清楚） */
function Stage({ children }: { children: ReactNode }) {
  return (
    <div
      className="min-h-dvh bg-gradient-to-br from-indigo-950 via-violet-900 to-fuchsia-900 px-4 py-6 text-2xl text-white sm:px-10 sm:py-10"
      data-testid="draw-show"
    >
      <div className="mx-auto max-w-6xl">{children}</div>
    </div>
  );
}

function Notice({ children, testId }: { children: ReactNode; testId?: string }) {
  return (
    <p className="pt-24 text-center text-3xl font-bold" data-testid={testId}>
      {children}
    </p>
  );
}

function ShowButton({
  children,
  icon,
  onClick,
  disabled,
  primary,
  testId,
}: {
  children: ReactNode;
  icon: ReactNode;
  onClick: () => void;
  disabled?: boolean;
  primary?: boolean;
  testId: string;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      disabled={disabled}
      data-testid={testId}
      className={cn(
        'inline-flex min-h-16 items-center gap-2 rounded-2xl px-6 text-2xl font-black shadow-lg disabled:opacity-40',
        primary ? 'bg-yellow-400 text-violet-950 hover:bg-yellow-300' : 'bg-white/15 text-white hover:bg-white/25',
      )}
    >
      {icon}
      {children}
    </button>
  );
}

/** 正在抽的那一位：班級、名字大字；道次數字滾動後停下 */
function CurrentCard({
  step,
  rolling,
  rollLane,
  rollHeat,
  who,
  heats,
}: {
  step?: FinalDrawStep;
  rolling: boolean;
  rollLane: number;
  rollHeat: number;
  who: string;
  heats: number;
}) {
  if (!step) {
    return (
      <div className="flex min-h-56 items-center justify-center rounded-3xl bg-black/25 text-4xl font-bold text-violet-200" data-testid="draw-show-card">
        按「抽第一位」或「自動播放」開始
      </div>
    );
  }
  const laneText = rolling ? (heats > 1 ? `第${rollHeat}組第${rollLane}道` : `第${rollLane}道`) : finalLaneText(step.heat, step.lane);
  return (
    <div
      className="flex flex-col items-center gap-4 rounded-3xl bg-black/25 px-6 py-8 text-center sm:flex-row sm:justify-between sm:text-left"
      data-testid="draw-show-card"
      data-rolling={rolling ? 'true' : 'false'}
    >
      <div key={step.key} className="sd-fade-in">
        <div className="text-6xl font-black tabular-nums sm:text-8xl">{step.classCode}</div>
        {who && <div className="mt-2 text-5xl font-bold text-violet-100 sm:text-6xl">{who}</div>}
      </div>
      <div
        key={rolling ? 'rolling' : `${step.key}-done`}
        className={cn(
          'rounded-3xl px-8 py-5 text-6xl font-black tabular-nums sm:text-8xl',
          rolling ? 'bg-white/10 text-white/80' : 'sd-draw-pop bg-yellow-400 text-violet-950',
        )}
        data-testid="draw-show-lane"
      >
        {laneText}
      </div>
    </div>
  );
}

/** 滾動中每 80 毫秒換一個隨機數字（1～max） */
function useRollingNumber(active: boolean, max: number): number {
  const [n, setN] = useState(1);
  useEffect(() => {
    if (!active) return;
    const t = window.setInterval(() => setN(1 + Math.floor(Math.random() * Math.max(1, max))), 80);
    return () => window.clearInterval(t);
  }, [active, max]);
  return n;
}

/** 跑道格：一組的每一道，抽到的人亮起來 */
function LaneTrack({
  laneCount,
  heat,
  revealed,
  current,
  light,
  who,
}: {
  laneCount: number;
  heat: number | null;
  revealed: FinalDrawStep[];
  current?: FinalDrawStep;
  /** 滾動中亮起的道（null = 沒有在滾動） */
  light: number | null;
  who: (s: FinalDrawStep) => string;
}) {
  const inHeat = revealed.filter((s) => s.heat === heat);
  return (
    <div data-testid="draw-show-track">
      {heat !== null && <p className="mb-2 text-3xl font-black text-violet-200">第 {heat} 組</p>}
      <div className="grid gap-2" style={{ gridTemplateColumns: `repeat(${laneCount}, minmax(0, 1fr))` }}>
        {Array.from({ length: laneCount }, (_, i) => i + 1).map((lane) => {
          const who1 = inHeat.find((s) => s.lane === lane);
          const isCur = current && current.lane === lane && current.heat === heat;
          return (
            <div
              key={lane}
              data-testid="draw-show-track-lane"
              data-lane={lane}
              className={cn(
                'flex min-h-40 flex-col items-center justify-start gap-1 rounded-2xl border-2 px-1 py-3 text-center',
                isCur
                  ? 'sd-draw-glow border-yellow-300 bg-yellow-400 text-violet-950'
                  : who1
                    ? 'border-white/40 bg-white/20'
                    : light === lane
                      ? 'border-yellow-300/80 bg-yellow-300/30'
                      : 'border-white/15 bg-white/5',
              )}
            >
              <span className="text-4xl font-black tabular-nums">{lane}</span>
              <span className="text-2xl font-semibold opacity-80">道</span>
              {who1 && (
                <span key={who1.key} className={cn('mt-1 text-2xl leading-tight font-bold', isCur ? 'sd-draw-pop' : 'sd-fade-in')}>
                  <span className="block tabular-nums">{who1.classCode}</span>
                  <span className="block break-all">{who(who1)}</span>
                </span>
              )}
            </div>
          );
        })}
      </div>
    </div>
  );
}

/** 完整的決賽道次表（依組、道） */
function LaneTable({ rows, who }: { rows: FinalDrawStep[]; who: (s: FinalDrawStep) => string }) {
  const sorted = [...rows].sort((a, b) => (a.heat ?? 0) - (b.heat ?? 0) || a.lane - b.lane);
  const multi = sorted.some((r) => r.heat !== null);
  return (
    <table className="w-full overflow-hidden rounded-3xl bg-black/25 text-left" data-testid="draw-show-table">
      <thead className="text-2xl text-violet-200">
        <tr>
          {multi && <th className="px-5 py-3 font-bold">組</th>}
          <th className="px-5 py-3 font-bold">道</th>
          <th className="px-5 py-3 font-bold">班級</th>
          <th className="px-5 py-3 font-bold">姓名</th>
        </tr>
      </thead>
      <tbody className="divide-y divide-white/10">
        {sorted.map((r) => (
          <tr key={r.key} className="sd-fade-in text-3xl font-bold sm:text-4xl" data-testid="draw-show-row" data-row-key={r.key}>
            {multi && <td className="px-5 py-3 tabular-nums">第 {r.heat} 組</td>}
            <td className="px-5 py-3 text-yellow-300 tabular-nums">第 {r.lane} 道</td>
            <td className="px-5 py-3 tabular-nums">{r.classCode}</td>
            <td className="px-5 py-3">{who(r)}</td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}
