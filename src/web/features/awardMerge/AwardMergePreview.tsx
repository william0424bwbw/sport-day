// 獎狀套印 Excel 的畫面預覽（和下載的 .xlsx 同樣的內容、底色），以及下載按鈕。
import { FileSpreadsheet } from 'lucide-react';
import type { AwardMergeSheet } from '@shared/awardMerge';
import { Button } from '../../ui/Button';
import { toast } from '../../ui/Toast';
import { BAND_FILLS, buildAwardWorkbook, rangeNameOf } from './awardWorkbook';

const XLSX_MIME = 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';

function downloadAwardWorkbook(sheets: AwardMergeSheet[], fileBase: string) {
  const bytes = buildAwardWorkbook(sheets);
  const url = URL.createObjectURL(new Blob([bytes as BlobPart], { type: XLSX_MIME }));
  const a = document.createElement('a');
  a.href = url;
  a.download = `${fileBase}.xlsx`;
  a.rel = 'noopener';
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 10_000);
  toast('已下載獎狀套印 Excel', 'success');
}

export function AwardMergeDownload({ sheets, fileBase }: { sheets: AwardMergeSheet[]; fileBase: string }) {
  return (
    <Button variant="success" icon={<FileSpreadsheet className="size-4" />} onClick={() => downloadAwardWorkbook(sheets, fileBase)} data-testid="award-merge-download">
      下載 Excel（.xlsx）
    </Button>
  );
}

const cell = 'border border-slate-500 px-1.5 py-0.5 text-center whitespace-pre-line';

export function AwardMergePreview({ sheets }: { sheets: AwardMergeSheet[] }) {
  return (
    <div className="space-y-6" data-testid="award-merge-preview">
      {sheets.map((s) => (
        <section key={s.name} className="space-y-1">
          <h4 className="text-xs font-semibold text-slate-500">
            工作表「{s.name}」{(s.kind === 'list' || s.kind === 'records') && <span className="font-normal">（Word 合併列印可選範圍「{rangeNameOf(s.name)}」）</span>}
            {s.kind === 'plain' && <span className="font-normal">（一班一列；Word 合併列印直接選這個工作表）</span>}
          </h4>
          <table className="border-collapse text-sm">
            <thead>
              {s.title && (
                <tr>
                  <th colSpan={s.header.length} className={`${cell} text-base font-normal ${s.kind === 'podium' ? 'bg-white' : 'bg-[#FFF2CC]'}`}>
                    {s.title}
                  </th>
                </tr>
              )}
              <tr>
                {s.header.map((h) => (
                  <th key={h} className={`${cell} font-normal ${s.kind === 'podium' ? 'bg-[#DAEEF3]' : 'bg-[#DDD9C4]'}`}>
                    {h}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {s.rows.length === 0 && (
                <tr>
                  <td colSpan={s.header.length} className={`${cell} text-slate-400`}>
                    {s.kind === 'records' ? '目前沒有破大會紀錄' : '成績還沒公布'}
                  </td>
                </tr>
              )}
              {s.rows.map((r, i) => (
                <tr
                  key={i}
                  style={{
                    background: s.kind === 'list' || s.kind === 'plain' ? `#${BAND_FILLS[r.band % BAND_FILLS.length]}` : s.kind === 'podium' && r.band % 2 ? '#FFFF00' : undefined,
                  }}
                >
                  {r.cells.map((c, j) => (
                    <td key={j} className={`${cell} ${s.kind === 'list' && j === r.cells.length - 1 && r.record ? 'text-red-600' : ''} ${s.kind === 'records' && j === r.cells.length - 1 ? 'bg-[#D8E4BC] font-bold' : ''}`}>
                      {c}
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </section>
      ))}
    </div>
  );
}
