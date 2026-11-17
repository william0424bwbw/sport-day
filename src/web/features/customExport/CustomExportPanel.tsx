// 自訂匯出（管理者）：選範本（器材清單、志工表、公差表、裁判分工表…）或自己勾欄位，
// 選範圍與受眾，再匯出 Excel（.csv）、列印／PDF 或存成圖片。放在 Modal 裡使用。
import { ImageDown, Printer, Table } from 'lucide-react';
import { useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { audiencesOf } from '@shared/blocks';
import { ALL_RANGE, rangeOptions } from '@shared/gradeSchedule';
import type { Day, ProjectData } from '@shared/types';
import { useProject } from '../../stores/project';
import { Button } from '../../ui/Button';
import { Chip } from '../../ui/Chip';
import { cn } from '../../ui/cn';
import { toast } from '../../ui/Toast';
import { A4Preview } from '../A4Preview';
import { downloadText } from '../download';
import { toCsv } from '../exportData';
import { saveNodeAsImage } from '../saveImage';
import {
  buildTable,
  COLUMNS,
  equipmentSummary,
  PRESETS,
  type ColumnId,
  type ExportTable,
} from './customExport';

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
  const audiences = audiencesOf(useProject((s) => s.settings));

  const [presetId, setPresetId] = useState(PRESETS[0].id);
  const [customCols, setCustomCols] = useState<ColumnId[]>(PRESETS.find((p) => p.id === 'custom')!.columns);
  const [scope, setScope] = useState(ALL_RANGE);
  const [audienceId, setAudienceId] = useState<string>('');
  const [saving, setSaving] = useState(false);
  const imageRef = useRef<HTMLDivElement>(null);

  const preset = PRESETS.find((p) => p.id === presetId) ?? PRESETS[0];
  const data: ProjectData = { venues, dates, events };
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

  const exportCsv = () => {
    downloadText(`${fileBase}.csv`, toCsv([table.header, ...table.rows]), 'text/csv;charset=utf-8');
    toast('已匯出 Excel（.csv）', 'success');
  };

  const saveImage = async () => {
    if (!imageRef.current || saving) return;
    setSaving(true);
    try {
      if ((await saveNodeAsImage(imageRef.current, `${fileBase}.png`)) === 'downloaded')
        toast('已存成圖片', 'success');
    } catch {
      toast('存成圖片失敗，請改用「列印／另存 PDF」', 'error');
    } finally {
      setSaving(false);
    }
  };

  const empty = table.rows.length === 0 || table.header.length === 0;
  const sheet = <ExportSheet title={title} subtitle={subtitle} table={table} />;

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

      <div className="flex flex-wrap items-center justify-between gap-2 border-t border-slate-100 pt-3">
        <p className="text-sm text-slate-500" data-testid="export-count">
          共 {table.rows.length} 筆{preset.onlyWith && '（只列有填資料的項目）'}
        </p>
        <div className="flex flex-wrap gap-2">
          <Button variant="success" icon={<Table className="size-4" />} onClick={exportCsv} disabled={empty}>
            匯出 Excel（.csv）
          </Button>
          <Button icon={<Printer className="size-4" />} onClick={() => window.print()} disabled={empty}>
            列印／PDF
          </Button>
          <Button
            variant="primary"
            icon={<ImageDown className="size-4" />}
            onClick={saveImage}
            disabled={empty || saving}
          >
            {saving ? '產生圖片中…' : '存成圖片'}
          </Button>
        </div>
      </div>

      {empty ? (
        <p className="rounded-2xl border border-dashed border-slate-300 p-6 text-center text-sm text-slate-500">
          {table.header.length === 0 ? '請至少勾選一個欄位' : '這個範圍沒有符合的項目'}
        </p>
      ) : (
        <A4Preview testId="export-preview">{sheet}</A4Preview>
      )}

      {!empty &&
        createPortal(
          <>
            <div id="print-root" className="hidden print:block">
              {sheet}
            </div>
            <div aria-hidden className="pointer-events-none fixed top-0 -left-[10000px] print:hidden">
              <div ref={imageRef} className="w-[210mm] bg-white p-[12mm]">
                {sheet}
              </div>
            </div>
          </>,
          document.body,
        )}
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
  return (
    <div className="text-slate-900">
      <header className="mb-4 border-b-4 border-slate-900 pb-2 text-center">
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
  用到幾項: '4.5em',
  日期: '9em',
};

function SheetTable({ table }: { table: ExportTable }) {
  return (
    <table className="w-full table-fixed border-collapse text-[12px] leading-snug">
      {/* 固定欄寬：每天的表格對齊；時間、檢錄等短欄位給固定寬度，其餘平分 */}
      <colgroup>
        {table.header.map((h) => (
          <col key={h} style={{ width: COL_WIDTH[h] }} />
        ))}
      </colgroup>
      <thead>
        <tr className="bg-slate-100">
          {table.header.map((h) => (
            <th key={h} className="border border-slate-300 px-1.5 py-1 text-left font-bold whitespace-nowrap">
              {h}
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
                  'border border-slate-300 px-1.5 py-1 break-words',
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
