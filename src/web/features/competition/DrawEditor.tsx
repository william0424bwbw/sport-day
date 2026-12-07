// 抽籤分組（管理者）：印空白抽籤表帶去現場抽 → 回來照紙本輸入「組-道」→ 儲存。
// 畫面排版和紙本一樣：一個項目＋性別一塊、每班一格；Enter 跳下一格，也可以整欄貼上。
// 大隊接力另外輸入各班棒子／號碼衣顏色和每班人數（存在專案設定 settings.bigRelay，和抽籤結果一起按「儲存」）。
// 4×100 接力每一隊另外輸入號碼背心顏色（settings.relayBibs，和大隊接力的背心不同；印在 400 接力記錄表）。
// 對列接力（一、二年級）不抽籤：只輸入各班顏色、每班人數（同樣存在 settings.bigRelay 的那個年級，顏色放 baton）。
// 個人徑賽一班兩位都列在同一塊，旁邊寫姓名（管理者看到全名）。
// 自動檢查：同一組同一道兩班（紅）、道次超過範圍（紅）、有報名沒填（黃）；整塊填好後，同班兩位同一組、人少的組用了平常不用的道（黃）。
// 「人少的組用哪幾道」存在專案設定 settings.drawLaneUsage（見 shared/draw.ts 的 lanesForSize），電腦抽籤也照這個排道。
import { AlertTriangle, CheckCircle2, Dices, EyeOff, Lock, LockOpen, Megaphone, RotateCcw, Save, Sparkles, Trash2 } from 'lucide-react';
import { useEffect, useMemo, useState, type ClipboardEvent, type KeyboardEvent } from 'react';
import { useNavigate, useSearchParams } from 'react-router';
import {
  BIG_RELAY_COLOR_MAX,
  BIG_RELAY_COUNT_MAX,
  bigRelayOf,
  bigRelaySetting,
  RELAY_BIB_MAX,
  relayBibsOf,
  classesOfGrade,
  GRADES,
  type BigRelayGrade,
} from '@shared/competition';
import {
  BIG_RELAY,
  CLASS_RELAY,
  isTeamRelay,
  classRelayGrades,
  cellHasEntrant,
  checkDraws,
  defaultLaneUsage,
  drawBlocks,
  drawRowName,
  formatDrawCode,
  laneListText,
  lanesForSize,
  lanesOf,
  laneUsageOf,
  heatPinsOf,
  heatSizes,
  MAX_LANES,
  parseDrawCode,
  randomDraw,
  type DrawBlock,
  type DrawIssue,
  type HeatPins,
  type LaneUsage,
  gradeOfDrawId,
} from '@shared/draw';
import type { RosterEntry } from '@shared/roster';
import { isDrawLocked, useDraws } from '../../stores/draws';
import { useProject } from '../../stores/project';
import { saveSettings } from '../../stores/staff';
import { useRoster } from '../../stores/roster';
import { Segmented } from '../../components/settings/Segmented';
import { Button } from '../../ui/Button';
import { cn } from '../../ui/cn';
import { confirmDialog } from '../../ui/ConfirmDialog';
import { toast } from '../../ui/Toast';
import { autoBackup } from '../admin/autoBackup';
import { DrawPrint } from './DrawPrint';
import { mergeCodes, mergeRelay } from './draftMerge';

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

/** 接力背心顏色有沒有改（空白、前後空格不算） */
const sameBibs = (a: Record<string, string>, b: Record<string, string>) => {
  const ids = new Set([...Object.keys(a), ...Object.keys(b)]);
  return [...ids].every((id) => (a[id] ?? '').trim() === (b[id] ?? '').trim());
};

const EMPTY_RELAY: BigRelayGrade = { count: null, colors: {} };

/** 大隊接力設定有沒有改（空白、前後空格不算） */
const sameRelay = (a: BigRelayGrade, b: BigRelayGrade) => {
  const x = bigRelaySetting(a);
  const y = bigRelaySetting(b);
  if (x.count !== y.count) return false;
  const cls = new Set([...Object.keys(x.colors ?? {}), ...Object.keys(y.colors ?? {})]);
  return [...cls].every((c) => x.colors?.[c]?.baton === y.colors?.[c]?.baton && x.colors?.[c]?.bib === y.colors?.[c]?.bib);
};

export function DrawEditor() {
  const settings = useProject((s) => s.settings);
  const lanes = lanesOf(settings);
  const usage = useMemo(() => laneUsageOf(settings), [settings]);
  const pins = useMemo(() => heatPinsOf(settings), [settings]);
  const draws = useDraws();
  const entries = useRoster((s) => s.entries);
  // ?grade=1：從其他頁面（例如列印前檢查的「去抽籤分組」）直接打開某個年級
  const [params] = useSearchParams();
  const [grade, setGrade] = useState(() => {
    const n = Number(params.get('grade'));
    return GRADES.some((g) => g.n === n) ? n : 6;
  });
  const [mode, setMode] = useState<'input' | 'print'>('input');
  const blocks = useDrawBlocks(grade);
  const events = useProject((s) => s.events);
  const classRelay = useMemo(() => classRelayGrades(events).includes(grade), [events, grade]);
  const gradeClasses = useGradeClasses(grade);
  const saved = useMemo(() => savedOfGrade(draws.codes, grade), [draws.codes, grade]);
  const savedRelay = useMemo(() => bigRelayOf(settings)[grade] ?? EMPTY_RELAY, [settings, grade]);
  // 4×100 接力各隊背心顏色（settings.relayBibs；和大隊接力的背心分開）
  const savedBibs = useMemo(() => savedOfGrade(relayBibsOf(settings), grade), [settings, grade]);
  // 草稿：換年級時換成雲端的內容；同一個年級讀到雲端資料（剛打開時讀完、別人存了、儲存、復原後）時，
  // 自己改過還沒存的格子保留，其他換成雲端的（見 draftMerge.ts；網路慢時才不會把輸入到一半的洗掉）
  const token = `${grade}-${draws.version}-${JSON.stringify(bigRelaySetting(savedRelay))}-${JSON.stringify(savedBibs)}`;
  const fresh = { token, grade, base: saved, draft: saved, baseRelay: savedRelay, relay: savedRelay, baseBibs: savedBibs, bibs: savedBibs };
  const [state, setState] = useState(fresh);
  const current =
    state.token === token
      ? state
      : state.grade !== grade
        ? fresh
        : {
            ...fresh,
            draft: mergeCodes(state.base, state.draft, saved),
            relay: mergeRelay(state.baseRelay, state.relay, savedRelay),
            bibs: mergeCodes(state.baseBibs, state.bibs, savedBibs),
          };
  if (current !== state) setState(current);
  const { draft, relay, bibs } = current;
  const setDraft = (update: (d: Record<string, string>) => Record<string, string>) =>
    setState((s) => ({ ...s, draft: update(s.draft) }));
  const setRelay = (update: (r: BigRelayGrade) => BigRelayGrade) => setState((s) => ({ ...s, relay: update(s.relay) }));
  const setBib = (id: string, value: string) => setState((s) => ({ ...s, bibs: { ...s.bibs, [id]: value } }));
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (!useRoster.getState().loaded) void useRoster.getState().load();
    if (!useDraws.getState().loaded) void useDraws.getState().load();
  }, []);

  const codesDirty = !sameCodes(draft, saved);
  const relayDirty = !sameRelay(relay, savedRelay);
  const bibsDirty = !sameBibs(bibs, savedBibs);
  const dirty = codesDirty || relayDirty || bibsDirty;
  const check = useMemo(() => checkDraws(blocks, draft, lanes, entries, usage, pins), [blocks, draft, lanes, entries, usage, pins]);

  const publishedAt = draws.published[grade];
  const locked = isDrawLocked(draws, grade);
  const undoLocked = !!draws.lastSave && isDrawLocked(draws, draws.lastSave.grade);
  /** 解除鎖定（已公布的年級預設鎖住，避免不小心改到或重抽；只在這台裝置、重新整理或再按公布就會再鎖住） */
  const unlock = async () => {
    const label = GRADES[grade - 1].label;
    const ok = await confirmDialog({
      title: `解除${label}的鎖定`,
      message: `${label}的組道已經公布給導師。解除鎖定後可以修改或重抽，導師會立刻看到新的組道。確定要解除嗎？`,
      confirmText: '解除鎖定',
      cancelText: '不要改',
      danger: true,
    });
    if (ok) draws.unlock(grade);
  };
  /** 公布／取消公布這個年級的組道（導師看不看得到） */
  const togglePublish = async () => {
    const on = !publishedAt;
    if (on && dirty) {
      toast('還有沒儲存的內容，請先儲存再公布', 'error');
      return;
    }
    const label = GRADES[grade - 1].label;
    const ok = await confirmDialog({
      title: on ? '公布給導師' : '取消公布',
      message: on
        ? `${label}的預賽組道公布後，導師的年級賽程就看得到；之後再改、再抽，導師會立刻看到新的。`
        : `${label}的預賽組道會先收起來，導師看不到，直到再按公布。`,
      confirmText: on ? '公布' : '取消公布',
      danger: !on,
    });
    if (!ok) return;
    try {
      await draws.setPublished(grade, on);
      toast(on ? `已公布${label}的組道` : `已取消公布${label}的組道`, 'success');
    } catch (err) {
      toast(err instanceof Error ? err.message : '操作失敗', 'error');
    }
  };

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
    if (codesDirty && check.errors) {
      const ok = await confirmDialog({
        title: '還有紅色的格子',
        message: `有 ${check.errors} 格重複或超出範圍。如果紙本就是這樣寫，可以先儲存，之後再改。`,
        confirmText: '仍要儲存',
      });
      if (!ok) return;
    }
    setBusy(true);
    try {
      // 大隊接力顏色、人數存在專案設定（先存：抽籤儲存後草稿會換成雲端內容）
      if (relayDirty) {
        const all = { ...((settings?.bigRelay as Record<string, unknown> | undefined) ?? {}) };
        const value = bigRelaySetting(relay);
        if (Object.keys(value).length) all[String(grade)] = value;
        else delete all[String(grade)];
        if (!(await saveSettings({ bigRelay: all }))) return;
      }
      if (bibsDirty) {
        const all = Object.fromEntries(Object.entries(relayBibsOf(settings)).filter(([id]) => !id.startsWith(String(grade))));
        for (const [id, v] of Object.entries(bibs)) if (v.trim()) all[id] = v.trim().slice(0, RELAY_BIB_MAX);
        if (!(await saveSettings({ relayBibs: all }))) return;
      }
      if (codesDirty) {
        const res = await draws.save(grade, codes);
        toast(`已儲存${GRADES[grade - 1].label}抽籤結果（${res.saved} 格）`, 'success');
      } else if (relayDirty) toast(`已儲存${GRADES[grade - 1].label}${classRelay ? CLASS_RELAY : BIG_RELAY}的顏色與人數`, 'success');
      else toast(`已儲存${GRADES[grade - 1].label}4×100接力的背心顏色`, 'success');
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

  /** 清空這個年級的組道（正式抽籤前從空白開始；使用者 11/29）。已公布的一起取消公布；可以「復原上一次儲存」 */
  const savedCount = Object.keys(saved).length;
  const clearGrade = async () => {
    const label = GRADES[grade - 1].label;
    const ok = await confirmDialog({
      title: `清空${label}的組道`,
      message: `${label}已存的 ${savedCount} 格組道會全部清掉${publishedAt ? '，也會取消公布（導師看不到）' : ''}。名單不會動。清錯了可以按「復原上一次儲存」。`,
      confirmText: '清空',
      cancelText: '不要改',
      danger: true,
    });
    if (!ok || !(await autoBackup('clear-grade'))) return;
    setBusy(true);
    try {
      await draws.save(grade, {});
      if (publishedAt) await draws.setPublished(grade, false);
      toast(`已清空${label}的組道`, 'success');
    } catch (err) {
      toast(err instanceof Error ? err.message : '清空失敗', 'error');
    } finally {
      setBusy(false);
    }
  };

  /** 清空全部年級（正式抽籤前一次從空白開始）：已公布的要先同意解除鎖定；全部取消公布 */
  const gradesWithCodes = GRADES.map((g) => g.n).filter((n) => Object.keys(draws.codes).some((id) => gradeOfDrawId(id) === n));
  const clearAll = async () => {
    if (dirty) {
      const ok = await confirmDialog({ title: '還沒儲存', message: '這個年級輸入的內容還沒儲存，清空全部會放棄。', confirmText: '放棄並繼續', danger: true });
      if (!ok) return;
    }
    const names = (ns: number[]) => ns.map((n) => GRADES[n - 1].label).join('、');
    const lockedGrades = gradesWithCodes.filter((n) => isDrawLocked(draws, n));
    if (lockedGrades.length) {
      const ok = await confirmDialog({
        title: '有年級已公布、已鎖定',
        message: `${names(lockedGrades)}已經公布、鎖定中。要一起解除鎖定並清空嗎？`,
        confirmText: '解除鎖定',
        cancelText: '不要改',
        danger: true,
      });
      if (!ok) return;
    }
    const total = Object.keys(draws.codes).length;
    const ok = await confirmDialog({
      title: '清空全部年級的組道',
      message: `${names(gradesWithCodes)}共 ${total} 格組道會全部清掉，已公布的也會取消公布。名單不會動。「復原上一次儲存」只能救回最後清的那個年級，清空前請先備份。`,
      confirmText: '全部清空',
      cancelText: '不要改',
      danger: true,
    });
    if (!ok || !(await autoBackup('clear-all'))) return;
    setBusy(true);
    try {
      for (const n of gradesWithCodes) {
        await draws.save(n, {});
        if (useDraws.getState().published[n]) await draws.setPublished(n, false);
      }
      toast(`已清空${names(gradesWithCodes)}的組道`, 'success');
    } catch (err) {
      toast(err instanceof Error ? err.message : '清空失敗', 'error');
    } finally {
      setBusy(false);
    }
  };

  const computerDraw = async (block: DrawBlock) => {
    const ids = block.rows.map((r) => r.id);
    const filled = ids.some((id) => draft[id]);
    const ok = await confirmDialog({
      title: `電腦抽籤：${block.label}`,
      message: `${filled ? '這一塊已經填的會被換掉。' : ''}備用：來不及現場抽時才用。全部的人一起平均分組（每組最多 ${lanes} 人），同一班的盡量不同組。抽完要按「儲存」才會生效。`,
      confirmText: '抽籤',
    });
    if (!ok) return;
    const drawn = randomDraw(block, lanes, entries, { usage, pins });
    setDraft((d) => {
      const next = { ...d };
      for (const id of ids) delete next[id];
      return { ...next, ...drawn };
    });
  };

  const navigate = useNavigate();
  /** 一鍵抽籤＋展示（全螢幕投影頁）；還沒儲存的輸入要先決定要不要放棄 */
  const openShow = async () => {
    if (dirty) {
      const ok = await confirmDialog({ title: '還沒儲存', message: '這個年級輸入的內容還沒儲存，打開一鍵抽籤會放棄。', confirmText: '放棄並打開', danger: true });
      if (!ok) return;
    }
    void navigate(`/admin/heat-draw-show?grade=${grade}`);
  };

  const setLanes = (n: number) => void saveSettings({ drawLanes: Math.max(1, Math.min(MAX_LANES, n)) });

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
      <LaneUsageSettings lanes={lanes} usage={usage} />

      <Segmented
        label="抽籤分組"
        value={mode}
        options={[
          { id: 'input', label: '輸入抽籤結果' },
          { id: 'print', label: '列印抽籤表' },
        ]}
        onChange={setMode}
      />

      {blocks.length === 0 && classRelay ? (
        <div className="space-y-3">
          <div className="flex flex-wrap items-center gap-2">
            <Button variant="primary" icon={<Save className="size-4" />} onClick={save} disabled={busy || !dirty}>
              {busy ? '儲存中…' : '儲存'}
            </Button>
            <span className="text-sm text-slate-600">{GRADES[grade - 1].label}{CLASS_RELAY}不用抽籤，記錄表依班級一班一欄。</span>
          </div>
          <ClassRelayCard label={`${GRADES[grade - 1].label} ${CLASS_RELAY}`} classes={gradeClasses} relay={relay} onRelayChange={setRelay} />
        </div>
      ) : blocks.length === 0 ? (
        <p className="rounded-xl border border-dashed border-slate-300 p-6 text-center text-sm text-slate-500">
          {GRADES[grade - 1].label}沒有要抽道次的項目（田賽不分道）。
        </p>
      ) : mode === 'print' ? (
        <DrawPrint grade={grade} codes={draft} relay={relay} />
      ) : (
        <>
          {locked && (
            <div className="flex flex-wrap items-center gap-2 rounded-xl border border-emerald-300 bg-emerald-50 p-3" data-testid="draw-locked">
              <Lock className="size-5 shrink-0 text-emerald-700" aria-hidden />
              <p className="min-w-0 flex-1 text-sm font-semibold text-emerald-900">
                已公布、已鎖定：組道不能改，也不能重抽（避免不小心改到）。要改請先按「解除鎖定」。
              </p>
              <Button size="sm" icon={<LockOpen className="size-3.5" />} onClick={() => void unlock()} data-testid="draw-unlock">
                解除鎖定
              </Button>
            </div>
          )}
          <div className="flex flex-wrap items-center gap-2">
            <Button variant="primary" icon={<Save className="size-4" />} onClick={save} disabled={busy || !dirty || locked}>
              {busy ? '儲存中…' : '儲存'}
            </Button>
            {draws.lastSave && (
              <Button size="sm" icon={<RotateCcw className="size-3.5" />} onClick={undo} disabled={undoLocked}>
                復原上一次儲存
              </Button>
            )}
            <Button size="sm" icon={<Trash2 className="size-3.5" />} onClick={() => void clearGrade()} disabled={busy || locked || savedCount === 0} data-testid="draw-clear">
              清空這個年級
            </Button>
            <Button size="sm" icon={<Trash2 className="size-3.5" />} onClick={() => void clearAll()} disabled={busy || gradesWithCodes.length === 0} data-testid="draw-clear-all">
              清空全部年級
            </Button>
            <Button size="sm" icon={<Sparkles className="size-3.5" />} onClick={() => void openShow()} disabled={locked} data-testid="draw-open-show">
              一鍵抽籤（動畫）
            </Button>
            <Button
              size="sm"
              variant={publishedAt ? undefined : 'primary'}
              icon={publishedAt ? <EyeOff className="size-3.5" /> : <Megaphone className="size-3.5" />}
              onClick={() => void togglePublish()}
              data-testid="draw-publish"
            >
              {publishedAt ? '取消公布' : '公布給導師'}
            </Button>
            <DrawStatus errors={check.errors} missing={check.missing} dirty={dirty} />
          </div>
          <p className={cn('text-sm font-semibold', publishedAt ? 'text-emerald-700' : 'text-amber-700')} data-testid="draw-publish-status">
            {publishedAt
              ? `已公布（${formatTime(publishedAt)}）：導師的年級賽程看得到${GRADES[grade - 1].label}的組道。`
              : `還沒公布：導師看不到${GRADES[grade - 1].label}的組道（管理者、各組看得到）。`}
          </p>
          <p className="text-xs text-slate-500">
            照紙本一格一格打「組-道」，例如 1-5（也可以只打 15），按 Enter 跳下一格；從試算表複製一整欄，貼在第一格會往下填。
            {entries.length === 0 && ' 名單還沒匯入：項目先依預設列出，匯入後會自動照名單調整。'}
          </p>
          <fieldset disabled={locked} className="grid min-w-0 grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3" data-testid="draw-blocks">
            {blocks.map((b) => (
              <DrawBlockCard
                key={b.key}
                block={b}
                draft={draft}
                issues={check.issues}
                entries={entries}
                onChange={(patch) => setDraft((d) => ({ ...d, ...patch }))}
                onComputerDraw={() => computerDraw(b)}
                relay={b.item === BIG_RELAY ? relay : null}
                bibs={isTeamRelay(b.item) ? bibs : null}
                onBibChange={setBib}
                onRelayChange={setRelay}
                pins={pins}
                lanes={lanes}
              />
            ))}
          </fieldset>
        </>
      )}
    </div>
  );
}

/** 對列接力：各班顏色（一個）、每班人數；和大隊接力一樣存在 settings.bigRelay（顏色放 baton） */
function ClassRelayCard({
  label,
  classes,
  relay,
  onRelayChange,
}: {
  label: string;
  classes: string[];
  relay: BigRelayGrade;
  onRelayChange: (update: (r: BigRelayGrade) => BigRelayGrade) => void;
}) {
  const setColor = (cls: string, value: string) =>
    onRelayChange((r) => ({ ...r, colors: { ...r.colors, [cls]: { baton: value, bib: r.colors[cls]?.bib ?? '' } } }));
  return (
    <section className="max-w-md overflow-hidden rounded-xl border border-slate-200 bg-white" data-testid="class-relay-card" aria-label={label}>
      <header className="border-b border-emerald-200 bg-emerald-50 px-2.5 py-1.5 text-sm font-bold text-emerald-900">{label}</header>
      <label className="flex items-center gap-1.5 border-b border-slate-100 px-2.5 py-1.5 text-sm font-semibold text-slate-700">
        每班
        <input
          type="number"
          inputMode="numeric"
          min={1}
          max={BIG_RELAY_COUNT_MAX}
          value={relay.count ?? ''}
          onChange={(e) => {
            const n = Math.round(Number(e.target.value));
            onRelayChange((r) => ({ ...r, count: e.target.value && n >= 1 ? Math.min(BIG_RELAY_COUNT_MAX, n) : null }));
          }}
          aria-label={`${label}每班人數`}
          data-testid="class-relay-count"
          className="h-9 w-16 rounded-lg border border-slate-300 text-center text-base font-bold tabular-nums"
        />
        人<span className="ml-auto text-xs font-normal text-slate-500">印在檢錄單「應到」，可以不填</span>
      </label>
      {classes.length === 0 ? (
        <p className="p-3 text-sm text-slate-500">還沒有班級（到設定填各年級班級數）。</p>
      ) : (
        <table className="w-full text-sm">
          <thead className="bg-slate-50 text-xs text-slate-500">
            <tr>
              <th className="px-2.5 py-1 text-left font-semibold">班級</th>
              <th className="px-1 py-1 font-semibold">顏色（例：水綠）</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100">
            {classes.map((cls) => (
              <tr key={cls}>
                <td className="px-2.5 py-1 font-mono font-bold tabular-nums">{cls}</td>
                <td className="px-1 py-1">
                  <input
                    data-draw-input
                    data-testid={`class-relay-color-${cls}`}
                    value={relay.colors[cls]?.baton ?? ''}
                    maxLength={BIG_RELAY_COLOR_MAX}
                    onChange={(e) => setColor(cls, e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter' || e.key === 'ArrowDown') {
                        e.preventDefault();
                        focusNext(e.currentTarget, 1);
                      } else if (e.key === 'ArrowUp') {
                        e.preventDefault();
                        focusNext(e.currentTarget, -1);
                      }
                    }}
                    autoComplete="off"
                    aria-label={`${cls} 顏色`}
                    className="h-9 w-full min-w-0 rounded-lg border border-slate-300 bg-white px-1 text-center text-sm font-bold"
                  />
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </section>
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

/** 人少的組用哪幾道（預設：5 人用 1～5 道、4 人用 2～5 道…；存在 settings.drawLaneUsage） */
function LaneUsageSettings({ lanes, usage }: { lanes: number; usage: LaneUsage }) {
  // 滿組（人數 = 道數）一定全部用；從多到少列出
  const sizes = Array.from({ length: lanes - 1 }, (_, i) => lanes - 1 - i);
  if (sizes.length === 0) return null;
  const changed = sizes.filter((n) => usage[String(n)]).length;
  const pick = (size: number, start: number) => {
    const value = Array.from({ length: size }, (_, i) => start + i);
    const next: LaneUsage = { ...usage };
    if (value.join() === defaultLaneUsage(size, lanes).join()) delete next[String(size)];
    else next[String(size)] = value;
    void saveSettings({ drawLaneUsage: Object.keys(next).length ? next : undefined });
  };
  return (
    <details className="rounded-xl border border-slate-200 bg-white px-3 py-2 text-sm" data-testid="draw-lane-usage">
      <summary className="cursor-pointer font-semibold text-slate-700">
        人少的組用哪幾道
        <span className="ml-2 text-xs font-normal text-slate-500">{changed ? `改過 ${changed} 項` : '用預設'}</span>
      </summary>
      <p className="mt-1 text-xs text-slate-500">
        電腦抽籤照這裡排道；自己輸入時用了別的道會提醒（黃色）。一組 {lanes} 人時 1～{lanes} 道全用。
      </p>
      <div className="mt-2 grid gap-2 sm:grid-cols-2 lg:grid-cols-3">
        {sizes.map((size) => {
          const current = lanesForSize(size, lanes, usage);
          const contiguous = current.every((x, i) => i === 0 || x === current[i - 1] + 1);
          const starts = Array.from({ length: lanes - size + 1 }, (_, i) => i + 1);
          const defaultStart = defaultLaneUsage(size, lanes)[0];
          return (
            <label key={size} className="flex items-center gap-2 font-semibold text-slate-700">
              <span className="w-12 shrink-0 tabular-nums">{size} 人</span>
              <select
                value={contiguous ? String(current[0]) : 'custom'}
                onChange={(e) => pick(size, Number(e.target.value))}
                aria-label={`${size} 人的組用哪幾道`}
                className="min-h-10 min-w-0 flex-1 rounded-lg border border-slate-300 bg-white px-2 text-sm"
              >
                {!contiguous && (
                  <option value="custom" disabled>
                    {laneListText(current)}
                  </option>
                )}
                {starts.map((start) => (
                  <option key={start} value={start}>
                    {laneListText(Array.from({ length: size }, (_, i) => start + i))}
                    {start === defaultStart ? '（預設）' : ''}
                  </option>
                ))}
              </select>
            </label>
          );
        })}
      </div>
    </details>
  );
}

/**
 * 固定組別（大隊接力用；例：化妝組 604、605、610 固定第 2 組）：存在 settings.drawHeatPins，改了馬上存。
 * 一鍵抽籤、電腦抽籤先把這幾班放進指定的組（道次照樣抽），其他班再平均分；自己輸入時不在指定組會提醒。
 */
function HeatPinSettings({ block, pins, lanes, entries }: { block: DrawBlock; pins: HeatPins; lanes: number; entries: RosterEntry[] }) {
  const rows = block.rows.filter((r) => cellHasEntrant(block, r, entries) !== false);
  const sizes = heatSizes(rows.length, lanes);
  if (sizes.length < 2) return null;
  const pinned = rows.filter((r) => pins[r.id]);
  const set = (id: string, heat: number) => {
    const next: HeatPins = { ...pins };
    if (heat) next[id] = heat;
    else delete next[id];
    void saveSettings({ drawHeatPins: Object.keys(next).length ? next : undefined });
  };
  const over = sizes
    .map((size, i) => ({ heat: i + 1, size, n: pinned.filter((r) => pins[r.id] === i + 1).length }))
    .filter((h) => h.n > h.size);
  const summary = sizes
    .map((size, i) => {
      const cls = pinned.filter((r) => pins[r.id] === i + 1).map((r) => r.classCode);
      return cls.length ? `第 ${i + 1} 組固定 ${cls.join('、')}（${size} 道，${Math.max(0, size - cls.length)} 個位子用抽的）` : '';
    })
    .filter(Boolean)
    .join('；');
  return (
    <details className="border-b border-slate-100 px-2.5 py-1.5 text-sm" data-testid="heat-pins" open={pinned.length > 0 || undefined}>
      <summary className="cursor-pointer font-semibold text-slate-700">
        固定組別
        <span className="ml-2 text-xs font-normal text-slate-500">{pinned.length ? `${pinned.length} 班固定` : '全部用抽的'}</span>
      </summary>
      <p className="mt-1 text-xs text-slate-500">
        例：化妝組固定第 2 組。一鍵抽籤、電腦抽會先把這幾班放進指定的組，道次照樣抽；其他班平均分到剩下的位子。
        {summary && <span className="mt-0.5 block font-semibold text-emerald-700" data-testid="heat-pins-summary">{summary}</span>}
        {over.map((h) => (
          <span key={h.heat} className="mt-0.5 block font-semibold text-red-700">
            第 {h.heat} 組只有 {h.size} 個位子，固定了 {h.n} 班，多的會改用抽的。
          </span>
        ))}
      </p>
      <div className="mt-1.5 grid grid-cols-3 gap-1.5 sm:grid-cols-4">
        {rows.map((r) => (
          <label key={r.id} className="flex items-center gap-1 font-mono text-xs font-bold text-slate-700">
            {r.classCode}
            <select
              value={String(pins[r.id] ?? 0)}
              onChange={(e) => set(r.id, Number(e.target.value))}
              aria-label={`${r.classCode} 固定組別`}
              data-testid={`heat-pin-${r.classCode}`}
              className={cn(
                'h-8 min-w-0 flex-1 rounded-lg border px-1 font-sans text-xs',
                pins[r.id] ? 'border-emerald-400 bg-emerald-50 font-bold text-emerald-900' : 'border-slate-300 bg-white font-normal',
              )}
            >
              <option value="0">抽</option>
              {sizes.map((_, i) => (
                <option key={i} value={i + 1}>
                  第{i + 1}組
                </option>
              ))}
            </select>
          </label>
        ))}
      </div>
    </details>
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
  relay,
  onRelayChange,
  bibs,
  onBibChange,
  pins,
  lanes,
}: {
  block: DrawBlock;
  draft: Record<string, string>;
  issues: Record<string, DrawIssue>;
  entries: RosterEntry[];
  onChange: (patch: Record<string, string>) => void;
  onComputerDraw: () => void;
  /** 大隊接力：每班人數、各班顏色（其他項目 null） */
  relay: BigRelayGrade | null;
  onRelayChange: (update: (r: BigRelayGrade) => BigRelayGrade) => void;
  /** 4×100 接力：各隊號碼背心顏色（抽籤格 id → 顏色；其他項目 null） */
  bibs: Record<string, string> | null;
  onBibChange: (id: string, value: string) => void;
  pins: HeatPins;
  lanes: number;
}) {
  const setColor = (cls: string, key: 'baton' | 'bib', value: string) =>
    onRelayChange((r) => {
      const cur = r.colors[cls] ?? { baton: '', bib: '' };
      return { ...r, colors: { ...r.colors, [cls]: { ...cur, [key]: value } } };
    });
  const colorInput = (cls: string, key: 'baton' | 'bib') => (
    <input
      data-draw-input
      data-testid={`bigrelay-${key}-${cls}`}
      value={relay?.colors[cls]?.[key] ?? ''}
      maxLength={BIG_RELAY_COLOR_MAX}
      placeholder={key === 'baton' ? '棒子' : '號碼衣'}
      onChange={(e) => setColor(cls, key, e.target.value)}
      onKeyDown={onKeyDown}
      autoComplete="off"
      aria-label={`${cls} ${key === 'baton' ? '棒子顏色' : '號碼衣顏色'}`}
      className="h-9 w-full min-w-0 rounded-lg border border-slate-300 bg-white px-1 text-center text-sm font-bold placeholder:text-xs placeholder:font-normal placeholder:text-slate-400"
    />
  );

  const ids = block.rows.map((r) => r.id);
  const byId = useMemo(() => new Map(entries.map((e) => [e.id, e])), [entries]);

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
      {relay && (
        <label className="flex items-center gap-1.5 border-b border-slate-100 px-2.5 py-1.5 text-sm font-semibold text-slate-700">
          每班
          <input
            type="number"
            inputMode="numeric"
            min={1}
            max={BIG_RELAY_COUNT_MAX}
            value={relay.count ?? ''}
            onChange={(e) => {
              const n = Math.round(Number(e.target.value));
              onRelayChange((r) => ({ ...r, count: e.target.value && n >= 1 ? Math.min(BIG_RELAY_COUNT_MAX, n) : null }));
            }}
            aria-label="大隊接力每班人數"
            data-testid="bigrelay-count"
            className="h-9 w-16 rounded-lg border border-slate-300 text-center text-base font-bold tabular-nums"
          />
          人
          <span className="ml-auto text-xs font-normal text-slate-500">顏色抽完籤再填</span>
        </label>
      )}
      {relay && <HeatPinSettings block={block} pins={pins} lanes={lanes} entries={entries} />}
      <table className="w-full text-sm">
        {/* 大隊接力多兩欄顏色：顯示欄名，避免棒子、號碼衣填反 */}
        <thead className={relay || bibs ? "bg-slate-50 text-xs text-slate-500" : "sr-only"}>
          <tr>
            <th className="px-2.5 py-1 text-left font-semibold">班級</th>
            <th className="px-1.5 py-1 font-semibold">組-道</th>
            {relay && <th className="px-1 py-1 font-semibold">棒子</th>}
            {relay && <th className="px-1 py-1 font-semibold">號碼衣</th>}
            {bibs && <th className="px-1 py-1 font-semibold">背心</th>}
          </tr>
        </thead>
        <tbody className="divide-y divide-slate-100">
          {block.rows.map((row, i) => {
            const { id, classCode: cls } = row;
            const issue = issues[id];
            const entrant = cellHasEntrant(block, row, entries);
            const name = drawRowName(block, row, byId);
            const person = block.item === '60M' || block.item === '100M';
            return (
              <tr key={id} className={cn(entrant === false && 'bg-slate-50')} data-testid="draw-row">
                <th scope="row" className={cn('px-2.5 py-1 text-left text-slate-700', person ? 'w-[45%]' : 'w-14')}>
                  <span className="font-mono font-bold tabular-nums">{cls}</span>
                  {person && (
                    <span className={cn('ml-1.5 text-sm', name ? 'font-semibold text-slate-900' : 'font-normal text-slate-400')} data-testid="draw-name">
                      {name ?? `第 ${row.slot} 位`}
                    </span>
                  )}
                </th>
                <td className={cn('px-1.5 py-1', (relay || bibs) && 'w-[4.75rem]')}>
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
                    aria-label={person ? `${block.label} ${cls} ${name ?? `第 ${row.slot} 位`}` : `${block.label} ${cls}`}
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
                {relay && <td className="py-1 pr-1">{colorInput(cls, 'baton')}</td>}
                {relay && <td className="py-1 pr-1.5">{colorInput(cls, 'bib')}</td>}
                {bibs && (
                  <td className="w-[5.5rem] py-1 pr-1.5">
                    <input
                      data-draw-input
                      data-testid={`relaybib-${id}`}
                      value={bibs[id] ?? ''}
                      maxLength={RELAY_BIB_MAX}
                      placeholder="背心"
                      onChange={(e) => onBibChange(id, e.target.value)}
                      onKeyDown={onKeyDown}
                      autoComplete="off"
                      aria-label={`${block.label} ${cls} 背心顏色`}
                      className="h-9 w-full min-w-0 rounded-lg border border-slate-300 bg-white px-1 text-center text-sm font-bold placeholder:text-xs placeholder:font-normal placeholder:text-slate-400"
                    />
                  </td>
                )}
              </tr>
            );
          })}
        </tbody>
      </table>
    </section>
  );
}
