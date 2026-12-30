// 模擬 A4 紙張的預覽框（簡易賽程表、自訂匯出、成績記錄表共用）
import { useCallback, useLayoutEffect, useRef, useState, type ReactNode } from 'react';
import { countSheets } from './a4Sheets';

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
  multiPage = false,
  onSheets,
}: {
  children?: ReactNode;
  pages?: ReactNode[];
  testId?: string;
  landscape?: boolean | boolean[];
  /** 一項可以印好幾張（檢錄名單：每張重複抬頭）：超過一頁時只提示「約印成幾張」，不標紅框 */
  multiPage?: boolean;
  /** 全部實際印成幾張（一份印好幾張的也算進去） */
  onSheets?: (total: number) => void;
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
  const counts = useRef<number[]>([]);
  const pageCount = pages?.length ?? 0;
  const report = useCallback(
    (i: number, n: number) => {
      counts.current[i] = n;
      let total = 0;
      for (let k = 0; k < pageCount; k++) total += counts.current[k] ?? 1;
      onSheets?.(total);
    },
    [pageCount, onSheets],
  );
  const paper = (wide: boolean) => (wide ? 'w-[297mm] p-[10mm]' : 'w-[210mm] p-[12mm]');
  if (pages) {
    return (
      <div className="rounded-xl bg-slate-200 p-2 sm:p-6">
        <div ref={ref} className="w-full space-y-3 sm:space-y-6" data-testid={testId}>
          {pages.map((p, i) => (
            <PreviewPage key={i} index={i} onCount={report} wide={wideAt(i)} scale={scale} paper={paper(wideAt(i))} multiPage={multiPage}>
              {p}
            </PreviewPage>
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

/** 紙張內容區（扣掉邊界，mm）：直式 186×273、橫式 277×190（同列印的 @page） */
const CONTENT_MM = { portrait: { w: 186, h: 273 }, landscape: { w: 277, h: 190 } };

/**
 * 預覽的一張紙。內容超過一頁時（列印會跳到第 2 頁，例如簽名欄被擠下去）紙張加紅框並寫出來；
 * multiPage（檢錄名單，本來就可以印好幾張、每張重複抬頭）只寫「約印成 N 張」。
 * 用「內容高 ÷ 內容寬」比對紙張比例，和預覽縮放多少無關。
 */
function PreviewPage({
  index,
  onCount,
  wide,
  scale,
  paper,
  multiPage,
  children,
}: {
  index: number;
  onCount: (index: number, sheets: number) => void;
  wide: boolean;
  scale: number;
  paper: string;
  multiPage: boolean;
  children: ReactNode;
}) {
  const inner = useRef<HTMLDivElement>(null);
  // 內容約是幾頁高（1 = 一頁內）
  const [sheets, setSheets] = useState(1);
  useLayoutEffect(() => {
    const el = inner.current;
    if (!el) return;
    const box = CONTENT_MM[wide ? 'landscape' : 'portrait'];
    const check = () => {
      const w = el.offsetWidth;
      if (w <= 0) return;
      const mm = box.w / w;
      const hMm = el.offsetHeight * mm;
      // 1mm 容許誤差
      let n = hMm > box.h + 1 ? Math.ceil(hMm / box.h) : 1;
      // 檢錄名單：抬頭（thead）每張重複、一塊（tr）不拆開，照這樣一塊一塊放才數得準
      const table = multiPage && n > 1 ? el.querySelector<HTMLTableElement>('.print-checkin > table') : null;
      if (table?.tHead) {
        const blocks = [...table.tBodies].flatMap((b) => [...b.rows].map((r) => r.offsetHeight * mm));
        n = countSheets(table.tHead.offsetHeight * mm, blocks, box.h);
      }
      setSheets(n);
      onCount(index, n);
    };
    check();
    const ro = new ResizeObserver(check);
    ro.observe(el);
    return () => ro.disconnect();
  }, [wide, multiPage, index, onCount]);
  const over = sheets > 1;
  return (
    <div
      className={`relative mx-auto max-w-none bg-white shadow-lg ${paper} ${wide ? 'min-h-[210mm]' : 'min-h-[297mm]'} ${over && !multiPage ? 'ring-4 ring-red-500' : ''}`}
      style={{ zoom: scale }}
      data-testid="a4-page"
      data-orientation={wide ? 'landscape' : 'portrait'}
      data-overflow={over && !multiPage ? 'true' : undefined}
    >
      {over &&
        (multiPage ? (
          <p
            className="absolute top-1 left-1/2 -translate-x-1/2 rounded bg-slate-700 px-3 py-1 text-[14px] font-bold whitespace-nowrap text-white print:hidden"
            data-testid="a4-page-sheets"
          >
            約印成 {sheets} 張（每張都有抬頭）
          </p>
        ) : (
          <p
            className="absolute top-1 left-1/2 -translate-x-1/2 rounded bg-red-600 px-3 py-1 text-[14px] font-bold whitespace-nowrap text-white print:hidden"
            role="alert"
            data-testid="a4-page-overflow"
          >
            這張超過一頁，列印時後面會跳到下一張紙
          </p>
        ))}
      <div ref={inner}>{children}</div>
    </div>
  );
}
