// 一個項目（例：六男 60M 預賽）的成績輸入：照紙本一格一格打成績 → 自動排名、預賽晉級 → 拍照上傳蓋章成績單 → 儲存。
// Enter 跳下一格；從試算表複製一整欄，貼在第一格會往下填。已公布的項目紀錄組只能看（管理者可以改）。
// 「列印成績記錄表」印這個項目的紙本（現場手寫＋蓋章用）。
import { AlertTriangle, ArrowLeft, Camera, CheckCircle2, Lock, Printer, Save, Trash2 } from 'lucide-react';
import { useEffect, useMemo, useRef, useState, type ClipboardEvent, type KeyboardEvent } from 'react';
import { isTeamItem, itemKind, parseMark, qualifiers, rankRows, sortByRank, type UnitDef } from '@shared/results';
import { STATUS_LABELS, type ResultRow, type ResultStatus } from '@shared/resultTypes';
import { formatDrawCode, parseDrawCode } from '@shared/draw';
import { ApiError, type Auth } from '../../services/api';
import { useDraws } from '../../stores/draws';
import { useResults } from '../../stores/results';
import { useRoster } from '../../stores/roster';
import { Button } from '../../ui/Button';
import { cn } from '../../ui/cn';
import { confirmDialog } from '../../ui/ConfirmDialog';
import { toast } from '../../ui/Toast';
import { shrinkPhoto } from './photo';
import { baseRowsOf, finalHasHeat, rowFilled, unitProgress, useClassesByGrade, useRowPeople } from './resultData';
import { PhotoThumb, PhotoViewer, ProgressChip } from './ResultBits';
import { RecordSheetPrint } from './SheetPrint';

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
  const base = useMemo(
    () => baseRowsOf(def, defs, results.units, entries, drawCodes, classes),
    // 只在換項目、讀到雲端內容時重算（照片增刪不影響）
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [def.id, results.version, drawsVersion, rosterLoaded, entries],
  );

  // 草稿：換項目、讀到雲端內容（含儲存後）時換成雲端的內容
  const token = `${def.id}-${results.version}-${drawsVersion}-${rosterLoaded}`;
  const [state, setState] = useState({ token, rows: base.rows, qualifyN: base.qualifyN });
  if (state.token !== token) setState({ token, rows: base.rows, qualifyN: base.qualifyN });
  const rows = state.token === token ? state.rows : base.rows;
  const qualifyN = state.token === token ? state.qualifyN : base.qualifyN;
  const setRows = (update: (rows: ResultRow[]) => ResultRow[]) => setState((s) => ({ ...s, rows: update(s.rows) }));
  const patchRow = (key: string, patch: Partial<ResultRow>) => setRows((rs) => rs.map((r) => (r.key === key ? { ...r, ...patch } : r)));

  const [byRank, setByRank] = useState(false);
  const [manualPlace, setManualPlace] = useState(() => rows.some((r) => r.place !== null));
  const [busy, setBusy] = useState(false);
  const [printing, setPrinting] = useState(false);
  const rootRef = useRef<HTMLDivElement>(null);

  const isHeat = def.round === 'heat';
  const readOnly = saved?.status === 'published' && !isAdmin;
  // 田賽由裁判判定：直接填名次，成績選填（沒進前幾名的試跳、試擲通常不量）
  const field = itemKind(def.item) === 'field';
  const placeMode = field || manualPlace;
  // 決賽道次（預賽晉級後）由大會手動排：依預賽成績或重新抽籤都可以，直接填
  const laneEditable = !readOnly && !field && finalHasHeat(def, defs);
  const dirty = !sameRows(rows, base.rows) || (isHeat && qualifyN !== base.qualifyN);
  const ranks = useMemo(() => rankRows(def.item, rows), [def.item, rows]);
  const q = useMemo(() => (isHeat ? qualifiers(def.item, rows, qualifyN) : null), [isHeat, def.item, rows, qualifyN]);
  const qualified = useMemo(() => new Set(q?.qualified ?? []), [q]);
  const cutoffTie = useMemo(() => new Set(q?.tieAtCutoff ?? []), [q]);
  const shown = byRank ? sortByRank(rows, ranks) : rows;
  const invalid = rows.filter((r) => parseMark(def.item, r.mark) === 'invalid').length;
  const ties = rows.filter((r) => ranks[r.key]?.tie).length;
  const filled = rows.filter(rowFilled).length;
  const people = useRowPeople(def);
  const team = isTeamItem(def.item);
  const hint = itemKind(def.item) === 'track' ? '例 8.53 或 1:05.3' : '例 3.45（公尺）';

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
    }
    onBack();
  };

  const save = async () => {
    if (invalid) {
      const ok = await confirmDialog({
        title: '有成績看不懂',
        message: `有 ${invalid} 格成績看不懂（${hint}），不會排名。如果紙本就是這樣寫，可以先儲存，之後再改。`,
        confirmText: '仍要儲存',
      });
      if (!ok) return;
    }
    setBusy(true);
    try {
      await results.save(def.id, { rows: normRows(rows), ...(isHeat ? { qualifyN } : {}) }, auth);
      toast(`已儲存 ${def.label}`, 'success');
    } catch (err) {
      if (err instanceof ApiError && err.status === 403) toast('已公布，要修改請找管理者', 'error');
      else toast(err instanceof Error ? err.message : '儲存失敗', 'error');
    } finally {
      setBusy(false);
    }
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
      {base.note && !saved?.rows.length && (
        <p className="rounded-xl border border-amber-200 bg-amber-50 px-3 py-2 text-sm text-amber-900" data-testid="unit-note">
          {base.note}
        </p>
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
                {field ? `${rows.filter((r) => r.place !== null).length} 位有名次` : `${filled}/${rows.length} 有成績`}
              </span>
              {invalid > 0 && (
                <span className="inline-flex items-center gap-1 font-bold text-red-700">
                  <AlertTriangle className="size-4" aria-hidden />
                  {invalid} 格看不懂
                </span>
              )}
              {ties > 0 && <span className="font-semibold text-amber-700">{ties} 人同分</span>}
              {!field && filled === rows.length && invalid === 0 && (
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
                  onChange={(e) => setState((s) => ({ ...s, qualifyN: Math.max(1, Math.min(50, Number(e.target.value) || 1)) }))}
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
            {!readOnly && !field && (
              <label className="flex min-h-10 cursor-pointer items-center gap-1.5 text-slate-700">
                <input type="checkbox" checked={manualPlace} onChange={(e) => setManualPlace(e.target.checked)} className="size-4" />
                手動指定名次（同分時）
              </label>
            )}
          </div>

          {!readOnly && (
            <p className="text-xs leading-relaxed text-slate-500">
              {field
                ? `田賽由裁判判定名次：照紙本在「名次」欄直接填名次（按 Enter 跳下一格），沒有名次的空白就好。成績（最遠一次、跳高最高高度，${hint}）有紀錄再填，沒有可以不填。`
                : `照紙本打成績（${hint}），按 Enter 跳下一格；從試算表複製一整欄，貼在第一格會往下填。棄權、未完成、犯規在「狀態」選，不用打成績。名次會自動算。`}
            </p>
          )}

          <div className="-mx-4 overflow-x-auto sm:mx-0">
            <table className="w-full min-w-[20rem] border-y border-slate-200 bg-white text-sm sm:rounded-xl sm:border" data-testid="result-table">
              <thead className="bg-slate-50 text-xs text-slate-500">
                <tr>
                  <th className="w-12 px-2 py-2 text-center font-semibold">{field ? '編號' : '組-道'}</th>
                  <th className="px-2 py-2 text-left font-semibold">
                    班級<span className="sm:hidden">／{team ? '隊' : '姓名'}</span>
                  </th>
                  <th className="hidden px-2 py-2 text-left font-semibold sm:table-cell">{team ? '隊員' : '姓名'}</th>
                  <th className="px-1 py-2 text-left font-semibold">{field ? '成績（選填）' : '成績'}</th>
                  <th className="px-1 py-2 text-left font-semibold">狀態</th>
                  <th className="w-16 px-2 py-2 text-center font-semibold sm:w-36">名次</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {shown.map((r, i) => {
                  const rank = ranks[r.key];
                  const p = people(r);
                  const bad = parseMark(def.item, r.mark) === 'invalid';
                  const isQ = qualified.has(r.key);
                  const isCut = cutoffTie.has(r.key);
                  const who = p.name ?? (p.members.length ? p.members.join('、') : null);
                  return (
                    <tr
                      key={r.key}
                      data-testid="result-row"
                      data-row-key={r.key}
                      className={cn(isQ && 'bg-emerald-50/70', isCut && 'bg-amber-50', r.status && 'text-slate-400')}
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
                          placeholder={field ? '選填' : ''}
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
                            bad ? 'border-red-400 bg-red-50 text-red-800' : 'border-slate-300 bg-white text-slate-900',
                          )}
                        />
                        {bad && <p className="mt-0.5 text-[11px] leading-tight text-red-700">{hint}</p>}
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
                            type="number"
                            inputMode="numeric"
                            min={1}
                            max={200}
                            data-place-input
                            onKeyDown={onKeyDown}
                            value={r.place ?? ''}
                            placeholder={rank?.auto && rank.place ? String(rank.place) : ''}
                            onChange={(e) => {
                              const v = Number(e.target.value);
                              patchRow(r.key, { place: e.target.value && Number.isInteger(v) && v >= 1 && v <= 200 ? v : null });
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
                          {rank && !rank.auto && !field && <span className="text-[11px] text-blue-700">手動</span>}
                          {rank?.tie && !isCut && <Badge tone="amber" testId="tie-badge">同分</Badge>}
                          {isQ && <Badge tone="green" testId="qualified-badge">晉級</Badge>}
                          {isCut && <Badge tone="amber" testId="cutoff-badge">同分待決定</Badge>}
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
        </>
      )}

      <PhotoSection def={def} auth={auth} readOnly={readOnly} />
    </div>
  );
}

function Badge({ tone, testId, children }: { tone: 'amber' | 'green'; testId: string; children: string }) {
  return (
    <span
      data-testid={testId}
      className={cn(
        'whitespace-nowrap rounded-full px-1.5 text-[11px] font-bold leading-4',
        tone === 'amber' ? 'bg-amber-200 text-amber-900' : 'bg-emerald-600 text-white',
      )}
    >
      {children}
    </span>
  );
}

/** 蓋章成績單照片：拍照上傳（先縮小）、縮圖、看大圖、刪除 */
function PhotoSection({ def, auth, readOnly }: { def: UnitDef; auth: Auth; readOnly: boolean }) {
  const unitPhotos = useResults((s) => s.units[def.id]?.photos);
  const photos = unitPhotos ?? [];
  const [uploading, setUploading] = useState(false);
  const [viewing, setViewing] = useState<string | null>(null);
  const fileRef = useRef<HTMLInputElement>(null);

  const onFile = async (file: File | undefined) => {
    if (!file) return;
    setUploading(true);
    try {
      const blob = await shrinkPhoto(file);
      await useResults.getState().uploadPhoto(def.id, blob, auth);
      toast('照片已上傳', 'success');
    } catch (err) {
      toast(err instanceof Error ? err.message : '上傳失敗', 'error');
    } finally {
      setUploading(false);
      if (fileRef.current) fileRef.current.value = '';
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
            <Button icon={<Camera className="size-4" />} onClick={() => fileRef.current?.click()} disabled={uploading}>
              {uploading ? '上傳中…' : '拍照上傳蓋章成績單'}
            </Button>
          </>
        )}
      </div>
      {photos.length === 0 ? (
        <p className="text-xs text-slate-500">還沒有照片。比賽完、裁判蓋章後，把紙本成績單拍下來上傳，之後有疑問可以對照。</p>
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
