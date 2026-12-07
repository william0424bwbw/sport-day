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
            <PreviewPage key={i} wide={wideAt(i)} scale={scale} paper={paper(wideAt(i))}>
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
 * 預覽的一張紙。內容超過一頁時（列印會跳到第 2 頁，例如簽名欄被擠下去）紙張加紅框並寫出來。
 * 用「內容高 ÷ 內容寬」比對紙張比例，和預覽縮放多少無關。
 */
function PreviewPage({ wide, scale, paper, children }: { wide: boolean; scale: number; paper: string; children: ReactNode }) {
  const inner = useRef<HTMLDivElement>(null);
  const [over, setOver] = useState(false);
  useLayoutEffect(() => {
    const el = inner.current;
    if (!el) return;
    const box = CONTENT_MM[wide ? 'landscape' : 'portrait'];
    const check = () => {
      const w = el.offsetWidth;
      // 1mm 容許誤差
      setOver(w > 0 && el.offsetHeight / w > (box.h + 1) / box.w);
    };
    check();
    const ro = new ResizeObserver(check);
    ro.observe(el);
    return () => ro.disconnect();
  }, [wide]);
  return (
    <div
      className={`relative mx-auto max-w-none bg-white shadow-lg ${paper} ${wide ? 'min-h-[210mm]' : 'min-h-[297mm]'} ${over ? 'ring-4 ring-red-500' : ''}`}
      style={{ zoom: scale }}
      data-testid="a4-page"
      data-orientation={wide ? 'landscape' : 'portrait'}
      data-overflow={over ? 'true' : undefined}
    >
      {over && (
        <p
          className="absolute top-1 left-1/2 -translate-x-1/2 rounded bg-red-600 px-3 py-1 text-[14px] font-bold whitespace-nowrap text-white print:hidden"
          role="alert"
          data-testid="a4-page-overflow"
        >
          這張超過一頁，列印時後面會跳到下一張紙
        </p>
      )}
      <div ref={inner}>{children}</div>
    </div>
  );
}
