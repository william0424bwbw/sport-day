// 抽籤分組（管理者）：印空白抽籤表帶去現場抽 → 回來照紙本輸入「組-道」→ 儲存。
// 畫面排版和紙本一樣：一個項目＋性別一塊、每班一格；Enter 跳下一格，也可以整欄貼上。
// 自動檢查：同一組同一道兩班（紅）、道次超過範圍（紅）、有報名沒填（黃）、組別不在這一塊（黃）。
import { AlertTriangle, CheckCircle2, Dices, RotateCcw, Save } from 'lucide-react';
import { useEffect, useMemo, useState, type ClipboardEvent, type KeyboardEvent } from 'react';
import { classesOfGrade, GRADES } from '@shared/competition';
import {
  cellHasEntrant,
  checkDraws,
  drawBlocks,
  drawId,
  formatDrawCode,
  lanesOf,
  MAX_LANES,
  parseDrawCode,
  randomDraw,
  type DrawBlock,
  type DrawIssue,
} from '@shared/draw';
import type { RosterEntry } from '@shared/roster';
import { useDraws } from '../../stores/draws';
import { useProject } from '../../stores/project';
import { useRoster } from '../../stores/roster';
import { Segmented } from '../../components/settings/Segmented';
import { Button } from '../../ui/Button';
import { cn } from '../../ui/cn';
import { confirmDialog } from '../../ui/ConfirmDialog';
import { toast } from '../../ui/Toast';
import { DrawPrint } from './DrawPrint';

const pad = (n: number) => String(n).padStart(2, '0');
const formatTime = (ms: number) => {
  const d = new Date(ms);
  return `${d.getMonth() + 1}/${d.getDate()} ${pad(d.getHours())}:${pad(d.getMinutes())}`;
};

/** 某年級的班級：班級設定 + 名單裡有的班 */
function useGradeClasses(grade: number): string[] {
  const settings = useProject((s) => s.settings);
  const entries = useRoster((s) => s.entries);
  return useMemo(
    () => [...new Set([...classesOfGrade(settings, grade), ...entries.filter((e) => e.grade === grade).map((e) => e.classCode)])].sort(),
    [settings, entries, grade],
  );
}

/** 某年級的抽籤表 */
function useDrawBlocks(grade: number): DrawBlock[] {
  const classes = useGradeClasses(grade);
  const entries = useRoster((s) => s.entries);
  const events = useProject((s) => s.events);
  return useMemo(() => drawBlocks(grade, classes, entries, events), [grade, classes, entries, events]);
}

/** 這個年級在雲端的抽籤結果 */
const savedOfGrade = (codes: Record<string, string>, grade: number) =>
  Object.fromEntries(Object.entries(codes).filter(([id]) => id.startsWith(String(grade))));

/** 輸入 → 存檔格式（1 5 → 1-5）；看不懂的原樣保留，讓檢查標紅 */
const normalize = (raw: string) => {
  const c = parseDrawCode(raw);
  return c && c !== 'invalid' ? formatDrawCode(c) : raw.trim();
};

const sameCodes = (a: Record<string, string>, b: Record<string, string>) => {
  const ka = Object.keys(a).filter((k) => a[k]);
  const kb = Object.keys(b).filter((k) => b[k]);
  return ka.length === kb.length && ka.every((k) => normalize(a[k]) === normalize(b[k] ?? ''));
};

export function DrawEditor() {
  const settings = useProject((s) => s.settings);
  const lanes = lanesOf(settings);
  const draws = useDraws();
  const entries = useRoster((s) => s.entries);
  const [grade, setGrade] = useState(6);
  const [mode, setMode] = useState<'input' | 'print'>('input');
  const blocks = useDrawBlocks(grade);
  const saved = useMemo(() => savedOfGrade(draws.codes, grade), [draws.codes, grade]);
  // 草稿：換年級、讀到雲端資料（含儲存、復原後）時換成雲端的內容
  const token = `${grade}-${draws.version}`;
  const [state, setState] = useState({ token, draft: saved });
  if (state.token !== token) setState({ token, draft: saved });
  const draft = state.token === token ? state.draft : saved;
  const setDraft = (update: (d: Record<string, string>) => Record<string, string>) =>
    setState((s) => ({ token: s.token, draft: update(s.draft) }));
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (!useRoster.getState().loaded) void useRoster.getState().load();
    if (!useDraws.getState().loaded) void useDraws.getState().load();
  }, []);

  const dirty = !sameCodes(draft, saved);
  const check = useMemo(() => checkDraws(blocks, draft, lanes, entries), [blocks, draft, lanes, entries]);

  const pickGrade = async (n: number) => {
    if (n === grade) return;
    if (dirty) {
      const ok = await confirmDialog({ title: '還沒儲存', message: '這個年級輸入的內容還沒儲存，換年級會放棄。', confirmText: '放棄並切換', danger: true });
      if (!ok) return;
    }
    setGrade(n);
  };

  const save = async () => {
    const codes: Record<string, string> = {};
    let invalid = 0;
    for (const [id, raw] of Object.entries(draft)) {
      if (!raw.trim()) continue;
      const c = parseDrawCode(raw);
      if (!c || c === 'invalid') invalid++;
      else codes[id] = formatDrawCode(c);
    }
    if (invalid) return toast(`有 ${invalid} 格看不懂，請改成「組-道」（例如 1-5）再儲存`, 'error');
    if (check.errors) {
      const ok = await confirmDialog({
        title: '還有紅色的格子',
        message: `有 ${check.errors} 格重複或超出範圍。如果紙本就是這樣寫，可以先儲存，之後再改。`,
        confirmText: '仍要儲存',
      });
      if (!ok) return;
    }
    setBusy(true);
    try {
      const res = await draws.save(grade, codes);
      toast(`已儲存${GRADES[grade - 1].label}抽籤結果（${res.saved} 格）`, 'success');
    } catch (err) {
      toast(err instanceof Error ? err.message : '儲存失敗', 'error');
    } finally {
      setBusy(false);
    }
  };

  const undo = async () => {
    const last = draws.lastSave;
    if (!last) return;
    const ok = await confirmDialog({
      title: '復原上一次儲存',
      message: `${formatTime(last.createdAt)} 儲存的${GRADES[last.grade - 1]?.label ?? ''}抽籤結果，會換回儲存前的內容。`,
      confirmText: '復原',
      danger: true,
    });
    if (!ok) return;
    try {
      const res = await draws.undo();
      toast(`已復原${GRADES[res.grade - 1]?.label ?? ''}（${res.restored} 格）`, 'success');
    } catch (err) {
      toast(err instanceof Error ? err.message : '復原失敗', 'error');
    }
  };

  const computerDraw = async (block: DrawBlock) => {
    const filled = block.classes.some((c) => draft[drawId(c, block.item, block.gender, block.slot)]);
    const ok = await confirmDialog({
      title: `電腦抽籤：${block.label}`,
      message: `${filled ? '這一塊已經填的會被換掉。' : ''}備用：來不及現場抽時才用。抽完要按「儲存」才會生效。`,
      confirmText: '抽籤',
    });
    if (!ok) return;
    const ids = block.classes.map((c) => drawId(c, block.item, block.gender, block.slot));
    const drawn = randomDraw(block, lanes, entries);
    setDraft((d) => {
      const next = { ...d };
      for (const id of ids) delete next[id];
      return { ...next, ...drawn };
    });
  };

  const setLanes = (n: number) => useProject.getState().updateSettings({ drawLanes: Math.max(1, Math.min(MAX_LANES, n)) });

  return (
    <div className="space-y-4" data-testid="draw-editor">
      <div className="flex flex-wrap items-center gap-1.5" role="group" aria-label="選擇年級">
        {GRADES.map((g) => (
          <button
            key={g.n}
            type="button"
            onClick={() => pickGrade(g.n)}
            aria-pressed={grade === g.n}
            className={cn(
              'min-h-10 rounded-xl border px-3 text-sm font-bold',
              grade === g.n ? 'border-blue-600 bg-blue-600 text-white' : 'border-slate-300 bg-white text-slate-700 hover:bg-slate-50',
            )}
          >
            {g.label}
          </button>
        ))}
        <label className="ml-auto flex items-center gap-1.5 text-sm font-semibold text-slate-700">
          每組
          <input
            type="number"
            inputMode="numeric"
            min={1}
            max={MAX_LANES}
            value={lanes}
            onChange={(e) => setLanes(Number(e.target.value) || 1)}
            aria-label="每組幾道"
            className="h-10 w-14 rounded-lg border border-slate-300 text-center text-base font-bold tabular-nums"
          />
          道
        </label>
      </div>

      <Segmented
        label="抽籤分組"
        value={mode}
        options={[
          { id: 'input', label: '輸入抽籤結果' },
          { id: 'print', label: '列印抽籤表' },
        ]}
        onChange={setMode}
      />

      {blocks.length === 0 ? (
        <p className="rounded-xl border border-dashed border-slate-300 p-6 text-center text-sm text-slate-500">
          {GRADES[grade - 1].label}沒有要抽道次的項目（田賽不分道）。
        </p>
      ) : mode === 'print' ? (
        <DrawPrint grade={grade} codes={draft} />
      ) : (
        <>
          <div className="flex flex-wrap items-center gap-2">
            <Button variant="primary" icon={<Save className="size-4" />} onClick={save} disabled={busy || !dirty}>
              {busy ? '儲存中…' : '儲存'}
            </Button>
            {draws.lastSave && (
              <Button size="sm" icon={<RotateCcw className="size-3.5" />} onClick={undo}>
                復原上一次儲存
              </Button>
            )}
            <DrawStatus errors={check.errors} missing={check.missing} dirty={dirty} />
          </div>
          <p className="text-xs text-slate-500">
            照紙本一格一格打「組-道」，例如 1-5（也可以只打 15），按 Enter 跳下一格；從試算表複製一整欄，貼在第一格會往下填。
            {entries.length === 0 && ' 名單還沒匯入：項目先依預設列出，匯入後會自動照名單調整。'}
          </p>
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3" data-testid="draw-blocks">
            {blocks.map((b) => (
              <DrawBlockCard
                key={b.key}
                block={b}
                draft={draft}
                issues={check.issues}
                entries={entries}
                onChange={(patch) => setDraft((d) => ({ ...d, ...patch }))}
                onComputerDraw={() => computerDraw(b)}
              />
            ))}
          </div>
        </>
      )}
    </div>
  );
}

function DrawStatus({ errors, missing, dirty }: { errors: number; missing: number; dirty: boolean }) {
  return (
    <span className="flex flex-wrap items-center gap-x-3 gap-y-1 text-sm" data-testid="draw-status">
      {errors > 0 && (
        <span className="inline-flex items-center gap-1 font-bold text-red-700">
          <AlertTriangle className="size-4" aria-hidden />
          {errors} 格有問題
        </span>
      )}
      {missing > 0 && <span className="font-semibold text-amber-700">還有 {missing} 格沒填</span>}
      {errors === 0 && missing === 0 && (
        <span className="inline-flex items-center gap-1 font-semibold text-emerald-700">
          <CheckCircle2 className="size-4" aria-hidden />
          檢查沒問題
        </span>
      )}
      {dirty && <span className="text-slate-500">（還沒儲存）</span>}
    </span>
  );
}

/** 焦點移到抽籤表的下一格（依畫面順序） */
function focusNext(from: HTMLElement, step = 1) {
  const inputs = [...document.querySelectorAll<HTMLInputElement>('[data-draw-input]')];
  const i = inputs.indexOf(from as HTMLInputElement);
  const next = inputs[i + step];
  if (next) {
    next.focus();
    next.select();
  }
}

function DrawBlockCard({
  block,
  draft,
  issues,
  entries,
  onChange,
  onComputerDraw,
}: {
  block: DrawBlock;
  draft: Record<string, string>;
  issues: Record<string, DrawIssue>;
  entries: RosterEntry[];
  onChange: (patch: Record<string, string>) => void;
  onComputerDraw: () => void;
}) {
  const ids = block.classes.map((c) => drawId(c, block.item, block.gender, block.slot));

  const onKeyDown = (e: KeyboardEvent<HTMLInputElement>) => {
    if (e.key === 'Enter' || e.key === 'ArrowDown') {
      e.preventDefault();
      focusNext(e.currentTarget, 1);
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      focusNext(e.currentTarget, -1);
    }
  };

  // 貼上多行：從這一格往下填（同一塊內）
  const onPaste = (e: ClipboardEvent<HTMLInputElement>, index: number) => {
    const lines = e.clipboardData.getData('text').split(/\r?\n/).map((s) => s.split('\t').pop()!.trim());
    while (lines.length && !lines[lines.length - 1]) lines.pop();
    if (lines.length < 2) return;
    e.preventDefault();
    const patch: Record<string, string> = {};
    lines.forEach((v, k) => {
      const id = ids[index + k];
      if (id) patch[id] = normalize(v);
    });
    onChange(patch);
  };

  const tone =
    block.gender === '男' ? 'border-sky-200 bg-sky-50 text-sky-900' : block.gender === '女' ? 'border-pink-200 bg-pink-50 text-pink-900' : 'border-emerald-200 bg-emerald-50 text-emerald-900';

  return (
    <section className="overflow-hidden rounded-xl border border-slate-200 bg-white" data-testid="draw-block" aria-label={block.label}>
      <header className={cn('flex items-center gap-2 border-b px-2.5 py-1.5', tone)}>
        <h3 className="min-w-0 flex-1 truncate text-sm font-bold">{block.label}</h3>
        <button
          type="button"
          onClick={onComputerDraw}
          title="電腦抽籤（備用）"
          aria-label={`${block.label} 電腦抽籤`}
          className="inline-flex h-8 shrink-0 items-center gap-1 rounded-lg px-1.5 text-xs font-semibold text-current opacity-70 hover:bg-white/70 hover:opacity-100"
        >
          <Dices className="size-3.5" aria-hidden />
          電腦抽
        </button>
      </header>
      <table className="w-full text-sm">
        <thead className="sr-only">
          <tr>
            <th>班級</th>
            <th>分組道次</th>
          </tr>
        </thead>
        <tbody className="divide-y divide-slate-100">
          {block.classes.map((cls, i) => {
            const id = ids[i];
            const issue = issues[id];
            const entrant = cellHasEntrant(block, cls, entries);
            return (
              <tr key={cls} className={cn(entrant === false && 'bg-slate-50')}>
                <th scope="row" className="w-14 px-2.5 py-1 text-left font-mono font-bold text-slate-700 tabular-nums">
                  {cls}
                </th>
                <td className="px-1.5 py-1">
                  <input
                    data-draw-input
                    data-testid={`draw-${id}`}
                    value={draft[id] ?? ''}
                    placeholder={entrant === false ? '沒報' : ''}
                    onChange={(e) => onChange({ [id]: e.target.value })}
                    onBlur={(e) => e.target.value && onChange({ [id]: normalize(e.target.value) })}
                    onKeyDown={onKeyDown}
                    onPaste={(e) => onPaste(e, i)}
                    inputMode="numeric"
                    autoComplete="off"
                    aria-label={`${block.label} ${cls}`}
                    aria-invalid={issue?.level === 'error' || undefined}
                    title={issue?.message}
                    className={cn(
                      'h-9 w-full rounded-lg border px-2 text-center font-mono text-base font-bold tabular-nums placeholder:text-xs placeholder:font-normal placeholder:text-slate-400',
                      issue?.level === 'error'
                        ? 'border-red-400 bg-red-50 text-red-800'
                        : issue?.level === 'warn' && draft[id]
                          ? 'border-amber-400 bg-amber-50 text-amber-900'
                          : issue?.level === 'warn'
                            ? 'border-amber-300 bg-white'
                            : 'border-slate-300 bg-white text-slate-900',
                    )}
                  />
                  {issue && draft[id] && (
                    <p className={cn('mt-0.5 text-[11px] leading-tight', issue.level === 'error' ? 'text-red-700' : 'text-amber-700')}>
                      {issue.message}
                    </p>
                  )}
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </section>
  );
}
