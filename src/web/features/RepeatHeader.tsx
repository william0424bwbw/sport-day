// 列印時每一頁都重複印抬頭：抬頭放在 table 的 thead（瀏覽器列印換頁時會重複），
// 內容一列一個區塊（break-inside-avoid，不會被切在兩頁中間）。
// 12/7 使用者：印成好幾張時，每一張都要有標題，少一張才知道是哪一份。檢錄名單的寫法相同（SheetViews CheckInSheetPage）。
import type { ReactNode } from 'react';
import { cn } from '../ui/cn';

export function RepeatHeader({
  header,
  rows,
  className,
  rowGap = 'pt-3',
}: {
  header: ReactNode;
  rows: ReactNode[];
  className?: string;
  rowGap?: string;
}) {
  return (
    <table className={cn('w-full border-collapse', className)}>
      <thead>
        <tr>
          <td className="p-0 pb-2">{header}</td>
        </tr>
      </thead>
      <tbody>
        {rows.map((r, i) => (
          <tr key={i} className="break-inside-avoid">
            <td className={cn('p-0 align-top', i > 0 && rowGap)}>{r}</td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}
