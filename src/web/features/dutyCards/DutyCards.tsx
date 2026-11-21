// 後台「表格列印・匯出」→「當天操作卡」：選一張（或全部三張）→ A4 預覽 → 列印／PDF、存成圖片。
// 內容讀 docs/guide/card-*.md（cards.ts）；網址換成目前網站，後台網址帶 ?project=；不印任何密碼。
// 每張剛好一頁 A4 直式：先在畫面外用紙張實際寬度量高度，放不下時整張字級等比例縮小（最小 MIN_SCALE）。
import { useLayoutEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { useSearchParams } from 'react-router';
import { Segmented } from '../../components/settings/Segmented';
import { useMeetName } from '../../hooks/useMeetName';
import { useSession } from '../../stores/session';
import { A4Preview } from '../A4Preview';
import { ExportOutput } from '../customExport/ExportOutput';
import { PrintPages } from '../results/SheetPrint';
import { fitScales, localizeBlocks } from './cardMarkdown';
import { cardBlocks, cardUrl, DUTY_CARDS, isDutyCardChoice, type DutyCardChoice, type DutyCardId } from './cards';
import { DutyCardSheet } from './DutyCardSheet';

/** 1mm 換算成 CSS px（同 A4Preview） */
const MM_PX = 96 / 25.4;
/** A4 直式扣掉上下邊界 12mm（index.css 的 @page），再留 5mm 給瀏覽器列印的誤差 */
const PAGE_H_PX = (297 - 24 - 5) * MM_PX;
/** 內容寬度：210mm 扣掉左右邊界 12mm */
const PAGE_W_MM = 210 - 24;

const OPTIONS: { id: DutyCardChoice; label: string }[] = [
  ...DUTY_CARDS.map((c) => ({ id: c.id, label: c.label })),
  { id: 'all', label: '全部三張' },
];

export function DutyCards() {
  const meetName = useMeetName();
  const projectId = useSession((s) => s.projectId);
  const [params, setParams] = useSearchParams();
  const param = params.get('card') ?? '';
  const choice: DutyCardChoice = isDutyCardChoice(param) ? param : DUTY_CARDS[0].id;
  const setChoice = (v: DutyCardChoice) => {
    const next = new URLSearchParams(params);
    next.set('card', v);
    setParams(next, { replace: true });
  };

  const origin = location.origin;
  const ids: DutyCardId[] = choice === 'all' ? DUTY_CARDS.map((c) => c.id) : [choice];
  const cards = useMemo(
    () =>
      DUTY_CARDS.map((c) => ({
        id: c.id,
        label: c.label,
        url: cardUrl(c.id, origin, projectId),
        blocks: localizeBlocks(cardBlocks(c.id), origin, projectId),
      })),
    [origin, projectId],
  );

  // 每張卡的字級比例（量過才知道）；活動名稱、網址、字型載入後要重新量（measureKey 不同 = 從 1 重新開始）
  const [fontsReady, setFontsReady] = useState(0);
  const measureKey = `${meetName}|${origin}|${projectId}|${fontsReady}`;
  const [fit, setFit] = useState<{ key: string; scales: Record<string, number> }>({ key: '', scales: {} });
  const scales = useMemo(() => (fit.key === measureKey ? fit.scales : {}), [fit, measureKey]);
  const measureRefs = useRef<Record<string, HTMLDivElement | null>>({});
  useLayoutEffect(() => {
    let alive = true;
    document.fonts?.ready.then(() => alive && setFontsReady((n) => n + 1));
    return () => {
      alive = false;
    };
  }, []);
  // 量畫面外那份的高度（DOM），放不下就縮小再量一次，直到放得下或到最小字級
  useLayoutEffect(() => {
    const measure = () => {
      const heights: Record<string, number> = {};
      for (const c of cards) {
        const el = measureRefs.current[c.id];
        if (el) heights[c.id] = el.scrollHeight;
      }
      const next = fitScales(heights, scales, PAGE_H_PX);
      if (next) setFit({ key: measureKey, scales: next });
    };
    measure();
  }, [cards, scales, measureKey]);

  const sheetOf = (id: DutyCardId) => {
    const c = cards.find((x) => x.id === id)!;
    return (
      <DutyCardSheet id={c.id} blocks={c.blocks} meetName={meetName} url={c.url} scale={scales[c.id] ?? 1} />
    );
  };
  const pages = ids.map((id) => <div key={id}>{sheetOf(id)}</div>);
  const label = choice === 'all' ? '全部三張' : DUTY_CARDS.find((c) => c.id === choice)!.label;

  return (
    <div className="space-y-4" data-testid="duty-cards">
      <div className="max-w-xl" data-testid="duty-card-choice">
        <h3 className="mb-1.5 text-sm font-semibold text-slate-700">要印哪一張</h3>
        <Segmented label="要印哪一張" value={choice} options={OPTIONS} onChange={setChoice} />
      </div>
      <p className="text-xs text-slate-500">
        每張一頁 A4 直式，放不下時會自動縮小字。卡片不印任何密碼；「聯絡窗口」留空白，印出來再手寫。內容來自說明文件，文件更新後這裡會跟著更新。
      </p>
      <ExportOutput
        countText={`${ids.length} 張 A4 直式（${label}）`}
        table={null}
        fileBase={`當天操作卡_${label}`}
        emptyText={null}
        preview={<A4Preview pages={pages} testId="duty-card-preview" />}
        sheet={<PrintPages pages={pages} />}
      />
      {/* 量高度用：畫面外、紙張實際寬度、不縮放（A4Preview 會 zoom，量不準） */}
      {createPortal(
        <div aria-hidden className="pointer-events-none invisible fixed top-0 -left-[10000px] print:hidden">
          {cards.map((c) => (
            <div
              key={c.id}
              ref={(el) => {
                measureRefs.current[c.id] = el;
              }}
              style={{ width: `${PAGE_W_MM}mm` }}
            >
              {sheetOf(c.id)}
            </div>
          ))}
        </div>,
        document.body,
      )}
    </div>
  );
}
