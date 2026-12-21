// 頒獎點名卡（12/21 使用者）：一張 A4 直式切成 4 張小卡（2×2，中間虛線是裁切線），一個已公布的決賽項目一張。
// 卡片：大字「○年級」＋項目（底線），下面 ①～⑥ 名次圈圈＋班級、姓名（接力只寫班級）；最下面小字寫頒獎梯次、時間。
// 老師點完名把卡交給第 1 名，帶到司令台後台；後台照卡再點一次，人到齊再放進「待頒」。資料見 shared/sheets.ts 的 awardCards。
import { AWARD_CARDS_PER_PAGE, type AwardCard } from '@shared/sheets';
import { cn } from '../../ui/cn';

/** 一頁 A4（內容 186×272mm）：2×2 張卡，卡片之間是虛線（裁切線） */
export function AwardCardPage({ cards }: { cards: AwardCard[] }) {
  return (
    <div className="grid h-[272mm] grid-cols-2 grid-rows-2 text-black" data-testid="award-card-page">
      {Array.from({ length: AWARD_CARDS_PER_PAGE }, (_, i) => (
        <div
          key={i}
          className={cn('min-h-0 min-w-0 border-dashed border-slate-500', i % 2 === 0 && 'border-r-2', i < 2 && 'border-b-2')}
        >
          {cards[i] && <Card card={cards[i]} />}
        </div>
      ))}
    </div>
  );
}

function Card({ card: c }: { card: AwardCard }) {
  // 名次多（同名次）時字縮小，才放得下
  const many = c.rows.length > 6;
  return (
    <section className="flex h-full flex-col px-[6mm] pt-[6mm] pb-[3mm]" data-testid="award-card" data-unit-id={c.unitId}>
      <header className="mb-[3mm] flex flex-wrap items-end gap-x-3 gap-y-1">
        <h3 className="text-[34px] leading-none font-black tracking-wide" data-testid="award-card-grade">
          {c.gradeLabel}
        </h3>
        {/* 項目名稱不從中間斷開：放不下就整個換到下一行 */}
        <p className="flex-1 border-b-2 border-black pb-0.5 text-[23px] leading-tight font-black whitespace-nowrap" data-testid="award-card-item">
          {c.itemLabel}
        </p>
      </header>
      <ol className="flex flex-1 flex-col justify-around">
        {c.rows.map((r, i) => (
          <li key={i} className="flex items-end gap-[3mm]" data-testid="award-card-row">
            <span
              className={cn(
                'flex shrink-0 items-center justify-center rounded-full border-[2.5px] border-black font-black tabular-nums',
                many ? 'size-[9mm] text-[18px]' : 'size-[11mm] text-[22px]',
              )}
            >
              {r.place}
            </span>
            <span className="flex min-w-0 flex-1 items-baseline gap-[3mm] border-b-[1.5px] border-black pb-0.5">
              <span className={cn('shrink-0 font-mono font-black tabular-nums', r.name ? 'text-[20px]' : many ? 'text-[24px]' : 'text-[28px]')}>
                {r.classCode}
              </span>
              {r.name && (
                <span
                  className={cn(
                    'font-bold whitespace-nowrap',
                    many ? 'text-[21px]' : 'text-[26px]',
                    [...r.name].length >= 4 && 'text-[20px] tracking-tight',
                  )}
                  data-testid="award-card-name"
                >
                  {r.name}
                </span>
              )}
            </span>
          </li>
        ))}
      </ol>
      <p className="mt-[2mm] truncate text-right text-[11px] text-slate-600" data-testid="award-card-batch">
        {[c.batch, c.when].filter(Boolean).join('・')}
      </p>
    </section>
  );
}
