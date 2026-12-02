// 自訂匯出（管理者）：選範本（器材清單、志工表、公差表、裁判分工表…）或自己勾欄位，
// 選範圍與受眾，再匯出 Excel（.csv）、列印／PDF 或存成圖片。放在 Modal 裡使用。
// 另有「競賽表格」：各班參賽名單、檢錄名單、成績記錄表、頒獎名單（見 features/results/CompetitionExport.tsx）。
import { createContext, useContext, useLayoutEffect, useRef, useState, type PointerEvent as ReactPointerEvent, type ReactNode } from 'react';
import { audiencesOf } from '@shared/blocks';
import { ALL_RANGE, rangeOptions } from '@shared/gradeSchedule';
import type { Day, ProjectData } from '@shared/types';
import { useMeetName } from '../../hooks/useMeetName';
import { useProject } from '../../stores/project';
import { Chip } from '../../ui/Chip';
import { cn } from '../../ui/cn';
import { A4Preview } from '../A4Preview';
import { CompetitionExport } from '../results/CompetitionExport';
import { COMPETITION_TABLES, isCompetitionTable } from '../results/competitionTables';
import {
  buildTable,
  COLUMNS,
  equipmentSummary,
  PRESETS,
  type ColumnId,
  type ExportTable,
} from './customExport';
import { ExportOutput } from './ExportOutput';
import {
  fitScale,
  FONT_LABEL,
  FONT_PX,
  loadLayout,
  pageContentPx,
  resizeColumns,
  saveLayout,
  toPercents,
  widthKey,
  type FontSize,
  type SheetLayout,
} from './sheetLayout';

/** 紙本表格的字級與欄寬（預覽、列印、圖片共用） */
const SheetCtx = createContext<{ fontPx: number; widths: Record<string, number[]> }>({ fontPx: 12, widths: {} });
/** 只有畫面上的預覽可以拖拉欄寬（列印、圖片不顯示拖拉把手） */
const ResizeCtx = createContext<((key: string, widths: number[]) => void) | null>(null);

/** 範圍：全部、某個分類，或某一天（'day:<id>'） */
function daysInScope(dates: Day[], scope: string): Day[] {
  if (scope === ALL_RANGE) return dates;
  if (scope.startsWith('day:')) return dates.filter((d) => d.id === scope.slice(4));
  return dates.filter((d) => (d.category || '') === scope);
}

/** 比賽日按鈕上的短名稱，例如「12/14 (一) 立定跳遠」→「12/14」 */
const shortDay = (label: string) => label.split(/\s/)[0] || label;

export function CustomExportPanel() {
  const venues = useProject((s) => s.venues);
  const dates = useProject((s) => s.dates);
  const events = useProject((s) => s.events);
  const settings = useProject((s) => s.settings);
  const audiences = audiencesOf(settings);

  const [presetId, setPresetId] = useState<string>(PRESETS[0].id);
  const [customCols, setCustomCols] = useState<ColumnId[]>(PRESETS.find((p) => p.id === 'custom')!.columns);
  const [scope, setScope] = useState(ALL_RANGE);
  const [audienceId, setAudienceId] = useState<string>('');

  const competition = isCompetitionTable(presetId) ? presetId : null;
  const preset = PRESETS.find((p) => p.id === presetId) ?? PRESETS[0];
  const data: ProjectData = { venues, dates, events, settings };
  const days = daysInScope(dates, scope);
  const table: ExportTable =
    preset.id === 'equipmentSummary'
      ? equipmentSummary(data, days, audienceId || null)
      : buildTable(data, days, audiences, {
          columns: preset.id === 'custom' ? customCols : preset.columns,
          onlyWith: preset.onlyWith,
          audienceId: audienceId || null,
        });

  const scopeLabel = scope === ALL_RANGE ? '' : scope.startsWith('day:') ? (days[0]?.label ?? '') : scope;
  const audienceLabel = audiences.find((a) => a.id === audienceId)?.label ?? '';
  const title = [preset.id === 'custom' ? '賽程資料' : preset.label, audienceLabel]
    .filter(Boolean)
    .join('－');
  const subtitle = scopeLabel;
  const fileBase = [title, scopeLabel]
    .filter(Boolean)
    .join('_')
    .replace(/[\\/:*?"<>|\s]/g, '');

  const toggleCol = (id: ColumnId) =>
    setCustomCols((cols) => (cols.includes(id) ? cols.filter((c) => c !== id) : [...cols, id]));

  const [layout, setLayout] = useState<SheetLayout>(loadLayout);
  const updateLayout = (patch: Partial<SheetLayout> | ((l: SheetLayout) => Partial<SheetLayout>)) =>
    setLayout((l) => {
      const next = { ...l, ...(typeof patch === 'function' ? patch(l) : patch) };
      saveLayout(next);
      return next;
    });
  const onResize = (key: string, w: number[]) => updateLayout((l) => ({ widths: { ...l.widths, [key]: w } }));
  const ctx = { fontPx: FONT_PX[layout.font], widths: layout.widths };
  const content = (
    <SheetCtx.Provider value={ctx}>
      <ExportSheet title={title} subtitle={subtitle} table={table} />
    </SheetCtx.Provider>
  );

  // 縮成一頁：在畫面外量內容高度，算出縮小比例
  const measureRef = useRef<HTMLDivElement>(null);
  const [fit, setFit] = useState<{ scale: number; height: number } | null>(null);
  const signature = JSON.stringify([title, subtitle, table, layout]);
  useLayoutEffect(() => {
    const el = measureRef.current;
    if (!layout.fit || !el) {
      setFit(null);
      return;
    }
    const page = pageContentPx(layout.landscape);
    const run = () =>
      setFit(
        fitScale(
          (w) => {
            el.style.width = `${w}px`;
            return el.offsetHeight;
          },
          page.width,
          page.height,
        ),
      );
    run();
    // 字型載完後高度可能不同，再算一次
    document.fonts?.ready.then(run).catch(() => {});
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [signature]);
  const hasWidths = table.header.length > 0 && Object.keys(layout.widths).length > 0;

  const sheet = (
    <div className={layout.landscape ? 'print-landscape' : undefined} data-fit-scale={fit?.scale ?? 1}>
      {fit && fit.scale < 1 ? (
        <div style={{ height: fit.height * fit.scale, overflow: 'hidden' }}>
          <div style={{ width: `${100 / fit.scale}%`, transform: `scale(${fit.scale})`, transformOrigin: 'top left' }}>
            {content}
          </div>
        </div>
      ) : (
        content
      )}
    </div>
  );

  return (
    <div className="space-y-4" data-testid="custom-export">
      <Field label="要匯出什麼">
        <div role="group" aria-label="範本" className="flex flex-wrap gap-1.5" data-testid="export-presets">
          {PRESETS.map((p) => (
            <Chip
              key={p.id}
              className="min-h-10"
              active={presetId === p.id}
              onClick={() => setPresetId(p.id)}
            >
              {p.label}
            </Chip>
          ))}
        </div>
      </Field>
      <Field label="競賽表格（選手名單、抽籤、成績）">
        <div role="group" aria-label="競賽表格" className="flex flex-wrap gap-1.5" data-testid="export-competition">
          {COMPETITION_TABLES.map((p) => (
            <Chip
              key={p.id}
              className="min-h-10"
              active={presetId === p.id}
              onClick={() => setPresetId(p.id)}
            >
              {p.label}
            </Chip>
          ))}
        </div>
      </Field>

      {competition ? (
        <CompetitionExport key={competition} kind={competition} dates={dates} />
      ) : (
        <>
          {preset.id === 'custom' && (
            <Field label="欄位（依勾選顯示）">
              <div className="flex flex-wrap gap-x-4 gap-y-2" data-testid="export-columns">
                {COLUMNS.map((c) => (
                  <label
                    key={c.id}
                    className="inline-flex min-h-9 items-center gap-1.5 text-sm font-semibold text-slate-700"
                  >
                    <input
                      type="checkbox"
                      className="size-4"
                      checked={customCols.includes(c.id)}
                      onChange={() => toggleCol(c.id)}
                    />
                    {c.label}
                  </label>
                ))}
              </div>
            </Field>
          )}

          <div className="grid gap-4 sm:grid-cols-[1fr_auto]">
            <Field label="範圍">
              <div role="group" aria-label="範圍" className="flex flex-wrap gap-1.5" data-testid="export-scope">
                {rangeOptions(dates).map((r) => (
                  <Chip key={r} active={scope === r} onClick={() => setScope(r)}>
                    {r}
                  </Chip>
                ))}
                {dates.map((d) => (
                  <Chip
                    key={d.id}
                    active={scope === `day:${d.id}`}
                    onClick={() => setScope(`day:${d.id}`)}
                    title={d.label}
                  >
                    {shortDay(d.label)}
                  </Chip>
                ))}
              </div>
            </Field>
            <Field label="受眾">
              <select
                aria-label="受眾"
                value={audienceId}
                onChange={(e) => setAudienceId(e.target.value)}
                className="min-h-10 w-full rounded-xl border border-slate-300 bg-white px-3 text-sm sm:w-40"
              >
                <option value="">不限</option>
                {audiences.map((a) => (
                  <option key={a.id} value={a.id}>
                    {a.label}
                  </option>
                ))}
              </select>
            </Field>
          </div>

          <Field label="版面微調">
            <div className="flex flex-wrap items-center gap-x-5 gap-y-2" data-testid="export-layout">
              <LayoutGroup label="字級">
                {(Object.keys(FONT_PX) as FontSize[]).map((f) => (
                  <Chip key={f} active={layout.font === f} onClick={() => updateLayout({ font: f })}>
                    {FONT_LABEL[f]}
                  </Chip>
                ))}
              </LayoutGroup>
              <LayoutGroup label="紙張">
                <Chip active={!layout.landscape} onClick={() => updateLayout({ landscape: false })}>
                  直式
                </Chip>
                <Chip active={layout.landscape} onClick={() => updateLayout({ landscape: true })}>
                  橫式
                </Chip>
              </LayoutGroup>
              <label className="inline-flex min-h-9 items-center gap-1.5 text-sm font-semibold text-slate-700">
                <input
                  type="checkbox"
                  className="size-4"
                  checked={layout.fit}
                  onChange={(e) => updateLayout({ fit: e.target.checked })}
                />
                縮成一頁
                {fit && fit.scale < 1 && <span className="font-normal text-slate-500">（{Math.round(fit.scale * 100)}%）</span>}
              </label>
              <Chip disabled={!hasWidths} className="disabled:opacity-40" onClick={() => updateLayout({ widths: {} })}>
                還原欄寬
              </Chip>
            </div>
            <p className="mt-1 text-xs text-slate-500">
              拖拉預覽表頭的欄位邊線可以調整欄寬。設定只存在這台電腦；Excel（.csv）只有文字，不含這些版面設定。
            </p>
          </Field>

          <ExportOutput
            countText={`共 ${table.rows.length} 筆${preset.onlyWith ? '（只列有填資料的項目）' : ''}`}
            table={table}
            fileBase={fileBase}
            emptyText={
              table.header.length === 0 ? '請至少勾選一個欄位' : table.rows.length === 0 ? '這個範圍沒有符合的項目' : null
            }
            preview={
              <A4Preview testId="export-preview" landscape={layout.landscape}>
                <ResizeCtx.Provider value={onResize}>{sheet}</ResizeCtx.Provider>
              </A4Preview>
            }
            sheet={sheet}
            landscape={layout.landscape}
          />
          {layout.fit && (
            <div aria-hidden className="pointer-events-none fixed top-0 -left-[20000px]">
              <div ref={measureRef}>{content}</div>
            </div>
          )}
        </>
      )}
    </div>
  );
}

function LayoutGroup({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div role="group" aria-label={label} className="inline-flex items-center gap-1.5">
      <span className="text-sm text-slate-500">{label}</span>
      {children}
    </div>
  );
}

function Field({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="min-w-0">
      <h3 className="mb-1.5 text-sm font-semibold text-slate-700">{label}</h3>
      {children}
    </div>
  );
}

/** 有「日期」欄時依日期分段（每天一個標題，表格裡不再重複日期）；Excel 仍保留日期欄 */
function groupByDate(table: ExportTable): { date: string | null; table: ExportTable }[] {
  if (table.header[0] !== '日期') return [{ date: null, table }];
  const groups: { date: string; table: ExportTable }[] = [];
  for (const row of table.rows) {
    const last = groups[groups.length - 1];
    if (last && last.date === row[0]) last.table.rows.push(row.slice(1));
    else groups.push({ date: row[0], table: { header: table.header.slice(1), rows: [row.slice(1)] } });
  }
  return groups;
}

/** 紙本表格（預覽、列印、圖片共用） */
function ExportSheet({ title, subtitle, table }: { title: string; subtitle: string; table: ExportTable }) {
  const meetName = useMeetName();
  return (
    <div className="text-slate-900">
      <header className="mb-4 border-b-4 border-slate-900 pb-2 text-center">
        {meetName && <p className="text-sm font-bold text-slate-700">{meetName}</p>}
        <h1 className="text-[22px] font-black tracking-wide">{title}</h1>
        {subtitle && <p className="mt-0.5 text-sm font-bold text-slate-600">{subtitle}</p>}
      </header>
      <div className="space-y-4">
        {groupByDate(table).map((g, i) => (
          <section key={i}>
            {g.date && <h2 className="mb-1 text-base font-black">{g.date}</h2>}
            {g.table.header.length > 0 ? <SheetTable table={g.table} /> : null}
          </section>
        ))}
      </div>
    </div>
  );
}

const COL_WIDTH: Record<string, string | undefined> = {
  時間: '7.2em',
  檢錄: '4.2em',
  受眾: '7em',
  '合計（處）': '5.5em',
  位置明細: '6.5em',
  日期: '9em',
};

/** 預設欄寬；器材總表的「器材」給固定寬度，讓「用在哪些項目」寬一點 */
const defaultWidth = (h: string, header: string[]) =>
  h === '器材' && header.includes('用在哪些項目') ? '8em' : COL_WIDTH[h];

function SheetTable({ table }: { table: ExportTable }) {
  const { fontPx, widths } = useContext(SheetCtx);
  const onResize = useContext(ResizeCtx);
  const tableRef = useRef<HTMLTableElement>(null);
  const key = widthKey(table.header);
  const saved = widths[key]?.length === table.header.length ? widths[key] : null;

  // 拖拉第 i 欄的右邊線：第一次拖時先把目前各欄寬度換成百分比
  const startDrag = (i: number, e: ReactPointerEvent<HTMLSpanElement>) => {
    const t = tableRef.current;
    if (!t || !onResize) return;
    e.preventDefault();
    const ths = Array.from(t.querySelectorAll<HTMLElement>('thead th'));
    const start = saved ?? toPercents(ths.map((th) => th.getBoundingClientRect().width));
    const tableW = t.getBoundingClientRect().width;
    const x0 = e.clientX;
    const handle = e.currentTarget;
    handle.setPointerCapture(e.pointerId);
    const move = (ev: PointerEvent) => onResize(key, resizeColumns(start, i, ((ev.clientX - x0) / tableW) * 100));
    const end = () => {
      handle.removeEventListener('pointermove', move);
      handle.removeEventListener('pointerup', end);
      handle.removeEventListener('pointercancel', end);
    };
    handle.addEventListener('pointermove', move);
    handle.addEventListener('pointerup', end);
    handle.addEventListener('pointercancel', end);
  };

  return (
    <table ref={tableRef} className="w-full table-fixed border-collapse leading-snug" style={{ fontSize: fontPx }}>
      {/* 固定欄寬：每天的表格對齊；時間、檢錄等短欄位給固定寬度，其餘平分；拖拉過就用百分比 */}
      <colgroup>
        {table.header.map((h, j) => (
          <col key={h} style={{ width: saved ? `${saved[j]}%` : defaultWidth(h, table.header) }} />
        ))}
      </colgroup>
      <thead>
        <tr className="bg-slate-100">
          {table.header.map((h, j) => (
            <th key={h} className="relative border border-slate-300 px-1.5 py-1 text-left font-bold whitespace-nowrap">
              {h}
              {onResize && j < table.header.length - 1 && (
                <span
                  role="separator"
                  aria-label={`調整「${h}」欄寬`}
                  data-testid="col-resize"
                  onPointerDown={(e) => startDrag(j, e)}
                  className="absolute top-0 -right-1.5 z-10 h-full w-3 cursor-col-resize touch-none hover:bg-blue-400/40 print:hidden"
                />
              )}
            </th>
          ))}
        </tr>
      </thead>
      <tbody>
        {table.rows.map((row, i) => (
          <tr key={i} className="break-inside-avoid align-top">
            {row.map((cell, j) => (
              <td
                key={j}
                className={cn(
                  'border border-slate-300 px-1.5 py-1 break-words whitespace-pre-line',
                  (table.header[j] === '時間' || table.header[j] === '檢錄') &&
                    'font-mono whitespace-nowrap tabular-nums',
                  table.header[j] === '項目' && 'font-bold',
                )}
              >
                {cell}
              </td>
            ))}
          </tr>
        ))}
      </tbody>
    </table>
  );
}
