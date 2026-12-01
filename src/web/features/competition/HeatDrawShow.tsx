// 一鍵抽籤＋展示（P12，投影用）：/admin/heat-draw-show?grade=6
// 選範圍（全部年級／一個年級／一個項目）→ 按「開始抽籤」：電腦一次抽好、馬上存檔 → 一塊一塊揭曉（例：六男 60M 的分組道次）→ 最後總表。
//   - 揭曉順序（依年級／依項目）、自動播放、音效都由使用者勾選，記在這台裝置。
//   - 抽法和抽籤分組頁的「電腦抽」一樣（shared/heatDrawShow.ts → randomDraw）。
//   - 姓名一律遮名（王○明），接力寫「代表隊」。
//   - 抽完可以「重抽」或「還原抽籤前」（把這次動到的年級換回抽之前的內容）。
//   - 管理者、負責抽籤的組別可以用（和抽籤分組頁相同）。
import { ArrowLeft, Maximize, Megaphone, Pause, Play, RotateCcw, Shuffle, SkipForward, StepForward } from 'lucide-react';
import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { Link, useSearchParams } from 'react-router';
import { classesOfGrade, GRADES } from '@shared/competition';
import { BIG_RELAY, cellHasEntrant, drawBlocks, drawRowName, lanesOf, laneUsageOf, heatPinsOf, type DrawBlock } from '@shared/draw';
import { heatDrawShow, mergeGradeCodes, type HeatDrawCell, type HeatDrawResult, type HeatDrawSection, type RevealOrder } from '@shared/heatDrawShow';
import { maskName, RELAY_ITEM } from '@shared/roster';
import { useMeetName } from '../../hooks/useMeetName';
import { readJSON, STORAGE_PREFIX, writeJSON } from '../../services/storage';
import { isDrawLocked, useDraws } from '../../stores/draws';
import { useProject } from '../../stores/project';
import { staffAuth } from '../../stores/results';
import { useRoster } from '../../stores/roster';
import { useCanDoJob } from '../../stores/staff';
import { cn } from '../../ui/cn';
import { confirmDialog } from '../../ui/ConfirmDialog';
import { autoBackup } from '../admin/autoBackup';
import { toast } from '../../ui/Toast';
import { Notice, ShowButton, Stage } from '../show/ShowParts';
import { playReveal, playTick, reducedMotion, toggleFullscreen, unlockSound, useRollingNumber } from '../show/showUtils';

/** 一塊的滾動時間（毫秒） */
const ROLL_MS = 1800;
/** 自動播放：揭曉後停多久再揭曉下一塊（一塊人比較多，停久一點） */
const AUTO_PAUSE_MS = 4000;

interface Prefs {
  order: RevealOrder;
  auto: boolean;
  sound: boolean;
}
const PREFS_KEY = `${STORAGE_PREFIX}heatDrawShow`;
const DEFAULT_PREFS: Prefs = { order: 'grade', auto: false, sound: true };
function readPrefs(): Prefs {
  const p = readJSON<Partial<Prefs>>(PREFS_KEY);
  return {
    order: p?.order === 'item' ? 'item' : 'grade',
    auto: typeof p?.auto === 'boolean' ? p.auto : DEFAULT_PREFS.auto,
    sound: typeof p?.sound === 'boolean' ? p.sound : DEFAULT_PREFS.sound,
  };
}

const gradeCodes = (codes: Record<string, string>, grade: number) =>
  Object.fromEntries(Object.entries(codes).filter(([id]) => id.startsWith(String(grade))));

/** 各年級的抽籤塊（和抽籤分組頁相同：班級設定＋名單裡有的班） */
function useAllDrawBlocks(): DrawBlock[] {
  const settings = useProject((s) => s.settings);
  const events = useProject((s) => s.events);
  const entries = useRoster((s) => s.entries);
  return useMemo(
    () =>
      GRADES.flatMap((g) => {
        const classes = [...new Set([...classesOfGrade(settings, g.n), ...entries.filter((e) => e.grade === g.n).map((e) => e.classCode)])].sort();
        return drawBlocks(g.n, classes, entries, events);
      }),
    [settings, events, entries],
  );
}

export function HeatDrawShowPage() {
  const [params] = useSearchParams();
  const canDraw = useCanDoJob('draw');
  const projectLoaded = useProject((s) => s.loaded);
  const rosterLoaded = useRoster((s) => s.loaded);
  const drawsLoaded = useDraws((s) => s.loaded);

  useEffect(() => {
    document.title = '一鍵抽籤';
  }, []);
  useEffect(() => {
    if (!canDraw) return;
    void useRoster.getState().load(staffAuth());
    if (!useDraws.getState().loaded) void useDraws.getState().load();
  }, [canDraw]);

  const back = (
    <Link
      to="/admin/draw"
      className="inline-flex min-h-12 items-center gap-2 rounded-2xl bg-white/15 px-4 text-xl font-bold text-white hover:bg-white/25"
      data-testid="heat-show-back"
    >
      <ArrowLeft className="size-6" aria-hidden />
      回到抽籤分組
    </Link>
  );

  if (!canDraw) {
    return (
      <Stage testId="heat-show">
        <Notice testId="heat-show-need-login">只有管理者或負責抽籤的組別可以抽籤。請先在後台登入。</Notice>
        <div className="mt-8 flex justify-center">{back}</div>
      </Stage>
    );
  }
  if (!projectLoaded || !rosterLoaded || !drawsLoaded) {
    return (
      <Stage testId="heat-show">
        <Notice>載入名單與抽籤結果中…</Notice>
      </Stage>
    );
  }
  return <HeatDrawShow initialGrade={Number(params.get('grade')) || null} back={back} />;
}

function HeatDrawShow({ initialGrade, back }: { initialGrade: number | null; back: ReactNode }) {
  const meetName = useMeetName();
  const settings = useProject((s) => s.settings);
  const lanes = lanesOf(settings);
  const usage = useMemo(() => laneUsageOf(settings), [settings]);
  const pins = useMemo(() => heatPinsOf(settings), [settings]);
  const entries = useRoster((s) => s.entries);
  const codes = useDraws((s) => s.codes);
  const published = useDraws((s) => s.published);
  const allBlocks = useAllDrawBlocks();
  const byId = useMemo(() => new Map(entries.map((e) => [e.id, e])), [entries]);

  const [prefs, setPrefsState] = useState<Prefs>(readPrefs);
  const setPrefs = (patch: Partial<Prefs>) =>
    setPrefsState((p) => {
      const next = { ...p, ...patch };
      writeJSON(PREFS_KEY, next);
      return next;
    });

  // 範圍：all／g:6／b:6-60M-男
  const gradesWithBlocks = [...new Set(allBlocks.map((b) => b.grade))];
  const [scope, setScope] = useState(() => (initialGrade && gradesWithBlocks.includes(initialGrade) ? `g:${initialGrade}` : 'all'));
  const chosen = allBlocks.filter((b) => scope === 'all' || scope === `g:${b.grade}` || scope === `b:${b.key}`);
  const chosenGrades = [...new Set(chosen.map((b) => b.grade))];
  const entrants = chosen.reduce((n, b) => n + b.rows.filter((r) => cellHasEntrant(b, r, entries) !== false).length, 0);
  const filled = chosen.reduce((n, b) => n + b.rows.filter((r) => codes[r.id]).length, 0);
  const gradeNames = (gs: number[]) => gs.map((g) => GRADES[g - 1]?.label ?? String(g)).join('、');
  const publishedChosen = chosenGrades.filter((g) => published[g]);

  const [result, setResult] = useState<HeatDrawResult | null>(null);
  const [before, setBefore] = useState<Record<number, Record<string, string>> | null>(null);
  const [shown, setShown] = useState(0);
  const [rolling, setRolling] = useState(false);
  const [auto, setAuto] = useState(false);
  const [busy, setBusy] = useState(false);
  const sections = result?.sections ?? [];
  const allShown = result !== null && shown >= sections.length;
  const timer = useRef<number | null>(null);
  useEffect(
    () => () => {
      if (timer.current) window.clearTimeout(timer.current);
    },
    [],
  );

  /** 名字：遮名；接力、大隊接力寫「代表隊」 */
  const who = (block: DrawBlock, cell: HeatDrawCell) => {
    if (block.item === RELAY_ITEM || block.item === BIG_RELAY) return '代表隊';
    const name = drawRowName(block, { id: cell.id, classCode: cell.classCode, slot: 0 }, byId);
    return name ? maskName(name) : '';
  };

  const stop = () => {
    if (timer.current) window.clearTimeout(timer.current);
    setAuto(false);
    setRolling(false);
  };

  /** 揭曉下一塊：滾動一下再停在結果 */
  const revealNext = () => {
    if (rolling || shown >= sections.length) return;
    if (reducedMotion()) {
      setShown((n) => Math.min(sections.length, n + 1));
      if (prefs.sound) playReveal();
      return;
    }
    setRolling(true);
    timer.current = window.setTimeout(() => {
      setRolling(false);
      setShown((n) => Math.min(sections.length, n + 1));
      if (prefs.sound) playReveal();
    }, ROLL_MS);
  };

  // 滾動中的滴答聲
  useEffect(() => {
    if (!rolling || !prefs.sound) return;
    const t = window.setInterval(playTick, 140);
    return () => window.clearInterval(t);
  }, [rolling, prefs.sound]);

  // 自動播放：揭曉後停一下再揭曉下一塊；全部揭曉就停
  useEffect(() => {
    if (!auto || rolling || allShown || !result) return;
    const t = window.setTimeout(revealNext, shown === 0 ? 400 : AUTO_PAUSE_MS);
    return () => window.clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- revealNext 每次都是新的，只看狀態
  }, [auto, rolling, shown, allShown, result]);

  /** 各年級整份存檔（別塊照舊，這次抽的塊整塊換掉） */
  const saveGrades = async (blocks: DrawBlock[], drawn: Record<number, Record<string, string>>) => {
    const draws = useDraws.getState();
    for (const g of [...new Set(blocks.map((b) => b.grade))]) {
      const ids = blocks.filter((b) => b.grade === g).flatMap((b) => b.rows.map((r) => r.id));
      await draws.save(g, mergeGradeCodes(useDraws.getState().codes, g, ids, drawn[g] ?? {}));
    }
  };

  /** 抽籤：結果先決定好、存檔，再開始一塊一塊揭曉 */
  const draw = async (redraw: boolean) => {
    if (busy || !chosen.length) return;
    unlockSound();
    // 已公布的年級是鎖住的：先問一次要不要解除鎖定（使用者 11/29：抽完怕亂跑，要多一道確認）
    const lockedGrades = chosenGrades.filter((g) => isDrawLocked(useDraws.getState(), g));
    if (lockedGrades.length) {
      const unlockOk = await confirmDialog({
        title: '已公布、已鎖定',
        message: `${gradeNames(lockedGrades)}的組道已經公布、鎖定中。要解除鎖定並重抽嗎？`,
        confirmText: '解除鎖定',
        cancelText: '不要改',
        danger: true,
      });
      if (!unlockOk) return;
      for (const g of lockedGrades) useDraws.getState().unlock(g);
    }
    const replacing = redraw || filled > 0;
    const ok = await confirmDialog({
      title: redraw ? '重抽' : '開始抽籤',
      message: (
        <div className="space-y-1.5">
          <p>
            電腦替 {chosen.length} 個項目抽組道（共 {entrants} 格），抽完馬上存檔。
            {publishedChosen.length ? '' : '按「公布給導師」後，導師才看得到。'}
          </p>
          {publishedChosen.length > 0 && (
            <p className="font-semibold text-rose-700">{gradeNames(publishedChosen)}已經公布，導師會立刻看到新的組道。</p>
          )}
          {replacing && <p className="font-semibold text-rose-700">這些項目原本的組道會被換掉（抽完可以「還原抽籤前」）。</p>}
        </div>
      ),
      confirmText: redraw ? '重抽' : '開始抽籤',
      danger: replacing,
    });
    if (!ok) return;
    // 會換掉原本的組道：先自動備份（管理者）
    if (replacing && !(await autoBackup('redraw'))) return;
    stop();
    setBusy(true);
    const snapshot = Object.fromEntries(chosenGrades.map((g) => [g, gradeCodes(useDraws.getState().codes, g)]));
    try {
      const res = heatDrawShow(chosen, lanes, entries, { order: prefs.order, usage, pins });
      await saveGrades(chosen, res.codesByGrade);
      if (!redraw || !before) setBefore(snapshot);
      setResult(res);
      setShown(0);
      setAuto(prefs.auto);
    } catch (err) {
      toast(err instanceof Error ? err.message : '抽籤存檔失敗', 'error');
    } finally {
      setBusy(false);
    }
  };

  /** 還原抽籤前：這次動到的年級換回抽之前的內容 */
  const restore = async () => {
    if (!before || busy) return;
    const ok = await confirmDialog({
      title: '還原抽籤前',
      message: '這次抽的項目會換回抽籤前的組道（沒抽過的就清空）。',
      confirmText: '還原',
      danger: true,
    });
    if (!ok) return;
    stop();
    setBusy(true);
    try {
      for (const [g, c] of Object.entries(before)) await useDraws.getState().save(Number(g), c);
      toast('已還原抽籤前的組道', 'success');
      setResult(null);
      setBefore(null);
      setShown(0);
    } catch (err) {
      toast(err instanceof Error ? err.message : '還原失敗', 'error');
    } finally {
      setBusy(false);
    }
  };

  /** 這次抽的年級公布給導師 */
  const resultGrades = [...new Set(sections.map((x) => x.block.grade))].sort((a, b) => a - b);
  const unpublished = resultGrades.filter((g) => !published[g]);
  const publish = async () => {
    if (busy || !unpublished.length) return;
    const ok = await confirmDialog({
      title: '公布給導師',
      message: `${gradeNames(unpublished)}的預賽組道公布後，導師的年級賽程就看得到（抽籤分組頁可以取消公布）。`,
      confirmText: '公布',
    });
    if (!ok) return;
    setBusy(true);
    try {
      for (const g of unpublished) await useDraws.getState().setPublished(g, true);
      toast(`已公布${gradeNames(unpublished)}的組道`, 'success');
    } catch (err) {
      toast(err instanceof Error ? err.message : '公布失敗', 'error');
    } finally {
      setBusy(false);
    }
  };

  const curIndex = rolling ? shown : shown - 1;
  const cur = curIndex >= 0 ? sections[curIndex] : undefined;

  return (
    <Stage testId="heat-show">
      <header className="flex flex-wrap items-start gap-3">
        <div className="min-w-0 flex-1">
          {meetName && <p className="text-2xl font-semibold text-violet-200">{meetName}</p>}
          <h1 className="text-4xl font-black tracking-wide sm:text-6xl" data-testid="heat-show-title">
            預賽抽籤
          </h1>
        </div>
        <div className="flex flex-wrap gap-2">
          <button
            type="button"
            onClick={toggleFullscreen}
            className="inline-flex min-h-12 items-center gap-2 rounded-2xl bg-white/15 px-4 text-xl font-bold hover:bg-white/25"
          >
            <Maximize className="size-6" aria-hidden />
            全螢幕
          </button>
          {back}
        </div>
      </header>

      {!result && (
        <section className="mt-8 space-y-6" data-testid="heat-show-setup">
          <div className="grid gap-4 rounded-3xl bg-black/25 p-5 sm:grid-cols-2">
            <label className="flex flex-col gap-2">
              <span className="text-xl font-bold text-violet-200">抽哪些項目</span>
              <select
                value={scope}
                onChange={(e) => setScope(e.target.value)}
                className="min-h-14 rounded-2xl bg-white px-3 text-2xl font-bold text-slate-900"
                data-testid="heat-show-scope"
              >
                <option value="all">全部年級（{allBlocks.length} 項）</option>
                {gradesWithBlocks.map((g) => (
                  <optgroup key={g} label={GRADES[g - 1]?.label ?? String(g)}>
                    <option value={`g:${g}`}>{GRADES[g - 1]?.label}全部</option>
                    {allBlocks
                      .filter((b) => b.grade === g)
                      .map((b) => (
                        <option key={b.key} value={`b:${b.key}`}>
                          {b.label}
                        </option>
                      ))}
                  </optgroup>
                ))}
              </select>
            </label>
            <div className="flex flex-col gap-2">
              <span className="text-xl font-bold text-violet-200">揭曉順序</span>
              <div className="grid grid-cols-2 gap-2" role="radiogroup" aria-label="揭曉順序">
                {(
                  [
                    ['grade', '依年級'],
                    ['item', '依項目'],
                  ] as const
                ).map(([id, label]) => (
                  <button
                    key={id}
                    type="button"
                    role="radio"
                    aria-checked={prefs.order === id}
                    onClick={() => setPrefs({ order: id })}
                    className={cn(
                      'min-h-14 rounded-2xl text-2xl font-bold',
                      prefs.order === id ? 'bg-yellow-400 text-violet-950' : 'bg-white/10 text-white hover:bg-white/20',
                    )}
                    data-testid={`heat-show-order-${id}`}
                  >
                    {label}
                  </button>
                ))}
              </div>
              <span className="text-base text-violet-200">
                {prefs.order === 'grade' ? '例：三年級全部項目 → 四年級全部項目…' : '例：各年級 60M → 各年級 100M → 接力…'}
              </span>
            </div>
            <PrefCheck label="自動播放" hint="揭曉一項後停 4 秒，自動揭曉下一項" checked={prefs.auto} onChange={(auto) => setPrefs({ auto })} testId="heat-show-auto-pref" />
            <PrefCheck label="音效" hint="滾動時滴答聲、揭曉時叮咚" checked={prefs.sound} onChange={(sound) => setPrefs({ sound })} testId="heat-show-sound-pref" />
          </div>
          <p className="text-2xl text-violet-100" data-testid="heat-show-summary">
            {chosen.length ? (
              <>
                {chosen.length} 個項目、{entrants} 格，每組 {lanes} 道。
                {filled > 0 && <span className="font-bold text-amber-300">已經有 {filled} 格填了組道，抽籤會換掉。</span>}
              </>
            ) : (
              '沒有要抽組道的項目（田賽不分道）。'
            )}
          </p>
          <button
            type="button"
            onClick={() => void draw(false)}
            disabled={busy || !chosen.length}
            className="inline-flex min-h-20 items-center gap-3 rounded-3xl bg-yellow-400 px-10 text-4xl font-black text-violet-950 shadow-xl hover:bg-yellow-300 disabled:opacity-50"
            data-testid="heat-show-start"
          >
            <Shuffle className="size-10" aria-hidden />
            {busy ? '抽籤中…' : '開始抽籤'}
          </button>
        </section>
      )}

      {result && !allShown && (
        <section className="mt-6 space-y-6" data-testid="heat-show-stage">
          <p className="text-2xl font-bold text-violet-200" data-testid="heat-show-progress">
            第 {Math.min(sections.length, rolling ? shown + 1 : Math.max(1, shown))} / {sections.length} 項
          </p>
          {cur ? (
            <SectionView key={`${cur.block.key}-${rolling}`} section={cur} rolling={rolling} lanes={lanes} who={who} />
          ) : (
            <div className="flex min-h-56 items-center justify-center rounded-3xl bg-black/25 text-4xl font-bold text-violet-200">
              已經抽好、存好了。按「揭曉」或「自動播放」開始
            </div>
          )}
          <div className="flex flex-wrap gap-3">
            <ShowButton primary icon={<StepForward className="size-7" aria-hidden />} onClick={revealNext} disabled={rolling || auto} testId="heat-show-next">
              {shown === 0 ? '揭曉' : '下一項'}
            </ShowButton>
            <ShowButton
              icon={auto ? <Pause className="size-7" aria-hidden /> : <Play className="size-7" aria-hidden />}
              onClick={() => setAuto((v) => !v)}
              testId="heat-show-auto"
            >
              {auto ? '暫停' : '自動播放'}
            </ShowButton>
            <ShowButton
              icon={<SkipForward className="size-7" aria-hidden />}
              onClick={() => {
                stop();
                setShown(sections.length);
              }}
              testId="heat-show-skip"
            >
              直接看結果
            </ShowButton>
          </div>
        </section>
      )}

      {result && allShown && (
        <section className="mt-8 space-y-6" data-testid="heat-show-done">
          <h2 className="text-4xl font-black text-yellow-300">抽籤結果總表</h2>
          <p className="text-xl text-violet-100" data-testid="heat-show-publish-status">
            {unpublished.length
              ? `已存檔。${gradeNames(unpublished)}還沒公布，導師看不到組道。`
              : '已存檔、已公布，導師的年級賽程看得到組道。'}
          </p>
          <div className="grid gap-4 lg:grid-cols-2">
            {sections.map((s) => (
              <SummaryCard key={s.block.key} section={s} who={who} />
            ))}
          </div>
          <div className="flex flex-wrap gap-3">
            {unpublished.length > 0 && (
              <ShowButton primary icon={<Megaphone className="size-7" aria-hidden />} onClick={() => void publish()} disabled={busy} testId="heat-show-publish">
                公布給導師
              </ShowButton>
            )}
            <ShowButton icon={<Shuffle className="size-7" aria-hidden />} onClick={() => void draw(true)} disabled={busy} testId="heat-show-redraw">
              重抽
            </ShowButton>
            {before && (
              <ShowButton icon={<RotateCcw className="size-7" aria-hidden />} onClick={() => void restore()} disabled={busy} testId="heat-show-restore">
                還原抽籤前
              </ShowButton>
            )}
          </div>
        </section>
      )}
    </Stage>
  );
}

function PrefCheck({ label, hint, checked, onChange, testId }: { label: string; hint: string; checked: boolean; onChange: (v: boolean) => void; testId: string }) {
  return (
    <label className="flex min-h-14 cursor-pointer items-center gap-3 rounded-2xl bg-white/10 px-4 py-2 hover:bg-white/15">
      <input type="checkbox" checked={checked} onChange={(e) => onChange(e.target.checked)} className="size-7 accent-yellow-400" data-testid={testId} />
      <span className="flex flex-col">
        <span className="text-2xl font-bold">{label}</span>
        <span className="text-base text-violet-200">{hint}</span>
      </span>
    </label>
  );
}

const heatsOf = (cells: HeatDrawCell[]) => [...new Set(cells.map((c) => c.heat))];
const codeText = (c: Pick<HeatDrawCell, 'heat' | 'lane'>) => (c.heat === null ? `${c.lane} 道` : `${c.heat}-${c.lane}`);

/** 揭曉中的一塊：滾動時列出參賽的班（組道數字亂跳），揭曉後依組列出各道 */
function SectionView({
  section,
  rolling,
  lanes,
  who,
}: {
  section: HeatDrawSection;
  rolling: boolean;
  lanes: number;
  who: (b: DrawBlock, c: HeatDrawCell) => string;
}) {
  const { block, cells } = section;
  const heats = heatsOf(cells);
  return (
    <div className="space-y-4 rounded-3xl bg-black/25 p-5" data-testid="heat-show-section" data-block={block.key} data-rolling={rolling ? 'true' : 'false'}>
      <h2 className="text-5xl font-black sm:text-7xl">{block.label}</h2>
      {rolling ? (
        <ul className="flex flex-wrap gap-3">
          {[...cells]
            .sort((a, b) => a.classCode.localeCompare(b.classCode))
            .map((c) => (
              <li key={c.id} className="rounded-2xl bg-white/10 px-4 py-2 text-3xl font-bold">
                <span className="tabular-nums">{c.classCode}</span> {who(block, c)}
                <RollingCode heats={heats.length} lanes={lanes} withHeat={heats.length > 1 || heats[0] !== null} />
              </li>
            ))}
        </ul>
      ) : (
        <div className={cn('grid gap-4', heats.length > 1 && 'md:grid-cols-2')}>
          {heats.map((h) => (
            <div key={String(h)} className="sd-draw-pop rounded-2xl bg-white/10 p-4">
              {h !== null && <p className="mb-2 text-3xl font-black text-yellow-300">第 {h} 組</p>}
              <ul className="space-y-1">
                {cells
                  .filter((c) => c.heat === h)
                  .map((c) => (
                    <li key={c.id} className="flex items-baseline gap-4 text-3xl font-bold" data-testid="heat-show-cell" data-code={codeText(c)}>
                      <span className="w-20 shrink-0 text-yellow-300 tabular-nums">{c.lane} 道</span>
                      <span className="tabular-nums">{c.classCode}</span>
                      <span className="min-w-0 break-all">{who(block, c)}</span>
                    </li>
                  ))}
              </ul>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

/** 滾動中的組道（每一格各自亂跳） */
function RollingCode({ heats, lanes, withHeat }: { heats: number; lanes: number; withHeat: boolean }) {
  const heat = useRollingNumber(true, Math.max(1, heats));
  const lane = useRollingNumber(true, lanes);
  return <span className="ml-3 rounded-xl bg-white/15 px-2 tabular-nums text-yellow-200">{withHeat ? `${heat}-${lane}` : `${lane} 道`}</span>;
}

/** 總表的一塊（字小一點，一頁看得到多塊） */
function SummaryCard({ section, who }: { section: HeatDrawSection; who: (b: DrawBlock, c: HeatDrawCell) => string }) {
  const { block, cells } = section;
  return (
    <div className="sd-fade-in rounded-2xl bg-black/25 p-4" data-testid="heat-show-summary-card" data-block={block.key}>
      <h3 className="mb-2 text-3xl font-black">{block.label}</h3>
      <ul className="gap-x-6 sm:columns-2">
        {cells.map((c) => (
          <li key={c.id} className="flex break-inside-avoid items-baseline gap-3 py-0.5 text-xl font-semibold">
            <span className="w-12 shrink-0 text-yellow-300 tabular-nums">{codeText(c)}</span>
            <span className="tabular-nums">{c.classCode}</span>
            <span className="min-w-0 break-all">{who(block, c)}</span>
          </li>
        ))}
      </ul>
    </div>
  );
}
