// 模擬 A4 紙張的預覽框（簡易賽程表、自訂匯出共用）
import { useLayoutEffect, useRef, useState, type ReactNode } from 'react';

/** A4 寬度（210mm）換算成 CSS px */
const A4_PX = (210 / 25.4) * 96;

/** 模擬 A4 紙張；螢幕比紙窄時（手機）整張等比例縮小，不用左右捲動 */
export function A4Preview({ children, testId }: { children: ReactNode; testId?: string }) {
  const [scale, setScale] = useState(1);
  const ref = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    const update = () => setScale(Math.min(1, el.clientWidth / A4_PX));
    update();
    const ro = new ResizeObserver(update);
    ro.observe(el);
    return () => ro.disconnect();
  }, []);
  return (
    <div className="rounded-xl bg-slate-200 p-2 sm:p-6">
      <div ref={ref} className="w-full">
        <div
          className="mx-auto w-[210mm] max-w-none bg-white p-[12mm] shadow-lg"
          style={{ zoom: scale }}
          data-testid={testId}
        >
          {children}
        </div>
      </div>
    </div>
  );
}
