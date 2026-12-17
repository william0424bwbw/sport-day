// 總錦標（年級畫面的「總錦標」）：選的年級全部班級的積分排名（沒得分的也列），橫條圖。
// 只算已公布的決賽；同分依金、銀、銅牌數比（TIEBREAK_NOTE）。前四名標冠軍、亞軍、季軍、殿軍。
// 資料更新、名次改變時，各班的列滑到新位置（FLIP：先量位置、用 transform 從舊位置滑過去，約 600ms），長條長到新長度；
// 系統設定「減少動態效果」時不做動畫。
// 2026-12-16：管理者可以把總錦標關起來（settings.championHidden），關著時導師、沒登入的人只看到「大會計算中」（單項成績照常）；
//   閉幕頒獎時再按「公布總錦標」打開。
// 管理者、成績公布、頒獎・司令台的組別照常看得到（唱名要用）。只是畫面不顯示，各項成績本來就公開。
import { ArrowDown, ArrowUp, Trophy } from 'lucide-react';
import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { formatPoints, GRADES, scoringRulesOf, TIEBREAK_NOTE } from '@shared/competition';
import { championBoard, championTitle } from '@shared/resultBoard';
import type { ClassRank } from '@shared/results';
import { useProject } from '../../stores/project';
import { saveSettings, useStaffIdentity } from '../../stores/staff';
import { confirmDialog } from '../../ui/ConfirmDialog';
import { useResults } from '../../stores/results';
import { cn } from '../../ui/cn';
import { useClassesByGrade, useUnitDefs } from '../results/resultData';
import { RefreshBar } from './RefreshBar';

/** 長條顏色（單一系列：資料視覺化預設色盤第 1 色） */
const BAR_COLOR = '#2a78d6';
const MOVE_MS = 600;

const reducedMotion = () => typeof window !== 'undefined' && window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;

export function ChampionBoard({ grade, gradeLabel, classCode }: { grade: number; gradeLabel: string; classCode: string | null }) {
  const defs = useUnitDefs();
  const units = useResults((s) => s.units);
  const loaded = useResults((s) => s.loaded);
  const settings = useProject((s) => s.settings);
  const classesByGrade = useClassesByGrade();
  const who = useStaffIdentity();
  const published = settings?.championHidden !== true;
  const canPeek = who.admin || who.jobs.includes('awards') || who.jobs.includes('ceremony');
  const rules = useMemo(() => scoringRulesOf(settings), [settings]);
  const list = useMemo(() => Object.values(units), [units]);
  const board = useMemo(() => championBoard(grade, defs, list, rules, classesByGrade[grade] ?? []), [grade, defs, list, rules, classesByGrade]);
  // 全校：各年級的冠軍
  const overview = useMemo(
    () =>
      GRADES.map((g) => ({ g, b: championBoard(g.n, defs, list, rules, classesByGrade[g.n] ?? []) })).filter(
        ({ b }) => b.ranking.length > 0 || b.total > 0,
      ),
    [defs, list, rules, classesByGrade],
  );

  return (
    <div className="space-y-3" data-testid="champion-board">
      <RefreshBar>
        <p className="text-sm font-semibold text-slate-700" data-testid="champion-progress">
          {gradeLabel}：{board.published} 個項目已公布 / 共 {board.total} 個
        </p>
      </RefreshBar>

      {(!published ? canPeek : who.admin) ? (
        <ChampionGate admin={who.admin} published={published} />
      ) : !published ? (
        <p className="rounded-2xl border border-dashed border-amber-300 bg-amber-50 p-6 text-center text-lg font-bold text-amber-900" data-testid="champion-hidden">
          大會計算中，閉幕典禮公布
        </p>
      ) : null}

      {!published && !canPeek ? null : !loaded ? (
        <p className="rounded-2xl border border-dashed border-slate-300 p-6 text-center text-sm text-slate-500">讀取成績中…</p>
      ) : board.ranking.length === 0 ? (
        <p className="rounded-2xl border border-dashed border-slate-300 p-6 text-center text-sm text-slate-500" data-testid="board-empty">
          {gradeLabel}還沒有班級資料
        </p>
      ) : (
        <RankingChart key={grade} ranking={board.ranking} classCode={classCode} gradeLabel={gradeLabel} />
      )}

      <div className="space-y-1 rounded-xl bg-slate-100 px-3 py-2 text-xs leading-relaxed text-slate-600" data-testid="champion-note">
        <p>只計算已公布的決賽成績；預賽不計分。同名次時，把並列者佔掉的名次分數加起來平均分攤（例：三人並列第 1，第 1～3 名的分數加起來三人平分），顯示到小數第 2 位。</p>
        <p>{TIEBREAK_NOTE}</p>
      </div>

      {(published || canPeek) && overview.length > 1 && (
        <section className="rounded-2xl border border-slate-200 bg-white p-3 shadow-sm" aria-label="全校各年級冠軍" data-testid="champion-overview">
          <h3 className="mb-2 flex items-center gap-1.5 text-sm font-bold text-slate-800">
            <Trophy className="size-4 text-amber-600" aria-hidden />
            全校各年級冠軍
          </h3>
          <ul className="grid grid-cols-2 gap-1.5 sm:grid-cols-3">
            {overview.map(({ g, b }) => {
              const winners = b.ranking.filter((c) => c.rank === 1 && c.points > 0);
              return (
                <li key={g.n} className={cn('rounded-lg px-2 py-1.5 text-sm', g.n === grade ? 'bg-blue-50 ring-1 ring-blue-200' : 'bg-slate-50')}>
                  <span className="block text-xs font-semibold text-slate-500">{g.label}</span>
                  {winners.length ? (
                    <span className="font-bold text-slate-900 tabular-nums">
                      {winners.map((w) => w.classCode).join('、')}
                      <span className="ml-1 text-xs font-semibold text-slate-500">{formatPoints(winners[0].points)} 分</span>
                    </span>
                  ) : (
                    <span className="text-xs text-slate-400">還沒有成績</span>
                  )}
                </li>
              );
            })}
          </ul>
        </section>
      )}
    </div>
  );
}

/** 名次比上一次讀到的資料進步（正數）或退步（負數）幾名 */
function movesOf(prev: Map<string, number> | null, ranking: ClassRank[]): Record<string, number> {
  const out: Record<string, number> = {};
  if (!prev) return out;
  for (const c of ranking) {
    const before = prev.get(c.classCode);
    if (before !== undefined && before !== c.rank) out[c.classCode] = before - c.rank;
  }
  return out;
}

function RankingChart({ ranking, classCode, gradeLabel }: { ranking: ClassRank[]; classCode: string | null; gradeLabel: string }) {
  const order = ranking.map((c) => `${c.classCode}:${c.rank}`).join(',');
  // 名次變動：資料換了（順序或名次不同）才重算，保留到下一次變動
  const [track, setTrack] = useState(() => ({ order, ranks: new Map(ranking.map((c) => [c.classCode, c.rank])), moves: {} as Record<string, number> }));
  if (track.order !== order) {
    setTrack({ order, ranks: new Map(ranking.map((c) => [c.classCode, c.rank])), moves: movesOf(track.ranks, ranking) });
  }

  // 長條第一次出現時從 0 長出來
  const [grown, setGrown] = useState(false);
  useEffect(() => {
    const id = requestAnimationFrame(() => setGrown(true));
    return () => cancelAnimationFrame(id);
  }, []);

  // FLIP：記住每一列上次的位置，順序改變後從舊位置滑到新位置
  const listRef = useRef<HTMLOListElement>(null);
  const positions = useRef(new Map<string, number>());
  const sequence = ranking.map((c) => c.classCode).join(',');
  useLayoutEffect(() => {
    const el = listRef.current;
    if (!el) return;
    const items = [...el.querySelectorAll<HTMLElement>('[data-class]')];
    const next = new Map(items.map((it) => [it.dataset.class!, it.offsetTop]));
    if (!reducedMotion()) {
      for (const it of items) {
        const before = positions.current.get(it.dataset.class!);
        const dy = before === undefined ? 0 : before - it.offsetTop;
        if (!dy) continue;
        it.style.transition = 'none';
        it.style.transform = `translateY(${dy}px)`;
        it.getBoundingClientRect(); // 強制套用起點位置
        it.style.transition = `transform ${MOVE_MS}ms cubic-bezier(0.2, 0.8, 0.2, 1)`;
        it.style.transform = '';
      }
    }
    positions.current = next;
  }, [sequence]);

  const max = Math.max(1, ...ranking.map((c) => c.points));

  return (
    <ol
      ref={listRef}
      className="relative divide-y divide-slate-100 overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-sm"
      aria-label={`${gradeLabel}總錦標排名`}
      data-testid="champion-list"
    >
      {ranking.map((c) => {
        const own = c.classCode === classCode;
        const title = championTitle(c);
        const move = track.moves[c.classCode] ?? 0;
        const pct = grown ? (c.points / max) * 100 : 0;
        const summary = `第 ${c.rank} 名 ${c.classCode}${title ? `（${title}）` : ''}：${formatPoints(c.points)} 分，金牌 ${c.gold}、銀牌 ${c.silver}、銅牌 ${c.bronze}`;
        return (
          <li
            key={c.classCode}
            data-class={c.classCode}
            data-testid="champion-row"
            data-rank={c.rank}
            data-points={c.points}
            data-own={own || undefined}
            title={summary}
            className={cn('relative grid grid-cols-[2rem_4.75rem_minmax(0,1fr)] items-center gap-x-2 px-3 py-2.5', own ? 'bg-amber-50' : 'bg-white')}
          >
            <span
              className={cn(
                'inline-flex size-8 items-center justify-center rounded-full text-base font-black tabular-nums',
                title === '冠軍' ? 'bg-amber-300 text-amber-950' : title ? 'bg-slate-200 text-slate-900' : 'bg-slate-100 text-slate-600',
              )}
              data-testid="champion-rank"
            >
              {c.rank}
            </span>
            <span className="min-w-0">
              <span className="flex items-center gap-1">
                <span className="text-base font-bold text-slate-900 tabular-nums">{c.classCode}</span>
                {own && <span className="rounded bg-amber-200 px-1 text-[11px] font-bold text-amber-900">本班</span>}
              </span>
              <span className="flex items-center gap-1 text-xs">
                {title && (
                  <span className="font-bold text-amber-800" data-testid="champion-title">
                    {title}
                  </span>
                )}
                {move !== 0 && (
                  <span
                    className={cn('inline-flex items-center font-bold', move > 0 ? 'text-emerald-700' : 'text-slate-500')}
                    data-testid="champion-move"
                  >
                    {move > 0 ? <ArrowUp className="size-3" aria-hidden /> : <ArrowDown className="size-3" aria-hidden />}
                    {Math.abs(move)}
                    <span className="sr-only">{move > 0 ? '名上升' : '名下降'}</span>
                  </span>
                )}
              </span>
            </span>
            <span className="min-w-0">
              <span className="relative mr-14 block h-5 border-l border-slate-300">
                <span
                  className="absolute inset-y-0 left-0 rounded-r-[4px] transition-[width] duration-700 ease-out motion-reduce:transition-none"
                  style={{ width: `${pct}%`, backgroundColor: BAR_COLOR }}
                  aria-hidden
                />
                <span
                  className="absolute top-1/2 -translate-y-1/2 pl-1.5 text-sm font-bold whitespace-nowrap text-slate-900 tabular-nums transition-[left] duration-700 ease-out motion-reduce:transition-none"
                  style={{ left: `${pct}%` }}
                  data-testid="champion-points"
                >
                  {formatPoints(c.points)} 分
                </span>
              </span>
              <span className="mt-1 block text-xs text-slate-500 tabular-nums" data-testid="champion-medals">
                金 {c.gold}・銀 {c.silver}・銅 {c.bronze}
              </span>
            </span>
          </li>
        );
      })}
    </ol>
  );
}

/** 管理者：關起來（導師看到「大會計算中」）／公布；關著時各組只看到說明 */
function ChampionGate({ admin, published }: { admin: boolean; published: boolean }) {
  const toggle = async () => {
    const ok = await confirmDialog(
      published
        ? { title: '把總錦標關起來？', message: '導師和沒登入的人會改看到「大會計算中」，單項成績照常可以查。閉幕頒獎時再按「公布總錦標」。', confirmText: '關起來', danger: true }
        : { title: '公布總錦標？', message: '公布後，導師和所有人都看得到各年級的總錦標排名。', confirmText: '公布' },
    );
    // 現在公開 → 關起來；現在關著 → 公布（清掉 championHidden）
    if (ok) await saveSettings({ championHidden: published ? true : undefined });
  };
  return (
    <div
      className={cn(
        'flex flex-wrap items-center gap-2 rounded-xl border px-3 py-2 text-sm',
        published ? 'border-slate-200 bg-white text-slate-700' : 'border-amber-300 bg-amber-50 text-amber-900',
      )}
      data-testid="champion-gate"
    >
      <span className="min-w-0 flex-1">
        {published ? '導師現在看得到總錦標。' : '總錦標關起來了：導師看到的是「大會計算中」。'}
      </span>
      {admin && (
        <button
          type="button"
          onClick={() => void toggle()}
          className={cn(
            'min-h-10 rounded-lg px-3 font-bold',
            published ? 'border border-amber-400 bg-white text-amber-800 hover:bg-amber-50' : 'bg-emerald-600 text-white hover:bg-emerald-700',
          )}
          data-testid="champion-publish"
        >
          {published ? '關起來（大會計算中）' : '公布總錦標'}
        </button>
      )}
    </div>
  );
}
