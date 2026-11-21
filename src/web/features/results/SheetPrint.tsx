// 成績記錄表、頒獎名單的列印面板（後台「成績登錄」「成績公布・頒獎」）：選項 → A4 預覽 → 列印／另存 PDF。
// 列印時只印 #print-root（見 index.css 的 @media print）；每張之間換頁（break-after-page）：成績記錄表徑賽兩個區塊一張橫式、田賽一個項目一張直式。
import { Printer, X } from 'lucide-react';
import { useState, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { awardBatches, blockedNotice, FINAL_NOT_READY, recordSheet } from '@shared/sheets';
import { staleFinalNotice, type UnitDef } from '@shared/results';
import { Segmented } from '../../components/settings/Segmented';
import { Button, IconButton } from '../../ui/Button';
import { A4Preview } from '../A4Preview';
import { useSheetInput } from './sheetData';
import { recordPageNodes } from './recordPageNodes';
import { AwardSheets } from './SheetViews';

/** 分頁的紙本（列印用）：每張之間換頁 */
export function PrintPages({ pages }: { pages: ReactNode[] }) {
  return (
    <>
      {pages.map((p, i) => (
        <div key={i} data-image-page className={i < pages.length - 1 ? 'mb-10 break-after-page print:mb-0' : undefined}>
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
  landscape,
  flow,
  notice,
  alert,
  testId,
}: {
  title: string;
  hint: string;
  onClose: () => void;
  options?: ReactNode;
  pages?: ReactNode[];
  /** 每一頁是不是橫式（同 A4Preview） */
  landscape?: boolean[];
  flow?: ReactNode;
  /** 預覽上面的提醒（例：還不能印的決賽） */
  notice?: string | null;
  /** 紅色提醒（例：預賽更正後決賽名單還沒更新） */
  alert?: string | null;
  testId: string;
}) {
  // 一張都不能印（例：只選了一個還不能印的決賽）：只顯示提醒
  const nothing = pages !== undefined && pages.length === 0;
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
        <Button
          variant="primary"
          icon={<Printer className="size-4" />}
          onClick={() => window.print()}
          disabled={nothing}
        >
          列印／另存 PDF
        </Button>
        <span className="text-xs text-slate-500">{hint}</span>
      </div>
      {alert && (
        <p className="rounded-lg border-2 border-red-300 bg-red-50 px-3 py-2 text-sm font-bold text-red-800" role="alert" data-testid="sheet-alert">
          {alert}
        </p>
      )}
      {notice && (
        <p
          className="rounded-lg border border-amber-300 bg-amber-50 px-3 py-2 text-sm font-semibold text-amber-900"
          data-testid="sheet-notice"
        >
          {notice}
        </p>
      )}
      {nothing ? null : pages ? (
        <A4Preview pages={pages} landscape={landscape} testId="sheet-preview" />
      ) : (
        <A4Preview testId="sheet-preview">{flow}</A4Preview>
      )}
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
  const { pages, landscape } = recordPageNodes(sheets);
  const wide = landscape.filter(Boolean).length;
  // 只印一個項目而且還不能印：「決賽名單要等…」；多個項目：列出跳過的決賽
  const notice =
    defs.length === 1 && sheets[0]?.blocked
      ? `${FINAL_NOT_READY}（${sheets[0].blocked.reason}）`
      : blockedNotice(sheets);
  return (
    <PrintPanel
      title={title}
      hint={`共 ${pages.length} 張 A4（徑賽橫式 ${wide} 張，一張兩組；田賽直式 ${pages.length - wide} 張，一個項目一張）。現場手寫成績、名次，簽名並蓋大會章。`}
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
      pages={pages}
      landscape={landscape}
      notice={notice}
      alert={staleFinalNotice(input.defs, input.units, defs.map((d) => d.id))}
    />
  );
}

/** 頒獎名單（管理者）：依頒獎梯次列出已公布的決賽名次 */
export function AwardPrint({ grade, onClose }: { grade: number | null; onClose: () => void }) {
  const input = useSheetInput();
  const [scope, setScope] = useState<'grade' | 'all'>(grade === null ? 'all' : 'grade');
  const [style, setStyle] = useState<'plain' | 'check'>('plain');
  const batches = awardBatches(input, { grade: scope === 'grade' ? grade : null });
  return (
    <PrintPanel
      title="頒獎名單"
      hint="只列已公布的決賽；還沒公布的項目會標「成績還沒公布」。要換頒獎梯次，在下面各決賽項目的「頒獎梯次」選。"
      onClose={onClose}
      testId="award-print"
      options={
        <div className="flex flex-wrap gap-3">
          {grade !== null && (
            <Segmented
              label="範圍"
              value={scope}
              options={[
                { id: 'grade', label: '這個年級' },
                { id: 'all', label: '全部年級' },
              ]}
              onChange={setScope}
            />
          )}
          <div data-testid="award-style">
            <Segmented
              label="版本"
              value={style}
              options={[
                { id: 'plain', label: '一般（頒獎用）' },
                { id: 'check', label: '獎狀核對（每列可打勾）' },
              ]}
              onChange={setStyle}
            />
          </div>
        </div>
      }
      flow={
        batches.length ? (
          <AwardSheets batches={batches} checkColumns={style === 'check'} />
        ) : (
          <p className="text-center text-sm text-slate-500">還沒有決賽項目。</p>
        )
      }
    />
  );
}
