// 模擬 A4 紙張的預覽框（簡易賽程表、自訂匯出、成績記錄表共用）
import { useLayoutEffect, useRef, useState, type ReactNode } from 'react';

/** 1mm 換算成 CSS px */
const MM_PX = 96 / 25.4;

/**
 * 模擬 A4 紙張；螢幕比紙窄時（手機）整張等比例縮小，不用左右捲動。
 * pages：一張一頁（每頁至少 A4 高度；內容太多時會變長，一眼看得出來，例如成績記錄表一個項目一張）；沒給時 children 是一張連續的紙。
 * landscape：橫式（297×210mm、邊界 10mm，同列印的 @page checkin；檢錄名單、徑賽成績記錄表用），預設直式（210×297mm、邊界 12mm）。
 *   給陣列時一頁一個（成績記錄表：徑賽橫式、田賽直式混在一起）。
 */
export function A4Preview({
  children,
  pages,
  testId,
  landscape = false,
}: {
  children?: ReactNode;
  pages?: ReactNode[];
  testId?: string;
  landscape?: boolean | boolean[];
}) {
  const [scale, setScale] = useState(1);
  const ref = useRef<HTMLDivElement>(null);
  const wideAt = (i: number) => (Array.isArray(landscape) ? Boolean(landscape[i]) : landscape);
  const anyWide = Array.isArray(landscape) ? landscape.some(Boolean) : landscape;
  const widthMm = anyWide ? 297 : 210;
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    const update = () => setScale(Math.min(1, el.clientWidth / (widthMm * MM_PX)));
    update();
    const ro = new ResizeObserver(update);
    ro.observe(el);
    return () => ro.disconnect();
  }, [widthMm]);
  const paper = (wide: boolean) => (wide ? 'w-[297mm] p-[10mm]' : 'w-[210mm] p-[12mm]');
  if (pages) {
    return (
      <div className="rounded-xl bg-slate-200 p-2 sm:p-6">
        <div ref={ref} className="w-full space-y-3 sm:space-y-6" data-testid={testId}>
          {pages.map((p, i) => (
            <div
              key={i}
              className={`mx-auto max-w-none bg-white shadow-lg ${paper(wideAt(i))} ${wideAt(i) ? 'min-h-[210mm]' : 'min-h-[297mm]'}`}
              style={{ zoom: scale }}
              data-testid="a4-page"
              data-orientation={wideAt(i) ? 'landscape' : 'portrait'}
            >
              {p}
            </div>
          ))}
        </div>
      </div>
    );
  }
  return (
    <div className="rounded-xl bg-slate-200 p-2 sm:p-6">
      <div ref={ref} className="w-full">
        <div
          className={`mx-auto max-w-none bg-white shadow-lg ${paper(anyWide)}`}
          style={{ zoom: scale }}
          data-testid={testId}
        >
          {children}
        </div>
      </div>
    </div>
  );
}
