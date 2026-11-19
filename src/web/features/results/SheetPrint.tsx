// 成績記錄表、頒獎名單的列印面板（紀錄組 /record、管理者「競賽資料 → 成績」）：選項 → A4 預覽 → 列印／另存 PDF。
// 列印時只印 #print-root（見 index.css 的 @media print）；成績記錄表一個項目一張（break-after-page）。
import { Printer, X } from 'lucide-react';
import { useState, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { awardBatches, recordSheet } from '@shared/sheets';
import type { UnitDef } from '@shared/results';
import { Segmented } from '../../components/settings/Segmented';
import { Button, IconButton } from '../../ui/Button';
import { A4Preview } from '../A4Preview';
import { useSheetInput } from './sheetData';
import { AwardSheets, RecordSheetPage } from './SheetViews';

/** 分頁的紙本（列印用）：每張之間換頁 */
export function PrintPages({ pages }: { pages: ReactNode[] }) {
  return (
    <>
      {pages.map((p, i) => (
        <div key={i} className={i < pages.length - 1 ? 'mb-10 break-after-page print:mb-0' : undefined}>
          {p}
        </div>
      ))}
    </>
  );
}

/** 共用外框：標題列（關閉）、選項、列印按鈕、預覽、#print-root */
function PrintPanel({
  title,
  hint,
  onClose,
  options,
  pages,
  flow,
  testId,
}: {
  title: string;
  hint: string;
  onClose: () => void;
  options?: ReactNode;
  pages?: ReactNode[];
  flow?: ReactNode;
  testId: string;
}) {
  return (
    <section className="space-y-3 rounded-xl border border-blue-200 bg-blue-50/40 p-3" data-testid={testId} aria-label={title}>
      <div className="flex items-center gap-2">
        <Printer className="size-4 text-blue-700" aria-hidden />
        <h3 className="flex-1 text-sm font-bold text-slate-800">{title}</h3>
        <IconButton label="關閉" onClick={onClose}>
          <X className="size-4" />
        </IconButton>
      </div>
      {options}
      <div className="flex flex-wrap items-center gap-2">
        <Button variant="primary" icon={<Printer className="size-4" />} onClick={() => window.print()}>
          列印／另存 PDF
        </Button>
        <span className="text-xs text-slate-500">{hint}</span>
      </div>
      {pages ? <A4Preview pages={pages} testId="sheet-preview" /> : <A4Preview testId="sheet-preview">{flow}</A4Preview>}
      {createPortal(
        <div id="print-root" className="hidden print:block">
          {pages ? <PrintPages pages={pages} /> : flow}
        </div>,
        document.body,
      )}
    </section>
  );
}

/** 成績記錄表：一個項目（紀錄組）或一個年級的全部項目（管理者） */
export function RecordSheetPrint({ defs, title, onClose }: { defs: UnitDef[]; title: string; onClose: () => void }) {
  const input = useSheetInput();
  const [filled, setFilled] = useState<'blank' | 'filled'>('blank');
  const sheets = defs.map((d) => recordSheet(d, input, filled === 'filled'));
  return (
    <PrintPanel
      title={title}
      hint={`一個項目一張 A4，共 ${sheets.length} 張。現場手寫成績、名次，紀錄員、裁判長簽名並蓋大會章。`}
      onClose={onClose}
      testId="record-sheet-print"
      options={
        <Segmented
          label="內容"
          value={filled}
          options={[
            { id: 'blank', label: '空白（現場手寫）' },
            { id: 'filled', label: '填入已登錄的成績' },
          ]}
          onChange={setFilled}
        />
      }
      pages={sheets.map((s) => <RecordSheetPage key={s.unitId} sheet={s} />)}
    />
  );
}

/** 頒獎名單（管理者）：依頒獎梯次列出已公布的決賽名次 */
export function AwardPrint({ grade, onClose }: { grade: number | null; onClose: () => void }) {
  const input = useSheetInput();
  const [scope, setScope] = useState<'grade' | 'all'>(grade === null ? 'all' : 'grade');
  const batches = awardBatches(input, { grade: scope === 'grade' ? grade : null });
  return (
    <PrintPanel
      title="頒獎名單"
      hint="只列已公布的決賽；還沒公布的項目會標「成績還沒公布」。要換頒獎梯次，在下面各決賽項目的「頒獎梯次」選。"
      onClose={onClose}
      testId="award-print"
      options={
        grade !== null && (
          <Segmented
            label="範圍"
            value={scope}
            options={[
              { id: 'grade', label: '這個年級' },
              { id: 'all', label: '全部年級' },
            ]}
            onChange={setScope}
          />
        )
      }
      flow={batches.length ? <AwardSheets batches={batches} /> : <p className="text-center text-sm text-slate-500">還沒有決賽項目。</p>}
    />
  );
}
