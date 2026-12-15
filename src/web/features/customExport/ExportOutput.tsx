// 自訂匯出的輸出區（賽程表格、競賽表格共用）：筆數、匯出 Excel（.csv）、列印／PDF、存成圖片、A4 預覽。
import { ImageDown, Printer, Table } from 'lucide-react';
import { useRef, useState, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { Button } from '../../ui/Button';
import { toast } from '../../ui/Toast';
import { downloadText } from '../download';
import { toCsv } from '../exportData';
import { saveNodeAsImage } from '../saveImage';

export interface ExportOutputProps {
  /** 例：共 12 筆 */
  countText: ReactNode;
  /** Excel 的內容（null = 不提供 Excel） */
  table: { header: string[]; rows: string[][] } | null;
  fileBase: string;
  /** 沒有內容時的提示（null = 有內容） */
  emptyText: string | null;
  /** 畫面上的預覽（通常是 A4Preview） */
  preview: ReactNode;
  /** 列印與存成圖片的紙本內容 */
  sheet: ReactNode;
  /** 存成圖片時用 A4 橫式寬度（檢錄名單） */
  landscape?: boolean;
  /** 放在最前面的其他按鈕（例：下載獎狀套印 .xlsx） */
  extra?: ReactNode;
}

export function ExportOutput({ countText, table, fileBase, emptyText, preview, sheet, landscape = false, extra }: ExportOutputProps) {
  const [saving, setSaving] = useState(false);
  const imageRef = useRef<HTMLDivElement>(null);
  const empty = emptyText !== null;

  const exportCsv = () => {
    if (!table) return;
    downloadText(`${fileBase}.csv`, toCsv([table.header, ...table.rows]), 'text/csv;charset=utf-8');
    toast('已匯出 Excel（.csv）', 'success');
  };

  const saveImage = async () => {
    if (!imageRef.current || saving) return;
    setSaving(true);
    try {
      if ((await saveNodeAsImage(imageRef.current, `${fileBase}.png`, { landscape })) === 'downloaded') toast('已存成圖片（多頁時一頁一張）', 'success');
    } catch {
      toast('存成圖片失敗，請改用「列印／另存 PDF」', 'error');
    } finally {
      setSaving(false);
    }
  };

  return (
    <>
      <div className="flex flex-wrap items-center justify-between gap-2 border-t border-slate-100 pt-3">
        <p className="text-sm text-slate-500" data-testid="export-count">
          {countText}
        </p>
        <div className="flex flex-wrap gap-2">
          {!empty && extra}
          {table && (
            <Button variant="success" icon={<Table className="size-4" />} onClick={exportCsv} disabled={empty}>
              匯出 Excel（.csv）
            </Button>
          )}
          <Button icon={<Printer className="size-4" />} onClick={() => window.print()} disabled={empty}>
            列印／PDF
          </Button>
          <Button variant="primary" icon={<ImageDown className="size-4" />} onClick={saveImage} disabled={empty || saving}>
            {saving ? '產生圖片中…' : '存成圖片'}
          </Button>
        </div>
      </div>

      {empty ? (
        <p className="rounded-2xl border border-dashed border-slate-300 p-6 text-center text-sm text-slate-500">{emptyText}</p>
      ) : (
        preview
      )}

      {!empty &&
        createPortal(
          <>
            <div id="print-root" className="hidden print:block">
              {sheet}
            </div>
            <div aria-hidden className="pointer-events-none fixed top-0 -left-[10000px] print:hidden">
              <div ref={imageRef} className={landscape ? 'w-[297mm] bg-white p-[10mm]' : 'w-[210mm] bg-white p-[12mm]'}>
                {sheet}
              </div>
            </div>
          </>,
          document.body,
        )}
    </>
  );
}
