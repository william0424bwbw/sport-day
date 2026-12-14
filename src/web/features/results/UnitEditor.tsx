// 一個項目（例：六男 60M 預賽）的成績輸入：照紙本一格一格打成績 → 自動排名、預賽晉級 → 拍照上傳蓋章成績單 → 儲存。
// Enter 跳下一格；從試算表複製一整欄，貼在第一格會往下填。已公布的項目記錄組只能看（管理者可以改）。
// 「列印成績記錄表」印這個項目的紙本（現場手寫＋蓋章用）。
import {
  AlertTriangle,
  ArrowLeft,
  Camera,
  CheckCircle2,
  ChevronDown,
  EyeOff,
  FileUp,
  ListOrdered,
  Lock,
  Megaphone,
  Presentation,
  Printer,
  RefreshCw,
  Save,
  Shuffle,
  Trash2,
  Users,
} from 'lucide-react';
import { useEffect, useMemo, useRef, useState, type ClipboardEvent, type KeyboardEvent } from 'react';
import { useNavigate } from 'react-router';
import {
  capRanks,
  finalRosterDiff,
  heatIdOf,
  isTeamItem,
  itemKind,
  mergeResultRows,
  parseMark,
  placeLimitOfUnit,
  qualifiers,
  rankRows,
  sortByRank,
  updateFinalRoster,
  type UnitDef,
} from '@shared/results';
import { awardPlacesOf, scoringRulesOf } from '@shared/competition';
import { DEFAULT_QUALIFY_N, STATUS_LABELS, type ResultRow, type ResultStatus, type ResultUnit } from '@shared/resultTypes';
import { formatDrawCode, isWholeClassRelay, lanesOf, parseDrawCode } from '@shared/draw';
import { markWarning } from '@shared/markCheck';
import { drawFinalLanes, finalDrawBlocked, finalLaneIssues } from '@shared/finalDraw';
import { finalLaneRuleOf, laneOrderText, rankFinalLanes, rankLanesBlocked, type FinalLaneMode } from '@shared/laneRule';
import { ApiError, ResultConflictError, type Auth } from '../../services/api';
import { useDraws } from '../../stores/draws';
import { useProject } from '../../stores/project';
import { saveSettings } from '../../stores/staff';
import { useResults } from '../../stores/results';
import { useRoster } from '../../stores/roster';
import { useSession } from '../../stores/session';
import { clearResultDraft, draftTimeText, readResultDraft, writeResultDraft } from './resultDraft';
import { Button } from '../../ui/Button';
import { cn } from '../../ui/cn';
import { confirmDialog } from '../../ui/ConfirmDialog';
import { toast } from '../../ui/Toast';
import { shrinkPhoto } from './photo';
import { isPdf, pdfToImages } from '../../components/venue/pdfToImage';
import { baseRowsOf, finalHasHeat, rowFilled, unitProgress, useClassesByGrade, useRowPeople } from './resultData';
import { PhotoThumb, PhotoViewer, ProgressChip } from './ResultBits';
import { RecordSheetPrint } from './SheetPrint';
import { LaneRuleEditor } from './LaneRuleEditor';
import { MeetRecordBanner } from './MeetRecordBanner';

const STATUS_OPTIONS: { id: ResultStatus; label: string }[] = [
  { id: '', label: '—' },
  ...(Object.entries(STATUS_LABELS) as [ResultStatus, string][]).map(([id, label]) => ({ id, label })),
];

/** 比較用：成績去掉前後空白 */
const normRows = (rows: ResultRow[]) => rows.map((r) => ({ ...r, mark: r.mark.trim() }));
const sameRows = (a: ResultRow[], b: ResultRow[]) => JSON.stringify(normRows(a)) === JSON.stringify(normRows(b));

const laneText = (r: ResultRow) => (r.lane === null ? '—' : r.heat === null ? `${r.lane}` : `${r.heat}-${r.lane}`);

/** 焦點移到下一格成績（依畫面順序） */
function focusMark(root: HTMLElement | null, from: HTMLElement, step: number) {
  const sel = from.hasAttribute('data-place-input') ? '[data-place-input]' : '[data-mark-input]';
  const inputs = [...(root?.querySelectorAll<HTMLInputElement>(sel) ?? [])];
  const next = inputs[inputs.indexOf(from as HTMLInputElement) + step];
  if (next) {
    next.focus();
    next.select();
  }
}

export interface UnitEditorProps {
  def: UnitDef;
  defs: UnitDef[];
  auth: Auth;
  isAdmin: boolean;
  /** 回到項目清單（還沒儲存時會先確認） */
  onBack: () => void;
}

export function UnitEditor({ def, defs, auth, isAdmin, onBack }: UnitEditorProps) {
  const results = useResults();
  const entries = useRoster((s) => s.entries);
  const rosterLoaded = useRoster((s) => s.loaded);
  const drawCodes = useDraws((s) => s.codes);
  const drawsVersion = useDraws((s) => s.version);
  const classes = useClassesByGrade()[def.grade] ?? [];
  const saved = results.units[def.id];
  const heatUnit = results.units[heatIdOf(def)];
  const settings = useProject((s) => s.settings);
  const laneRule = useMemo(() => finalLaneRuleOf(settings), [settings]);
  // 決賽依預賽名次排道（預設）：還沒存過的決賽名單（由預賽晉級者產生）直接帶入依規則排好的道次，管理者確認後按「公布決賽道次」
  const rankAuto = laneRule.mode === 'rank' && itemKind(def.item) === 'track' && finalHasHeat(def, defs);
  const laneKeyFor = (savedRows: number) => (rankAuto && savedRows === 0 ? laneRule.order.join('.') : '');
  const laneKey = laneKeyFor(saved?.rows.length ?? 0);
  const base = useMemo(
    () => {
      const b = baseRowsOf(def, defs, results.units, entries, drawCodes, classes);
      if (!laneKey || !heatUnit || b.rows.length === 0) return b;
      return { ...b, rows: rankFinalLanes(def.item, heatUnit.rows, b.rows, laneRule.order).rows };
    },
    // 只在換項目、讀到雲端內容、排道規則改了時重算（照片增刪不影響）
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [def.id, results.version, drawsVersion, rosterLoaded, entries, laneKey],
  );

  // 畫面上的內容：換項目、讀到雲端內容（含儲存後）時換成雲端的內容
  //   baseVersion = 這份內容是依哪個雲端版本開始改的（存檔時帶給伺服器，別人剛存過會回 409）
  //   edited = 使用者動過（動過才存草稿）；differ = 合併時兩邊都有、不同的列（標黃色）
  //   arranged = 剛按了「決賽抽籤」（draw）或「依預賽名次排道」（rank）、還沒儲存（顯示結果的說明）
  const projectId = useSession((s) => s.projectId);
  const token = `${def.id}-${results.version}-${drawsVersion}-${rosterLoaded}-${laneKey}`;
  const fresh = () => ({
    token,
    rows: base.rows,
    qualifyN: base.qualifyN,
    baseVersion: (saved?.updatedAt ?? null) as number | null,
    edited: false,
    differ: [] as string[],
    arranged: null as FinalLaneMode | null,
  });
  const [state, setState] = useState(fresh);
  if (state.token !== token) setState(fresh());
  const current = state.token === token ? state : fresh();
  const rows = current.rows;
  const qualifyN = current.qualifyN;
  const differ = useMemo(() => new Set(current.differ), [current.differ]);
  const setRows = (update: (rows: ResultRow[]) => ResultRow[]) => setState((s) => ({ ...s, rows: update(s.rows), edited: true }));
  const patchRow = (key: string, patch: Partial<ResultRow>) => setRows((rs) => rs.map((r) => (r.key === key ? { ...r, ...patch } : r)));
  // 存檔時別人剛存過：雲端目前的單位（null = 雲端沒有這個單位）
  const [conflict, setConflict] = useState<{ unit: ResultUnit | null } | null>(null);

  const [byRank, setByRank] = useState(false);
  // 手動指定名次：已經有手填名次的單位一打開就是手動（田賽、徑賽都一樣；沒有手填 = 依成績自動排）
  const [manualPlace, setManualPlace] = useState(() => rows.some((r) => r.place !== null));
  const [busy, setBusy] = useState(false);
  const [printing, setPrinting] = useState(false);
  const rootRef = useRef<HTMLDivElement>(null);

  const isHeat = def.round === 'heat';
  const readOnly = saved?.status === 'published' && !isAdmin;
  // 田賽和徑賽一樣依成績自動排名次（田賽越遠、越高越前面）；同分要由裁判判定時才勾「手動指定名次」
  const field = itemKind(def.item) === 'field';
  const placeMode = manualPlace;
  // 決賽道次（預賽晉級後）由大會手動排：依預賽成績或重新抽籤都可以，直接填
  const laneEditable = !readOnly && !field && finalHasHeat(def, defs);
  const dirty = !sameRows(rows, base.rows) || (isHeat && qualifyN !== base.qualifyN);
  // 決賽名次只排到得獎名次（例：前 6 名；後台「頒獎名單取前幾名」可以打開成不限）
  const placeLimit = useMemo(() => placeLimitOfUnit(def, saved ?? null, scoringRulesOf(settings), awardPlacesOf(settings)), [def, saved, settings]);
  const ranks = useMemo(() => capRanks(rankRows(def.item, rows), placeLimit), [def.item, rows, placeLimit]);
  const q = useMemo(() => (isHeat ? qualifiers(def.item, rows, qualifyN) : null), [isHeat, def.item, rows, qualifyN]);
  const qualified = useMemo(() => new Set(q?.qualified ?? []), [q]);
  const cutoffTie = useMemo(() => new Set(q?.tieAtCutoff ?? []), [q]);
  const shown = byRank ? sortByRank(rows, ranks) : rows;
  const invalid = rows.filter((r) => parseMark(def.item, r.mark) === 'invalid').length;
  // 看得懂、但不像這個項目的成績（例：大隊接力打 4.20）：只提醒，不擋存檔
  const odd = rows.filter((r) => markWarning(def.item, r.mark)).length;
  const ties = rows.filter((r) => ranks[r.key]?.tie).length;
  const filled = rows.filter(rowFilled).length;
  const people = useRowPeople(def);
  const team = isTeamItem(def.item);
  const hint = isWholeClassRelay(def.item) ? '例 4:20.35（分:秒）' : itemKind(def.item) === 'track' ? '例 8.53 或 1:05.3' : '例 3.45（公尺）';

  // 還沒儲存就關掉頁面：瀏覽器先問
  useEffect(() => {
    if (!dirty) return;
    const onBeforeUnload = (e: BeforeUnloadEvent) => e.preventDefault();
    window.addEventListener('beforeunload', onBeforeUnload);
    return () => window.removeEventListener('beforeunload', onBeforeUnload);
  }, [dirty]);

  const back = async () => {
    if (dirty) {
      const ok = await confirmDialog({ title: '還沒儲存', message: `${def.label} 輸入的成績還沒儲存，離開會放棄。`, confirmText: '放棄並離開', danger: true });
      if (!ok) return;
      // 自己選了放棄：草稿也清掉（不小心關掉頁面才需要草稿）
      clearResultDraft(projectId, def.id);
    }
    onBack();
  };

  // ---- 草稿：動過就每次變更存在這台裝置；改回和雲端一樣就清掉 ----
  useEffect(() => {
    if (!current.edited || readOnly) return;
    if (dirty) writeResultDraft(projectId, def.id, { rows, qualifyN, baseVersion: current.baseVersion, savedAt: Date.now() });
    else clearResultDraft(projectId, def.id);
  }, [current.edited, current.baseVersion, rows, qualifyN, dirty, readOnly, projectId, def.id]);

  // 打開項目（或換成雲端內容）時，有和雲端不一樣的未存草稿 → 問要不要接續
  const [draftSeen, setDraftSeen] = useState(0);
  const draft = useMemo(
    () => readResultDraft(projectId, def.id),
    // eslint-disable-next-line react-hooks/exhaustive-deps -- 換成雲端內容（token）、按了捨棄（draftSeen）時重讀
    [projectId, def.id, token, draftSeen],
  );
  const showDraft =
    !readOnly && !current.edited && draft !== null && (!sameRows(draft.rows, base.rows) || (isHeat && draft.qualifyN !== base.qualifyN));
  const resumeDraft = () => {
    if (!draft) return;
    setState((s) => ({ ...s, rows: draft.rows, qualifyN: draft.qualifyN, baseVersion: draft.baseVersion, edited: true, differ: [] }));
  };
  const discardDraft = () => {
    clearResultDraft(projectId, def.id);
    setDraftSeen((n) => n + 1);
  };

  /** 存檔時帶的版本；雲端只有照片、還沒有成績的單位沒有內容會被蓋掉，用它目前的版本 */
  const baseFor = (v: number | null) => v ?? (saved && !saved.rows.length ? saved.updatedAt : null);

  const doSave = async (saveRows: ResultRow[], saveQualifyN: number, baseVersion: number | null): Promise<boolean> => {
    setBusy(true);
    try {
      await results.save(def.id, { rows: normRows(saveRows), ...(isHeat ? { qualifyN: saveQualifyN } : {}) }, auth, baseFor(baseVersion));
      clearResultDraft(projectId, def.id);
      setConflict(null);
      toast(`已儲存 ${def.label}`, 'success');
      return true;
    } catch (err) {
      if (err instanceof ResultConflictError) setConflict({ unit: err.unit });
      else if (err instanceof ApiError && err.status === 403) toast('已公布，要修改請找管理者', 'error');
      else toast(err instanceof Error ? err.message : '儲存失敗', 'error');
      return false;
    } finally {
      setBusy(false);
    }
  };

  /** 儲存；成功 = true（有看不懂的成績、使用者選不存 = false） */
  const save = async (): Promise<boolean> => {
    if (invalid) {
      const ok = await confirmDialog({
        title: '有成績看不懂',
        message: `有 ${invalid} 格成績看不懂（${hint}），不會排名。如果紙本就是這樣寫，可以先儲存，之後再改。`,
        confirmText: '仍要儲存',
      });
      if (!ok) return false;
    }
    if (odd) {
      const ok = await confirmDialog({
        title: '有成績看起來不太對',
        message: `有 ${odd} 格成績不像${def.item}的成績（格子下面有黃色提醒）。確定照現在的樣子儲存嗎？`,
        confirmText: '照樣儲存',
        cancelText: '回去檢查',
      });
      if (!ok) return false;
    }
    return doSave(rows, qualifyN, current.baseVersion);
  };

  // ---- 存檔衝突（別人剛存過）----
  /** 重新載入：放棄這台的輸入，換成雲端的內容 */
  const reloadRemote = () => {
    if (!conflict) return;
    clearResultDraft(projectId, def.id);
    results.acceptRemote(def.id, conflict.unit);
    setConflict(null);
  };
  /** 保留我的輸入，合併：雲端為底補上這台的輸入；兩邊不同的列標黃色。沒有不同的列就直接再存一次 */
  const mergeRemote = async () => {
    if (!conflict) return;
    const cloud = conflict.unit;
    const merged = mergeResultRows(cloud?.rows ?? [], rows);
    const version = cloud?.updatedAt ?? null;
    results.acceptRemote(def.id, cloud);
    const nextToken = `${def.id}-${useResults.getState().version}-${drawsVersion}-${rosterLoaded}-${laneKeyFor(cloud?.rows.length ?? 0)}`;
    setState({ token: nextToken, rows: merged.rows, qualifyN, baseVersion: version, edited: true, differ: merged.differ, arranged: null });
    setConflict(null);
    if (merged.differ.length) {
      toast(`已合併。黃色的 ${merged.differ.length} 列兩邊不一樣，先用了你的輸入，請對照紙本確認後再按「儲存」`, 'info');
      return;
    }
    await doSave(merged.rows, qualifyN, version);
  };

  // ---- 預賽更正後的決賽名單（有預賽的決賽）----
  const rosterDiff = useMemo(
    () => (finalHasHeat(def, defs) && saved?.rows.length ? finalRosterDiff(def.item, heatUnit, rows) : null),
    [def, defs, saved, heatUnit, rows],
  );
  const notQualified = useMemo(() => new Set(rosterDiff?.keptWithResults ?? []), [rosterDiff]);
  const heatRowOf = (key: string) => heatUnit?.rows.find((r) => r.key === key);
  const whoText = (r: ResultRow | undefined, key: string) => {
    if (!r) return key;
    const p = people(r);
    return `${r.classCode}${p.name ? ` ${p.name}` : ''}`;
  };
  const updateRoster = () => {
    if (!heatUnit) return;
    setRows((rs) => updateFinalRoster(def.item, heatUnit, rs));
    toast('已更新決賽名單（還沒儲存）：新晉級的人道次是空白，請排好道次後按「儲存」', 'info');
  };

  // ---- 決賽抽籤、公布決賽道次（管理者；有預賽的徑賽決賽）----
  //   抽籤只改畫面上的組道（還沒儲存）→ 可重抽、可在表格改 → 「公布決賽道次」= 儲存 + 公開給導師
  const laneCount = lanesOf(settings);
  const showFinalLanes = isAdmin && laneEditable;
  const unitPublished = saved?.status === 'published';
  const lanesPublished = Boolean(saved?.lanesPublishedAt);
  const hasLanes = rows.some((r) => r.lane !== null);
  const drawBlocked = finalDrawBlocked(saved, rows);
  const rankBlocked = rankLanesBlocked(saved, rows, heatUnit);
  const rankMode = laneRule.mode === 'rank';
  // 預賽同名次的決賽選手（依名次排道時依報名順序排，提醒管理者確認）
  const rankTies = useMemo(
    () => (rankMode && heatUnit && rows.length ? rankFinalLanes(def.item, heatUnit.rows, rows, laneRule.order).ties : []),
    [rankMode, heatUnit, rows, def.item, laneRule.order],
  );
  const saveLaneRule = (patch: Partial<{ mode: FinalLaneMode; order: number[] }>) => {
    void saveSettings({ finalLaneRule: { mode: laneRule.mode, order: laneRule.order, ...patch } });
  };
  const runRankLanes = async () => {
    if (rankBlocked || !heatUnit) return;
    const notes: string[] = [];
    if (hasLanes && !current.arranged) notes.push('重新排道會換掉目前排好的組道。');
    if (lanesPublished) notes.push('道次已經公布給導師了：排好後按「公布決賽道次」，導師看到的道次才會換成新的。');
    const tie = qualifiers(def.item, heatUnit.rows, heatUnit.qualifyN ?? DEFAULT_QUALIFY_N).tieAtCutoff;
    if (tie.length) notes.push(`預賽最後一個晉級名額有 ${tie.length} 人同分還沒決定，他們不會排到道次（決定後要再排一次）。`);
    if (notes.length) {
      const ok = await confirmDialog({ title: '依預賽名次排道', message: paragraphs(notes), confirmText: '排道' });
      if (!ok) return;
    }
    const list = rosterDiff ? updateFinalRoster(def.item, heatUnit, rows) : rows;
    const res = rankFinalLanes(def.item, heatUnit.rows, list, laneRule.order);
    setState((s) => ({ ...s, rows: res.rows, edited: true, arranged: 'rank' }));
    toast(res.ties.length ? '已依預賽名次排好道次：有預賽同分的人，請確認道次（還沒儲存）' : '已依預賽名次排好道次（還沒儲存，導師還看不到）', 'info');
  };
  const runDraw = async () => {
    if (drawBlocked) return;
    const notes: string[] = [];
    if (hasLanes && !current.arranged) notes.push('重新抽籤會換掉目前排好的組道。');
    if (lanesPublished) notes.push('道次已經公布給導師了：抽完按「公布決賽道次」後，導師看到的道次會換成新的。');
    const tie = heatUnit ? qualifiers(def.item, heatUnit.rows, heatUnit.qualifyN ?? DEFAULT_QUALIFY_N).tieAtCutoff : [];
    if (tie.length) notes.push(`預賽最後一個晉級名額有 ${tie.length} 人同分還沒決定，他們不會抽到道次（決定後要再抽一次）。`);
    if (notes.length) {
      const ok = await confirmDialog({ title: '決賽抽籤', message: paragraphs(notes), confirmText: '抽籤' });
      if (!ok) return;
    }
    // 預賽改過、決賽名單不一致：先換成目前的晉級者再抽（還沒有決賽成績，不會刪到成績）
    const list = heatUnit && rosterDiff ? updateFinalRoster(def.item, heatUnit, rows) : rows;
    setState((s) => ({ ...s, rows: drawFinalLanes(list, laneCount), edited: true, arranged: 'draw' }));
    toast('已抽好決賽道次（還沒儲存，導師還看不到）', 'info');
  };
  const publishLanes = async () => {
    const issues = finalLaneIssues(rows);
    const warn: string[] = [];
    if (issues.missing.length) warn.push(`還沒有道次：${issues.missing.map((k) => whoText(rows.find((r) => r.key === k), k)).join('、')}`);
    if (issues.duplicate.length) warn.push(`同一組同一道：${issues.duplicate.map((k) => whoText(rows.find((r) => r.key === k), k)).join('、')}`);
    const ok = await confirmDialog({
      title: '公布決賽道次',
      message: paragraphs([
        ...warn,
        `公布後，導師的年級賽程會顯示晉級選手的決賽組道（不會顯示成績）。${warn.length ? '確定要照現在的內容公布？' : ''}`,
      ]),
      confirmText: '公布決賽道次',
    });
    if (!ok) return;
    // 還沒儲存（剛抽籤、改過道次、或名單還沒存過）先儲存
    if ((dirty || !saved?.rows.length) && !(await save())) return;
    setBusy(true);
    try {
      await results.publishLanes(def.id, true);
      toast('已公布決賽道次，導師的年級賽程會顯示組道', 'success');
    } catch (err) {
      toast(err instanceof Error ? err.message : '公布失敗', 'error');
    } finally {
      setBusy(false);
    }
  };
  /** 抽籤展示（投影用的全螢幕頁）：還沒儲存的修改會放棄，先確認 */
  const navigate = useNavigate();
  const openDrawShow = async () => {
    if (dirty) {
      const ok = await confirmDialog({
        title: '還沒儲存',
        message: '畫面上的修改還沒儲存，打開抽籤展示會放棄這些修改（抽籤展示會重新抽、自動存檔）。',
        confirmText: '放棄修改並打開',
        danger: true,
      });
      if (!ok) return;
      clearResultDraft(projectId, def.id);
    }
    navigate(`/admin/draw-show?unit=${encodeURIComponent(def.id)}`);
  };
  const unpublishLanes = async () => {
    const ok = await confirmDialog({
      title: '取消公布道次',
      message: '取消後，導師的年級賽程不再顯示決賽組道（改回「道次待抽籤」）。已排好的道次會留著。',
      confirmText: '取消公布',
      danger: true,
    });
    if (!ok) return;
    setBusy(true);
    try {
      await results.publishLanes(def.id, false);
      toast('已取消公布決賽道次', 'success');
    } catch (err) {
      toast(err instanceof Error ? err.message : '取消公布失敗', 'error');
    } finally {
      setBusy(false);
    }
  };

  /**
   * 手動指定名次：
   *   打開 → 每一格先填好系統算的名次（黑字，不是灰色提示），只改要改的就好
   *   關掉 → 清掉手填的名次，回到依成績自動排
   */
  const toggleManualPlace = (on: boolean) => {
    setManualPlace(on);
    setRows((rs) =>
      rs.map((r) => {
        if (!on) return r.place === null ? r : { ...r, place: null };
        if (r.place !== null) return r;
        const auto = ranks[r.key]?.place ?? null;
        return auto === null ? r : { ...r, place: auto };
      }),
    );
  };

  const onKeyDown = (e: KeyboardEvent<HTMLInputElement>) => {
    if (e.key === 'Enter' || e.key === 'ArrowDown') {
      e.preventDefault();
      focusMark(rootRef.current, e.currentTarget, 1);
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      focusMark(rootRef.current, e.currentTarget, -1);
    }
  };

  // 貼上多行：從這一格往下填（依畫面順序）
  const onPaste = (e: ClipboardEvent<HTMLInputElement>, index: number) => {
    const lines = e.clipboardData.getData('text').split(/\r?\n/).map((s) => s.split('\t').pop()!.trim());
    while (lines.length && !lines[lines.length - 1]) lines.pop();
    if (lines.length < 2) return;
    e.preventDefault();
    const patch = new Map<string, string>();
    lines.forEach((v, k) => {
      const row = shown[index + k];
      if (row) patch.set(row.key, v.slice(0, 20));
    });
    setRows((rs) => rs.map((r) => (patch.has(r.key) ? { ...r, mark: patch.get(r.key)! } : r)));
  };

  return (
    <div ref={rootRef} className="mx-auto max-w-3xl space-y-3" data-testid="unit-editor">
      <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5">
        <Button size="md" variant="ghost" icon={<ArrowLeft className="size-4" />} onClick={back} className="-ml-2 px-2">
          項目清單
        </Button>
        <div className="flex basis-full flex-wrap items-center gap-2 sm:basis-auto sm:flex-1">
          <h2 className="text-lg font-bold text-slate-900" data-testid="unit-title">
            {def.label}
          </h2>
          <ProgressChip progress={unitProgress(saved)} />
          <Button
            size="sm"
            icon={<Printer className="size-3.5" />}
            onClick={() => setPrinting((v) => !v)}
            aria-expanded={printing}
            className="ml-auto"
          >
            列印成績記錄表
          </Button>
        </div>
      </div>

      {printing && <RecordSheetPrint defs={[def]} title={`${def.label} 成績記錄表`} onClose={() => setPrinting(false)} />}

      {readOnly && (
        <p className="flex items-center gap-2 rounded-xl border border-emerald-200 bg-emerald-50 px-3 py-2 text-sm font-semibold text-emerald-800" data-testid="published-notice">
          <Lock className="size-4 shrink-0" aria-hidden />
          已公布，要修改請找管理者
        </p>
      )}
      {conflict && (
        <div className="space-y-2 rounded-xl border-2 border-red-300 bg-red-50 px-3 py-2.5" role="alert" data-testid="save-conflict">
          <p className="flex items-start gap-2 text-sm font-bold text-red-800">
            <AlertTriangle className="mt-0.5 size-4 shrink-0" aria-hidden />
            其他人剛存過這個項目，請按「重新載入」看最新內容，再把你的修改補上。這次沒有存進去，你的輸入還在畫面上。
          </p>
          <div className="flex flex-wrap gap-2">
            <Button icon={<RefreshCw className="size-4" />} onClick={reloadRemote} disabled={busy} data-testid="conflict-reload">
              重新載入（用雲端的內容）
            </Button>
            <Button variant="primary" onClick={() => void mergeRemote()} disabled={busy} data-testid="conflict-merge">
              保留我的輸入，合併
            </Button>
          </div>
          <p className="text-xs leading-relaxed text-red-900/80">
            合併：以雲端的內容為底，你有輸入、雲端是空的格子用你的；兩邊都有但不一樣的，先用你的並標成黃色，請對照紙本確認。
          </p>
        </div>
      )}
      {showDraft && draft && (
        <div className="space-y-2 rounded-xl border border-blue-200 bg-blue-50 px-3 py-2.5" data-testid="draft-notice">
          <p className="text-sm font-semibold text-blue-900">上次有未儲存的輸入（{draftTimeText(draft.savedAt)}），要接續嗎？</p>
          <div className="flex flex-wrap gap-2">
            <Button variant="primary" size="sm" onClick={resumeDraft} data-testid="draft-resume">
              接續
            </Button>
            <Button size="sm" onClick={discardDraft} data-testid="draft-discard">
              捨棄
            </Button>
          </div>
        </div>
      )}
      {rosterDiff && (
        <div className="space-y-2 rounded-xl border-2 border-red-300 bg-red-50 px-3 py-2.5 text-sm text-red-900" role="alert" data-testid="final-roster-stale">
          <p className="flex items-start gap-2 font-bold text-red-800">
            <Users className="mt-0.5 size-4 shrink-0" aria-hidden />
            預賽成績改過，決賽名單和預賽晉級的人不一樣
          </p>
          <ul className="list-disc space-y-0.5 pl-6">
            {rosterDiff.added.length > 0 && <li>新晉級（決賽名單還沒有）：{rosterDiff.added.map((k) => whoText(heatRowOf(k), k)).join('、')}</li>}
            {rosterDiff.removable.length > 0 && (
              <li>已經沒有晉級（還沒有決賽成績，會移除）：{rosterDiff.removable.map((k) => whoText(rows.find((r) => r.key === k), k)).join('、')}</li>
            )}
            {rosterDiff.keptWithResults.length > 0 && (
              <li className="font-semibold">
                已經沒有晉級、但已經有決賽成績（不會自動刪除，表格中標「不再晉級」，請管理者決定）：
                {rosterDiff.keptWithResults.map((k) => whoText(rows.find((r) => r.key === k), k)).join('、')}
              </li>
            )}
          </ul>
          {!readOnly && (rosterDiff.added.length > 0 || rosterDiff.removable.length > 0) && (
            <Button variant="primary" size="sm" icon={<Users className="size-4" />} onClick={updateRoster} data-testid="update-final-roster">
              更新決賽名單（保留已排道次與已輸入成績）
            </Button>
          )}
        </div>
      )}
      {base.note && !saved?.rows.length && (
        <p className="rounded-xl border border-amber-200 bg-amber-50 px-3 py-2 text-sm text-amber-900" data-testid="unit-note">
          {base.note}
        </p>
      )}
      {showFinalLanes && rows.length > 0 && (
        <section
          className="space-y-2 rounded-xl border border-indigo-200 bg-indigo-50/60 p-3"
          data-testid="final-lanes-panel"
          data-lanes-published={unitPublished || lanesPublished ? 'true' : 'false'}
          aria-label="決賽抽籤與公布道次"
        >
          <div className="flex flex-wrap items-center gap-2">
            <h3 className="text-sm font-bold text-slate-800">決賽道次</h3>
            <span
              data-testid="final-lanes-status"
              className={cn(
                'rounded-full px-2 py-0.5 text-xs font-bold',
                unitPublished || lanesPublished ? 'bg-emerald-100 text-emerald-800' : 'bg-amber-100 text-amber-900',
              )}
            >
              {unitPublished
                ? '決賽成績已公布，道次一起公開'
                : lanesPublished
                  ? `已公布（${draftTimeText(saved!.lanesPublishedAt!)}），導師看得到組道`
                  : '還沒公布，導師只看到晉級名單'}
            </span>
          </div>
          {!unitPublished && (
            <div className="flex flex-wrap items-center gap-1.5 text-sm" role="radiogroup" aria-label="決賽排道方式">
              <span className="font-semibold text-slate-700">排道方式：</span>
              {(
                [
                  ['rank', '依預賽名次排道'],
                  ['draw', '抽籤'],
                ] as const
              ).map(([mode, text]) => (
                <button
                  key={mode}
                  type="button"
                  role="radio"
                  aria-checked={laneRule.mode === mode}
                  onClick={() => laneRule.mode !== mode && saveLaneRule({ mode })}
                  data-testid={`final-lane-mode-${mode}`}
                  className={cn(
                    'min-h-9 rounded-lg border px-2.5 font-semibold',
                    laneRule.mode === mode ? 'border-indigo-600 bg-indigo-600 text-white' : 'border-slate-300 bg-white text-slate-700 hover:bg-slate-50',
                  )}
                >
                  {text}
                </button>
              ))}
            </div>
          )}
          {!unitPublished && rankMode && (
            <p className="text-xs leading-relaxed text-slate-600" data-testid="final-rank-help">
              依預賽名次排道：{laneOrderText(laneRule.order)}。人數比規則的名次多時平均分成幾組（第 1 組是預賽名次最前面的）。
              還沒儲存過的決賽名單會自動排好；先看結果，可以在表格的「組-道」直接修改，確定後按「公布決賽道次」，導師的年級賽程才會顯示組道。
              {heatUnit?.status !== 'published' && ' 預賽成績也要公布，導師才看得到。'}
            </p>
          )}
          {!unitPublished && !rankMode && (
            <p className="text-xs leading-relaxed text-slate-600">
              按「決賽抽籤」由電腦把晉級的人分到各組、各道（每組 {laneCount} 道，超過就分多組；道數在「抽籤分組」設定）。
              抽完先看結果，不滿意可以重抽，或在表格的「組-道」直接修改；確定後按「公布決賽道次」，導師的年級賽程才會顯示組道。
              {heatUnit?.status !== 'published' && ' 預賽成績也要公布，導師才看得到。'}
            </p>
          )}
          {!unitPublished && rankMode && laneKey !== '' && hasLanes && !current.arranged && (
            <p className="rounded-lg bg-white px-2.5 py-1.5 text-sm font-semibold text-indigo-900" role="status" data-testid="final-rank-auto">
              已依預賽名次自動排好道次（下面表格的「組-道」），還沒儲存、導師還看不到。確定後按「公布決賽道次」。
            </p>
          )}
          {current.arranged === 'rank' && dirty && (
            <p className="rounded-lg bg-white px-2.5 py-1.5 text-sm font-semibold text-indigo-900" role="status" data-testid="final-rank-result">
              已依預賽名次排好（下面表格的「組-道」），還沒儲存、導師還看不到。可以直接改表格；確定後按「公布決賽道次」。
            </p>
          )}
          {!unitPublished && rankTies.length > 0 && (
            <p className="text-sm font-semibold text-amber-800" role="alert" data-testid="final-rank-ties">
              預賽同名次：
              {rankTies.map((keys) => keys.map((k) => whoText(rows.find((r) => r.key === k), k)).join('、')).join('；')}
              。依報名順序排道，請確認道次（要換可以直接改表格的「組-道」）。
            </p>
          )}
          {current.arranged === 'draw' && dirty && (
            <p className="rounded-lg bg-white px-2.5 py-1.5 text-sm font-semibold text-indigo-900" role="status" data-testid="final-draw-result">
              已抽好（下面表格的「組-道」），還沒儲存、導師還看不到。可以再按「重抽」，或直接改表格；確定後按「公布決賽道次」。
            </p>
          )}
          {lanesPublished && !unitPublished && dirty && !current.arranged && (
            <p className="text-sm font-semibold text-amber-800" data-testid="final-lanes-dirty">
              道次改過還沒儲存：按「儲存」或「公布決賽道次」後，導師看到的道次才會更新。
            </p>
          )}
          {!rankMode && drawBlocked && !unitPublished && (
            <p className="text-xs leading-relaxed text-slate-600" data-testid="final-draw-blocked">
              {drawBlocked}
            </p>
          )}
          {rankMode && rankBlocked && !unitPublished && (
            <p className="text-xs leading-relaxed text-slate-600" data-testid="final-rank-blocked">
              {rankBlocked}
            </p>
          )}
          {!unitPublished && (
            <div className="flex flex-wrap gap-2">
              {rankMode && (
                <Button
                  variant="success"
                  icon={<ListOrdered className="size-4" />}
                  onClick={() => void runRankLanes()}
                  disabled={busy || rankBlocked !== null}
                  data-testid="final-rank-lanes"
                >
                  {hasLanes ? '重新依預賽名次排道' : '依預賽名次排道'}
                </Button>
              )}
              {!rankMode && (
                <Button
                  variant="success"
                  icon={<Presentation className="size-4" />}
                  onClick={() => void openDrawShow()}
                  disabled={busy || drawBlocked !== null}
                  data-testid="final-draw-show"
                >
                  抽籤展示（投影用）
                </Button>
              )}
              {!rankMode && (
                <Button
                  icon={<Shuffle className="size-4" />}
                  onClick={() => void runDraw()}
                  disabled={busy || drawBlocked !== null}
                  data-testid="final-draw"
                >
                  {hasLanes ? '重抽' : '決賽抽籤'}
                </Button>
              )}
              {(!lanesPublished || dirty) && (
                <Button
                  variant="primary"
                  icon={<Megaphone className="size-4" />}
                  onClick={() => void publishLanes()}
                  disabled={busy || !hasLanes}
                  data-testid="final-lanes-publish"
                >
                  公布決賽道次
                </Button>
              )}
              {lanesPublished && (
                <Button icon={<EyeOff className="size-4" />} onClick={() => void unpublishLanes()} disabled={busy} data-testid="final-lanes-unpublish">
                  取消公布道次
                </Button>
              )}
            </div>
          )}
          {!unitPublished && rankMode && (
            <details className="group rounded-lg border border-indigo-200 bg-white" data-testid="lane-rule">
              <summary className="flex min-h-10 cursor-pointer list-none items-center gap-1 px-2.5 text-sm font-semibold text-indigo-800 hover:bg-indigo-50 [&::-webkit-details-marker]:hidden">
                <ChevronDown className="size-4 transition-transform group-open:rotate-180 motion-reduce:transition-none" aria-hidden />
                修改排道規則（所有決賽共用）
              </summary>
              <div className="border-t border-indigo-100 p-2.5">
                <LaneRuleEditor
                  order={laneRule.order}
                  maxLane={Math.max(6, laneCount)}
                  onSave={(order) => {
                    saveLaneRule({ order });
                    toast('已儲存排道規則。要套用到這個決賽，請按「依預賽名次排道」', 'success');
                  }}
                />
              </div>
            </details>
          )}
        </section>
      )}

      {rows.length > 0 && (
        <>
          <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
            {!readOnly && (
              <Button variant="primary" icon={<Save className="size-4" />} onClick={save} disabled={busy || !dirty}>
                {busy ? '儲存中…' : '儲存'}
              </Button>
            )}
            <span className="flex flex-wrap items-center gap-x-3 gap-y-1 text-sm" data-testid="unit-summary">
              <span className="font-semibold text-slate-700">
                {`${filled}/${rows.length} 有成績`}
              </span>
              {invalid > 0 && (
                <span className="inline-flex items-center gap-1 font-bold text-red-700">
                  <AlertTriangle className="size-4" aria-hidden />
                  {invalid} 格看不懂
                </span>
              )}
              {odd > 0 && (
                <span className="inline-flex items-center gap-1 font-bold text-amber-700" data-testid="unit-odd-marks">
                  <AlertTriangle className="size-4" aria-hidden />
                  {odd} 格不太像{def.item}的成績
                </span>
              )}
              {ties > 0 && <span className="font-semibold text-amber-700">{ties} 人同分</span>}
              {filled === rows.length && invalid === 0 && (
                <span className="inline-flex items-center gap-1 font-semibold text-emerald-700">
                  <CheckCircle2 className="size-4" aria-hidden />
                  全部填好了
                </span>
              )}
              {dirty && <span className="text-slate-500">（還沒儲存）</span>}
            </span>
          </div>

          <div className="flex flex-wrap items-center gap-x-4 gap-y-2 text-sm">
            {isHeat && (
              <label className="flex items-center gap-1.5 font-semibold text-slate-700">
                取前
                <input
                  type="number"
                  inputMode="numeric"
                  min={1}
                  max={50}
                  value={qualifyN}
                  disabled={readOnly}
                  onChange={(e) => setState((s) => ({ ...s, qualifyN: Math.max(1, Math.min(50, Number(e.target.value) || 1)), edited: true }))}
                  aria-label="晉級人數"
                  className="h-10 w-14 rounded-lg border border-slate-300 text-center text-base font-bold tabular-nums"
                />
                名晉級決賽
              </label>
            )}
            <label className="flex min-h-10 cursor-pointer items-center gap-1.5 text-slate-700">
              <input type="checkbox" checked={byRank} onChange={(e) => setByRank(e.target.checked)} className="size-4" />
              依名次排序
            </label>
            {!readOnly && (
              <label className="flex min-h-10 cursor-pointer items-center gap-1.5 text-slate-700">
                <input
                  type="checkbox"
                  checked={manualPlace}
                  onChange={(e) => toggleManualPlace(e.target.checked)}
                  className="size-4"
                  data-testid="manual-place-toggle"
                />
                {field ? '手動指定名次（同分由裁判判定時）' : '手動指定名次（同分時）'}
              </label>
            )}
          </div>

          {!readOnly && (
            <p className="text-xs leading-relaxed text-slate-500">
              {field
                ? `照紙本打成績（最遠一次、跳高最高高度，${hint}），按 Enter 跳下一格。名次會自動算（越遠、越高越前面，同成績同名次）；同分要由裁判判定時，勾「手動指定名次」再填。沒有量成績的人空白就好（不排名次）。`
                : `照紙本打成績（${hint}），按 Enter 跳下一格；從試算表複製一整欄，貼在第一格會往下填。棄權、未完成、犯規在「狀態」選，不用打成績。名次會自動算。`}
              {placeLimit !== null && (
                <span className="mt-1 block font-semibold text-slate-700" data-testid="place-limit-note">
                  名次只排到第 {placeLimit} 名，第 {placeLimit + 1} 名以後不排名次（手動也不能填）。同分照常並列：例如第 5 名兩人並列，下一位是第 7 名，就沒有第 6 名；第 {placeLimit} 名三人並列就三個都是第 {placeLimit} 名。
                </span>
              )}
            </p>
          )}

          <MeetRecordBanner def={def} rows={rows} people={people} />

          <div className="-mx-4 overflow-x-auto sm:mx-0">
            <table className="w-full min-w-[20rem] border-y border-slate-200 bg-white text-sm sm:rounded-xl sm:border" data-testid="result-table">
              <thead className="bg-slate-50 text-xs text-slate-500">
                <tr>
                  <th className="w-12 px-2 py-2 text-center font-semibold">{field ? '編號' : '組-道'}</th>
                  <th className="px-2 py-2 text-left font-semibold">
                    班級<span className="sm:hidden">／{team ? '隊' : '姓名'}</span>
                  </th>
                  <th className="hidden px-2 py-2 text-left font-semibold sm:table-cell">{team ? '隊員' : '姓名'}</th>
                  <th className="px-1 py-2 text-left font-semibold">成績</th>
                  <th className="px-1 py-2 text-left font-semibold">狀態</th>
                  <th className="w-16 px-2 py-2 text-center font-semibold sm:w-36">名次</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {shown.map((r, i) => {
                  const rank = ranks[r.key];
                  const p = people(r);
                  const bad = parseMark(def.item, r.mark) === 'invalid';
                  const warn = bad ? null : markWarning(def.item, r.mark);
                  const isQ = qualified.has(r.key);
                  const isCut = cutoffTie.has(r.key);
                  const who = p.name ?? (p.members.length ? p.members.join('、') : null);
                  return (
                    <tr
                      key={r.key}
                      data-testid="result-row"
                      data-row-key={r.key}
                      data-differ={differ.has(r.key) || undefined}
                      className={cn(
                        isQ && 'bg-emerald-50/70',
                        isCut && 'bg-amber-50',
                        notQualified.has(r.key) && 'bg-red-50',
                        differ.has(r.key) && 'bg-yellow-200/80',
                        r.status && 'text-slate-400',
                      )}
                    >
                      <td className="px-2 py-1.5 text-center font-mono font-bold text-slate-600 tabular-nums">
                        {laneEditable ? (
                          <LaneInput row={r} label={`${r.classCode}${p.name ? ` ${p.name}` : ''} 組道`} onChange={(patch) => patchRow(r.key, patch)} />
                        ) : (
                          laneText(r)
                        )}
                      </td>
                      <td className="px-2 py-1.5">
                        <div className="font-mono font-bold text-slate-800 tabular-nums">{r.classCode}</div>
                        {who && (
                          <div className={cn('leading-tight text-slate-600 sm:hidden', team ? 'text-[11px]' : 'text-sm')}>{who}</div>
                        )}
                      </td>
                      <td className={cn('hidden px-2 py-1.5 text-slate-700 sm:table-cell', team && 'text-xs text-slate-500')}>{who ?? '—'}</td>
                      <td className="px-1 py-1.5">
                        <input
                          data-mark-input
                          data-testid={`mark-${r.key}`}
                          value={r.mark}
                          disabled={readOnly}
                          maxLength={20}
                          onChange={(e) => patchRow(r.key, { mark: e.target.value })}
                          onKeyDown={onKeyDown}
                          onPaste={(e) => onPaste(e, i)}
                          inputMode="decimal"
                          autoComplete="off"
                          aria-label={`${r.classCode}${p.name ? ` ${p.name}` : ''} 成績`}
                          aria-invalid={bad || undefined}
                          title={bad ? `看不懂，${hint}` : undefined}
                          className={cn(
                            'h-10 w-[5.5rem] rounded-lg border px-2 text-center font-mono text-base font-bold tabular-nums disabled:bg-slate-50 sm:w-28',
                            bad ? 'border-red-400 bg-red-50 text-red-800' : warn ? 'border-amber-400 bg-amber-50 text-amber-900' : 'border-slate-300 bg-white text-slate-900',
                          )}
                        />
                        {bad && <p className="mt-0.5 text-[11px] leading-tight text-red-700">{hint}</p>}
                        {warn && (
                          <div className="mt-0.5 max-w-[11rem] text-[11px] leading-tight text-amber-800" data-testid="mark-warning">
                            {warn.message}
                            {warn.fix && !readOnly && (
                              <button
                                type="button"
                                onClick={() => patchRow(r.key, { mark: warn.fix! })}
                                className="mt-0.5 block rounded-md border border-amber-400 bg-white px-1.5 py-0.5 text-xs font-bold text-amber-900 hover:bg-amber-100"
                                data-testid="mark-warning-fix"
                              >
                                改成 {warn.fix}
                              </button>
                            )}
                          </div>
                        )}
                      </td>
                      <td className="px-1 py-1.5">
                        <select
                          value={r.status}
                          disabled={readOnly}
                          onChange={(e) => patchRow(r.key, { status: e.target.value as ResultStatus })}
                          aria-label={`${r.classCode}${p.name ? ` ${p.name}` : ''} 狀態`}
                          data-testid={`status-${r.key}`}
                          className={cn(
                            'h-10 w-[4.5rem] rounded-lg border border-slate-300 bg-white px-1 text-sm disabled:bg-slate-50 sm:w-24',
                            r.status && 'border-slate-400 font-bold text-slate-700',
                          )}
                        >
                          {STATUS_OPTIONS.map((o) => (
                            <option key={o.id} value={o.id}>
                              {o.label}
                            </option>
                          ))}
                        </select>
                      </td>
                      <td className="px-1.5 py-1.5 text-center" data-testid="row-place">
                        {placeMode && !readOnly ? (
                          <input
                            // 用文字格＋數字鍵盤：數字格在滑鼠滾輪、觸控板滑過時會偷偷改數字
                            type="text"
                            inputMode="numeric"
                            pattern="[0-9]*"
                            maxLength={3}
                            data-place-input
                            onKeyDown={onKeyDown}
                            onFocus={(e) => e.currentTarget.select()}
                            value={r.place ?? ''}
                            onChange={(e) => {
                              const digits = e.target.value.replace(/[^0-9]/g, '');
                              const v = Number(digits);
                              if (digits && placeLimit !== null && v > placeLimit) {
                                toast(`名次只排到第 ${placeLimit} 名，第 ${placeLimit + 1} 名以後不排名次`, 'error');
                                patchRow(r.key, { place: null });
                                return;
                              }
                              patchRow(r.key, { place: digits && Number.isInteger(v) && v >= 1 && v <= 200 ? v : null });
                            }}
                            aria-label={`${r.classCode}${p.name ? ` ${p.name}` : ''} 指定名次`}
                            className="h-9 w-12 rounded-lg border border-blue-300 text-center text-base font-bold tabular-nums placeholder:font-normal placeholder:text-slate-400"
                          />
                        ) : (
                          <span className="text-lg font-black text-slate-900 tabular-nums" data-testid="place-value">
                            {rank?.place ?? ''}
                          </span>
                        )}
                        <div className="mt-0.5 flex flex-col items-center gap-0.5 sm:flex-row sm:flex-wrap sm:justify-center">
                          {rank && !rank.auto && <span className="text-[11px] text-blue-700">手動</span>}
                          {rank?.tie && !isCut && <Badge tone="amber" testId="tie-badge">同分</Badge>}
                          {isQ && <Badge tone="green" testId="qualified-badge">晉級</Badge>}
                          {isCut && <Badge tone="amber" testId="cutoff-badge">同分待決定</Badge>}
                          {differ.has(r.key) && <Badge tone="amber" testId="differ-badge">兩邊不同，用你的</Badge>}
                          {notQualified.has(r.key) && <Badge tone="red" testId="not-qualified-badge">不再晉級</Badge>}
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
          {q && q.tieAtCutoff.length > 0 && (
            <p className="text-sm text-amber-800">
              最後一個晉級名額有 {q.tieAtCutoff.length} 人同分：請管理者決定誰晉級（勾「手動指定名次」填名次）。
            </p>
          )}
          {q && q.tieByHeat.length > 0 && (
            <p className="text-sm text-amber-800" data-testid="tie-by-heat">
              最後一個晉級名額有 {q.tieByHeat.length} 人同分：依競賽規則「依分組先後順序排定」，前面組別的先晉級。要改的話勾「手動指定名次」。
            </p>
          )}
        </>
      )}

      <PhotoSection def={def} auth={auth} readOnly={readOnly} />
    </div>
  );
}

function Badge({ tone, testId, children }: { tone: 'amber' | 'green' | 'red'; testId: string; children: string }) {
  return (
    <span
      data-testid={testId}
      className={cn(
        'whitespace-nowrap rounded-full px-1.5 text-[11px] font-bold leading-4',
        tone === 'amber' ? 'bg-amber-200 text-amber-900' : tone === 'red' ? 'bg-red-600 text-white' : 'bg-emerald-600 text-white',
      )}
    >
      {children}
    </span>
  );
}

const PDF_MAX_PAGES = 10;

/** 蓋章成績單照片：拍照或選圖片／PDF 上傳（先縮小；PDF 每頁一張）、縮圖、看大圖、刪除 */
function PhotoSection({ def, auth, readOnly }: { def: UnitDef; auth: Auth; readOnly: boolean }) {
  const unitPhotos = useResults((s) => s.units[def.id]?.photos);
  const photos = unitPhotos ?? [];
  const [uploading, setUploading] = useState(false);
  const [viewing, setViewing] = useState<string | null>(null);
  const fileRef = useRef<HTMLInputElement>(null);
  const pickRef = useRef<HTMLInputElement>(null);

  const onFile = async (file: File | undefined) => {
    if (!file) return;
    setUploading(true);
    try {
      const sources = isPdf(file) ? await pdfToImages(file, PDF_MAX_PAGES) : [file];
      for (const src of sources) {
        const blob = await shrinkPhoto(src);
        await useResults.getState().uploadPhoto(def.id, blob, auth);
      }
      toast(sources.length > 1 ? `已上傳 ${sources.length} 頁` : '照片已上傳', 'success');
    } catch (err) {
      toast(err instanceof Error ? err.message : '上傳失敗', 'error');
    } finally {
      setUploading(false);
      if (fileRef.current) fileRef.current.value = '';
      if (pickRef.current) pickRef.current.value = '';
    }
  };

  const remove = async (photoId: string) => {
    const ok = await confirmDialog({ title: '刪除照片', message: '確定刪除這張成績單照片？', confirmText: '刪除', danger: true });
    if (!ok) return;
    try {
      await useResults.getState().deletePhoto(def.id, photoId, auth);
      toast('已刪除照片', 'success');
    } catch (err) {
      toast(err instanceof Error ? err.message : '刪除失敗', 'error');
    }
  };

  return (
    <section className="space-y-2 rounded-xl border border-slate-200 bg-white p-3" data-testid="photo-section" aria-label="蓋章成績單照片">
      <div className="flex flex-wrap items-center gap-2">
        <h3 className="flex-1 text-sm font-bold whitespace-nowrap text-slate-800">蓋章成績單照片（{photos.length} 張）</h3>
        {!readOnly && (
          <>
            <input
              ref={fileRef}
              type="file"
              accept="image/*"
              capture="environment"
              className="sr-only"
              data-testid="photo-input"
              aria-label="選擇成績單照片"
              onChange={(e) => void onFile(e.target.files?.[0])}
            />
            <input
              ref={pickRef}
              type="file"
              accept="image/*,application/pdf,.pdf"
              className="sr-only"
              data-testid="photo-file-input"
              aria-label="選擇成績單圖片或 PDF"
              onChange={(e) => void onFile(e.target.files?.[0])}
            />
            <Button icon={<Camera className="size-4" />} onClick={() => fileRef.current?.click()} disabled={uploading}>
              {uploading ? '上傳中…' : '拍照上傳蓋章成績單'}
            </Button>
            <Button icon={<FileUp className="size-4" />} onClick={() => pickRef.current?.click()} disabled={uploading}>
              選檔案（圖片／PDF）
            </Button>
          </>
        )}
      </div>
      {photos.length === 0 ? (
        <p className="text-xs text-slate-500">還沒有照片。比賽完、裁判蓋章後，把紙本成績單拍下來上傳（也可以選掃描好的 PDF），之後有疑問可以對照。</p>
      ) : (
        <ul className="flex flex-wrap gap-2">
          {photos.map((p) => (
            <li key={p.id} className="relative">
              <PhotoThumb photoId={p.id} auth={auth} onOpen={setViewing} />
              {!readOnly && (
                <button
                  type="button"
                  onClick={() => remove(p.id)}
                  aria-label="刪除照片"
                  title="刪除照片"
                  className="absolute -top-2 -right-2 flex size-7 items-center justify-center rounded-full border border-slate-200 bg-white text-rose-600 shadow hover:bg-rose-50"
                >
                  <Trash2 className="size-3.5" aria-hidden />
                </button>
              )}
            </li>
          ))}
        </ul>
      )}
      <PhotoViewer url={viewing} title={`${def.label} 成績單`} onClose={() => setViewing(null)} />
    </section>
  );
}

/** 決賽組道：打 1-3、13 或 4（只有道次），離開格子時整理；看不懂的維持原樣不存 */
function LaneInput({ row, label, onChange }: { row: ResultRow; label: string; onChange: (patch: Partial<ResultRow>) => void }) {
  const current = row.lane === null ? '' : formatDrawCode({ heat: row.heat, lane: row.lane });
  const [text, setText] = useState(current);
  const [synced, setSynced] = useState(current);
  if (synced !== current) {
    setSynced(current);
    setText(current);
  }
  const parsed = parseDrawCode(text);
  const bad = parsed === 'invalid';
  return (
    <input
      value={text}
      onChange={(e) => setText(e.target.value)}
      onBlur={() => {
        if (parsed === 'invalid') return;
        onChange(parsed ? { heat: parsed.heat, lane: parsed.lane } : { heat: null, lane: null });
      }}
      inputMode="numeric"
      autoComplete="off"
      placeholder="組-道"
      aria-label={label}
      aria-invalid={bad || undefined}
      data-testid={`lane-${row.key}`}
      className={cn(
        'h-9 w-14 rounded-lg border px-1 text-center font-mono text-sm font-bold tabular-nums placeholder:text-[11px] placeholder:font-normal placeholder:text-slate-400',
        bad ? 'border-red-400 bg-red-50 text-red-800' : 'border-slate-300 bg-white text-slate-800',
      )}
    />
  );
}

/** 確認對話框的多段文字（一段一行） */
function paragraphs(lines: string[]) {
  return (
    <div className="space-y-1.5">
      {lines.map((line) => (
        <p key={line}>{line}</p>
      ))}
    </div>
  );
}
