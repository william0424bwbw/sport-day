// 一張當天操作卡的紙本（A4 直式一頁）：頂端活動名稱、卡片標題、網址；下面照 md 排版。
// 所有大小用 em，整張卡的字級由 scale 決定（DutyCards 會量高度，放不下一頁時自動縮小）。
import type { ReactNode } from 'react';
import type { Block, Inline, ListItem } from './cardMarkdown';

/** 卡片內文的基本字級（pt），scale = 1 時 */
export const CARD_BASE_PT = 11;

function Inlines({ xs }: { xs: Inline[] }): ReactNode {
  return xs.map((x, i) => {
    switch (x.t) {
      case 'text':
        return <span key={i}>{x.v}</span>;
      case 'bold':
        return (
          <strong key={i} className="font-extrabold">
            <Inlines xs={x.v} />
          </strong>
        );
      case 'code':
        return (
          <code key={i} className="rounded bg-slate-100 px-[0.25em] font-mono text-[0.92em] break-all text-slate-900">
            {x.v}
          </code>
        );
      case 'blank':
        return (
          <span
            key={i}
            className="inline-block border-b border-slate-500 align-bottom"
            style={{ width: `${Math.max(3, x.n)}em` }}
            aria-label="空白"
          />
        );
    }
  });
}

/** 表格的格子只有一條空白線：整格留白給學校手寫 */
const onlyBlank = (xs: Inline[]) => xs.length === 1 && xs[0].t === 'blank';

function Items({ items, ordered, depth }: { items: ListItem[]; ordered: boolean; depth: number }) {
  return (
    <ul className={depth === 0 ? 'mt-[0.25em] space-y-[0.22em]' : 'mt-[0.12em] space-y-[0.08em]'}>
      {items.map((it, i) => (
        <li key={i} className="flex items-start gap-[0.45em]">
          {ordered && it.n !== null ? (
            <span
              className="mt-[0.05em] grid size-[1.45em] shrink-0 place-items-center rounded-full bg-slate-900 text-[0.95em] leading-none font-extrabold text-white"
              aria-hidden
            >
              {it.n}
            </span>
          ) : it.check ? (
            <span className="mt-[0.2em] size-[1em] shrink-0 rounded-[0.15em] border-[0.12em] border-slate-700" aria-hidden />
          ) : (
            <span className="mt-[0.6em] size-[0.35em] shrink-0 rounded-full bg-slate-600" aria-hidden />
          )}
          <div className="min-w-0 flex-1">
            {ordered && it.n !== null && <span className="sr-only">{it.n}. </span>}
            <Inlines xs={it.text} />
            {it.children.length > 0 && <Items items={it.children} ordered={false} depth={depth + 1} />}
          </div>
        </li>
      ))}
    </ul>
  );
}

function BlockView({ b }: { b: Block }) {
  switch (b.t) {
    case 'h1':
      return null; // 卡片標題在頂端另外畫
    case 'h2':
      return (
        <h2 className="mt-[0.75em] border-l-[0.3em] border-slate-900 bg-slate-100 py-[0.1em] pl-[0.45em] text-[1.22em] leading-snug font-extrabold">
          <Inlines xs={b.text} />
        </h2>
      );
    case 'sub':
      return (
        <h3 className="mt-[0.45em] text-[1.04em] font-extrabold text-slate-900">
          <Inlines xs={b.text} />
        </h3>
      );
    case 'p':
      return (
        <p className="mt-[0.35em]">
          <Inlines xs={b.text} />
        </p>
      );
    case 'list':
      return <Items items={b.items} ordered={b.ordered} depth={0} />;
    case 'table': {
      // 聯絡窗口（有空白線的表格）每一列留高一點，方便手寫
      const writable = b.rows.some((r) => r.some(onlyBlank));
      return (
        <table className="mt-[0.35em] w-full border-collapse text-[0.94em] leading-snug">
          <thead>
            <tr>
              {b.header.map((c, i) => (
                <th key={i} className="border border-slate-500 bg-slate-100 px-[0.4em] py-[0.2em] text-left font-extrabold">
                  <Inlines xs={c} />
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {b.rows.map((r, ri) => (
              <tr key={ri} className="break-inside-avoid">
                {r.map((c, ci) => (
                  <td
                    key={ci}
                    className={`border border-slate-500 px-[0.4em] py-[0.2em] align-top ${ci === 0 && !writable ? 'w-[32%] font-bold' : ''} ${writable ? 'h-[2.3em] align-middle' : ''} ${writable && ci > 0 ? 'w-[30%]' : ''}`}
                  >
                    {onlyBlank(c) ? null : <Inlines xs={c} />}
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      );
    }
  }
}

export function DutyCardSheet({
  id,
  blocks,
  meetName,
  url,
  scale,
}: {
  id: string;
  blocks: Block[];
  meetName: string;
  url: string;
  scale: number;
}) {
  const h1 = blocks.find((b) => b.t === 'h1');
  return (
    <article
      className="break-inside-avoid text-slate-900"
      style={{ fontSize: `${CARD_BASE_PT * scale}pt`, lineHeight: 1.4 }}
      data-testid="duty-card"
      data-card={id}
      data-scale={scale.toFixed(2)}
    >
      <header className="border-b-[0.2em] border-slate-900 pb-[0.35em]">
        {meetName && (
          <p className="text-[1.05em] font-bold text-slate-600" data-testid="duty-card-meet">
            {meetName}
          </p>
        )}
        <h1 className="text-[2em] leading-tight font-black tracking-wide">
          {h1 ? <Inlines xs={h1.text} /> : null}
        </h1>
        <p className="mt-[0.15em] text-[0.95em]">
          <span className="font-bold">網址：</span>
          <span className="font-mono break-all" data-testid="duty-card-url">
            {url}
          </span>
        </p>
      </header>
      {blocks.map((b, i) => (
        <BlockView key={i} b={b} />
      ))}
    </article>
  );
}
