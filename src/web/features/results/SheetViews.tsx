// 競賽表格的紙本樣式（預覽、列印、存成圖片共用）：成績記錄表、檢錄名單、頒獎名單、各班參賽名單。
// 資料由 shared/sheets.ts 產生；這裡只負責排版。紙張內容寬 186mm、高 273mm（A4 直式扣掉 12mm 邊界）；檢錄名單是橫式（見下面）。
import type { ReactNode } from 'react';
import {
  checkInGridColumns,
  recordColumns,
  type AwardBatch,
  type CheckInBlock,
  type CheckInClassCell,
  type CheckInSheet,
  type ClassRoster,
  type RecordSheet,
  type RecordSheetRow,
} from '@shared/sheets';
import { cn } from '../../ui/cn';

const cell = 'border border-black px-1.5';
const head = 'border border-black bg-slate-100 px-1 py-1 text-center font-bold whitespace-nowrap';

// ---- 成績記錄表 ----

/** 每頁可用高度（mm）：273 − 標題 − 簽名欄 */
const RECORD_BODY_MM = 273 - 24 - 34;
/** 每組的組名與表頭（mm） */
const GROUP_HEAD_MM = 15;

/** 列高：盡量讓一個項目印在同一張（最高 10mm 好手寫，最低 6.5mm） */
function rowHeightMm(sheet: RecordSheet): number {
  const rows = sheet.groups.reduce((n, g) => n + g.rows.length, 0) || 1;
  const space = RECORD_BODY_MM - sheet.groups.length * GROUP_HEAD_MM - (sheet.note ? 8 : 0);
  return Math.max(6.5, Math.min(10, Math.floor((space / rows) * 10) / 10));
}

/** 欄寬（依欄名） */
const RECORD_WIDTH: Record<string, string> = {
  道次: '11mm',
  編號: '11mm',
  班級: '15mm',
  姓名: '28mm',
  成績: '32mm',
  名次: '16mm',
  第1次: '22mm',
  第2次: '22mm',
  第3次: '22mm',
  最佳成績: '24mm',
  '成績（最高高度）': '40mm',
};

/** 一張成績記錄表（一個比賽項目） */
export function RecordSheetPage({ sheet }: { sheet: RecordSheet }) {
  const cols = recordColumns(sheet);
  const h = rowHeightMm(sheet);
  const ev = sheet.event;
  return (
    <div className="flex flex-col text-black" data-testid="record-sheet" data-unit-id={sheet.unitId}>
      <header className="mb-2 border-b-2 border-black pb-1.5 text-center">
        <h2 className="text-[20px] leading-tight font-black tracking-wide">{sheet.title}</h2>
        <p className="mt-1 flex flex-wrap justify-center gap-x-4 text-[12.5px] font-semibold" data-testid="record-sheet-meta">
          {ev ? (
            <>
              <span>{ev.day}</span>
              <span>{ev.time}</span>
            </>
          ) : (
            <>
              <span>日期：＿＿＿＿＿＿</span>
              <span>時間：＿＿＿＿＿</span>
            </>
          )}
          <span>場地：{ev?.venue || '＿＿＿＿＿＿'}</span>
          <span>共 {sheet.count || '＿＿'} {sheet.team ? '隊' : '人'}</span>
        </p>
      </header>
      {sheet.note && <p className="mb-2 border border-dashed border-black px-2 py-1 text-[12px]">※ {sheet.note}</p>}
      <div className="space-y-2">
        {sheet.groups.map((g, i) => (
          <section key={i} className="break-inside-avoid">
            {g.heat !== null && <h3 className="mb-0.5 text-[14px] font-black">第 {g.heat} 組</h3>}
            <table className="w-full table-fixed border-collapse text-[13px]">
              <colgroup>
                {cols.map((c) => (
                  <col key={c} style={{ width: RECORD_WIDTH[c] }} />
                ))}
              </colgroup>
              <thead>
                <tr>
                  {cols.map((c) => (
                    <th key={c} className={head}>
                      {c}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {g.rows.map((r) => (
                  <tr key={r.key} style={{ height: `${h}mm` }} data-testid="record-sheet-row">
                    {cols.map((c) => (
                      <td key={c} className={cn(cell, recordCellClass(c))}>
                        {recordCell(c, r)}
                      </td>
                    ))}
                  </tr>
                ))}
              </tbody>
            </table>
          </section>
        ))}
      </div>
      <SignFooter />
    </div>
  );
}

function recordCellClass(col: string) {
  if (col === '道次' || col === '編號' || col === '名次') return 'text-center font-mono text-[15px] font-bold tabular-nums';
  if (col === '班級') return 'text-center font-mono tabular-nums';
  if (col === '成績' || col === '最佳成績' || col === '成績（最高高度）') return 'text-center font-mono font-bold tabular-nums';
  return '';
}

function recordCell(col: string, r: RecordSheetRow): ReactNode {
  switch (col) {
    case '道次':
    case '編號':
      return r.no;
    case '班級':
      return r.classCode;
    case '姓名':
      return <span className="font-semibold">{r.name ?? ''}</span>;
    case '隊員':
      return <span className="text-[11px] leading-tight">{r.members.join('、')}</span>;
    case '成績':
    case '最佳成績':
    case '成績（最高高度）':
      return r.mark;
    case '名次':
      return r.place;
    case '備註':
      return <span className="text-[12px]">{r.note}</span>;
    default:
      return '';
  }
}

/** 簽名欄＋大會章 */
function SignFooter() {
  return (
    <footer className="mt-4 flex items-end justify-between gap-4 break-inside-avoid text-[14px] font-semibold" data-testid="sign-footer">
      <div className="space-y-4 pb-1">
        <p>紀錄員簽名：＿＿＿＿＿＿＿＿</p>
        <p>裁判長簽名：＿＿＿＿＿＿＿＿</p>
      </div>
      <div className="flex size-[28mm] shrink-0 items-center justify-center border-2 border-dashed border-slate-500 text-[13px] text-slate-500">大會章</div>
    </footer>
  );
}

// ---- 檢錄名單 ----
// 一筆賽程一張 A4 橫式（列印時用 @page checkin，見 index.css）；紙張內容寬 277mm、高 190mm（扣掉 10mm 邊界）。
// 一個年級＋性別一個區塊，一班一格（上排 601～605、下排 606～610），每班表頭一個「全班到齊 ☐」，每位選手（大隊接力每班一行）後面也有 ☐。

/** 一筆賽程的檢錄名單（一張橫式 A4） */
export function CheckInSheetPage({ sheet: s }: { sheet: CheckInSheet }) {
  const teams = s.blocks.length > 0 && s.blocks.every((b) => b.relay || b.bigRelay);
  return (
    <div className="print-checkin flex flex-col text-black" data-testid="checkin-sheet" data-event-id={s.eventId}>
      <header className="mb-2 flex flex-wrap items-baseline justify-between gap-x-4 border-b-2 border-black pb-1">
        <h2 className="text-[20px] leading-tight font-black tracking-wide">
          {s.title} <span className="text-[15px] font-bold">檢錄名單</span>
        </h2>
        <p className="flex flex-wrap gap-x-4 text-[13px] font-semibold" data-testid="checkin-meta">
          {s.day && <span>{s.day}</span>}
          <span>比賽時間 {s.time}</span>
          {s.checkIn && <span className="font-black">檢錄 {s.checkIn} 起</span>}
          {s.venue && <span>場地：{s.venue}</span>}
          <span>
            共 {s.count} {teams ? '隊' : '人／隊'}
          </span>
        </p>
      </header>
      <div className="space-y-3">
        {s.blocks.map((b, i) => (
          <CheckInGrid key={i} block={b} heading={s.blocks.length > 1 || b.note === null} />
        ))}
      </div>
    </div>
  );
}

/** 一個年級＋性別的班級格 */
function CheckInGrid({ block: b, heading }: { block: CheckInBlock; heading: boolean }) {
  const cols = checkInGridColumns(b.cells.length);
  return (
    <section className="break-inside-avoid" data-testid="checkin-block">
      {heading && (
        <h3 className="mb-1 flex items-baseline gap-3 text-[15px] font-black">
          <span>{b.label}</span>
          {b.note === null && (
            <span className="text-[12px] font-semibold text-slate-600">
              {b.relay ? '棒次＋姓名' : b.bigRelay ? `${b.codeLabel}・顏色・人數` : `${b.codeLabel}＋姓名`}・共 {b.count} {b.relay || b.bigRelay ? '隊' : '人'}
              {b.bigRelay && b.expected !== null && `・每班 ${b.expected} 人`}
            </span>
          )}
        </h3>
      )}
      {b.note !== null ? (
        <p className="border border-dashed border-black px-3 py-3 text-center text-[14px] font-bold text-slate-700">{b.note}</p>
      ) : (
        <div className="grid border-t border-l border-black" style={{ gridTemplateColumns: `repeat(${cols}, minmax(0, 1fr))` }}>
          {b.cells.map((c) => (
            <ClassCell key={c.classCode} cell={c} block={b} />
          ))}
        </div>
      )}
    </section>
  );
}

/** 一班一格：表頭班級＋「全班到齊」勾選，下面一行一位選手（行尾各自的報到勾選） */
function ClassCell({ cell: c, block: b }: { cell: CheckInClassCell; block: CheckInBlock }) {
  const empty = c.lines.length === 0;
  const teamCode = b.relay || b.bigRelay ? (c.lines[0]?.code ?? '') : '';
  return (
    <div className={cn('flex min-w-0 flex-col border-r border-b border-black', empty && 'bg-slate-50')} data-testid="checkin-class" data-class={c.classCode}>
      <div className="flex items-center justify-between gap-1 border-b border-black bg-slate-100 px-1.5 py-0.5">
        <span className="flex items-baseline gap-1.5">
          <span className={cn('font-mono text-[17px] font-black tabular-nums', empty && 'text-slate-400')}>{c.classCode}</span>
          {teamCode && (
            <span className={cn('font-mono font-bold tabular-nums', b.bigRelay ? 'text-[15px]' : 'text-[13px]')} data-testid="checkin-team-code">
              {teamCode}
            </span>
          )}
        </span>
        <span className={cn('flex items-center gap-0.5 text-[13px] font-bold whitespace-nowrap', empty && 'text-slate-400')} data-testid="checkin-tick">
          全班到齊<span className="text-[19px] leading-none font-normal">☐</span>
        </span>
      </div>
      {empty ? (
        <p className="flex flex-1 items-center justify-center py-2 text-[13px] font-semibold text-slate-400" data-testid="checkin-empty">
          未報名
        </p>
      ) : b.bigRelay ? (
        <BigRelayFields cell={c} expected={b.expected} />
      ) : (
        <ul className="px-1.5 py-0.5">
          {c.lines.map((l, i) => (
            <li key={i} className="flex min-h-[8mm] items-center gap-1.5 text-[15px] leading-tight" data-testid="checkin-line">
              {b.relay ? (
                <span className={cn('w-[10mm] shrink-0 text-center text-[12px] font-bold', l.slot?.startsWith('候補') && 'text-[10.5px] text-slate-600')}>
                  {l.slot && !l.slot.startsWith('候補') ? `第${l.slot}棒` : l.slot}
                </span>
              ) : (
                <span className="min-w-[9mm] shrink-0 font-mono text-[13px] font-bold tabular-nums">{l.code || '＿＿'}</span>
              )}
              {!b.bigRelay && <span className={cn('min-w-0 flex-1 truncate font-semibold', l.slot?.startsWith('候補') && 'font-normal text-slate-600')}>{l.name ?? ''}</span>}
              {b.bigRelay && <span className="flex-1" />}
              <span className="shrink-0 text-[20px] leading-none" data-testid="checkin-line-tick">☐</span>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

/** 大隊接力的班級格內容（沒有姓名）：棒子、號碼衣顏色，應到人數，實到人數現場寫 */
function BigRelayFields({ cell: c, expected }: { cell: CheckInClassCell; expected: number | null }) {
  const blank = <span className="text-slate-400">＿＿＿</span>;
  const row = 'flex min-h-[7.5mm] items-center justify-between gap-1 border-b border-dotted border-slate-400 last:border-b-0';
  return (
    <dl className="px-1.5 py-0.5 text-[14px] leading-tight" data-testid="checkin-bigrelay">
      <div className={row}>
        <dt className="text-[12.5px] font-semibold text-slate-700">棒子顏色</dt>
        <dd className="font-black" data-testid="checkin-baton">
          {c.colors?.baton || blank}
        </dd>
      </div>
      <div className={row}>
        <dt className="text-[12.5px] font-semibold text-slate-700">號碼衣顏色</dt>
        <dd className="font-black" data-testid="checkin-bib">
          {c.colors?.bib || blank}
        </dd>
      </div>
      {expected !== null && (
        <div className={row}>
          <dt className="text-[12.5px] font-semibold text-slate-700">應到</dt>
          <dd className="font-bold tabular-nums" data-testid="checkin-expected">
            {expected} 人
          </dd>
        </div>
      )}
      <div className={row}>
        <dt className="text-[12.5px] font-semibold text-slate-700">實到</dt>
        <dd className="font-bold" data-testid="checkin-actual">
          <span className="inline-block w-[12mm] border-b border-black" /> 人
        </dd>
      </div>
    </dl>
  );
}

// ---- 頒獎名單 ----

export function AwardSheets({ batches }: { batches: AwardBatch[] }) {
  return (
    <div className="space-y-5 text-black">
      <h2 className="border-b-2 border-black pb-1.5 text-center text-[20px] font-black tracking-wide">頒獎名單</h2>
      {batches.map((b, i) => (
        <section key={i} data-testid="award-batch">
          <h3 className="mb-1.5 flex flex-wrap items-baseline gap-x-3 border-b border-black pb-0.5">
            <span className="text-[16px] font-black">{b.title}</span>
            {b.event && (
              <span className="flex flex-wrap gap-x-3 text-[12px] font-semibold text-slate-700">
                <span>{b.event.day}</span>
                <span>{b.event.time}</span>
                {b.event.venue && <span>{b.event.venue}</span>}
              </span>
            )}
          </h3>
          <div className="grid grid-cols-2 items-start gap-x-3 gap-y-2.5">
            {b.units.map((u) => (
              <div key={u.unitId} className="break-inside-avoid" data-testid="award-unit" data-unit-id={u.unitId}>
                <h4 className="text-[13.5px] font-black">{u.label}</h4>
                {u.published ? (
                  <table className="w-full table-fixed border-collapse text-[12px]">
                    <colgroup>
                      <col style={{ width: '10mm' }} />
                      <col style={{ width: '11mm' }} />
                      <col />
                      <col style={{ width: '15mm' }} />
                      <col style={{ width: '9mm' }} />
                    </colgroup>
                    <thead>
                      <tr>
                        <th className={head}>名次</th>
                        <th className={head}>班級</th>
                        <th className={head}>姓名</th>
                        <th className={head}>成績</th>
                        <th className={head}>得分</th>
                      </tr>
                    </thead>
                    <tbody>
                      {u.rows.length === 0 && (
                        <tr>
                          <td colSpan={5} className={cn(cell, 'py-1 text-center text-slate-600')}>
                            沒有名次
                          </td>
                        </tr>
                      )}
                      {u.rows.map((r, j) => (
                        <tr key={j} className="h-[6.5mm]" data-testid="award-row">
                          <td className={cn(cell, 'text-center font-bold tabular-nums')}>{r.place}</td>
                          <td className={cn(cell, 'text-center font-mono tabular-nums')}>{r.classCode}</td>
                          <td className={cell}>
                            {r.name ? <span className="font-semibold">{r.name}</span> : <span className="text-[10.5px] leading-tight">{r.members.join('、')}</span>}
                          </td>
                          <td className={cn(cell, 'text-center font-mono tabular-nums')}>{r.mark}</td>
                          <td className={cn(cell, 'text-center tabular-nums')}>{r.points}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                ) : (
                  <p className="border border-dashed border-slate-500 px-2 py-2 text-center text-[12.5px] font-bold text-slate-600" data-testid="award-pending">
                    成績還沒公布
                  </p>
                )}
              </div>
            ))}
          </div>
        </section>
      ))}
    </div>
  );
}

// ---- 各班參賽名單 ----

export function ClassRosterSheets({ rosters }: { rosters: ClassRoster[] }) {
  return (
    <div className="space-y-4 text-black">
      <h2 className="border-b-2 border-black pb-1.5 text-center text-[20px] font-black tracking-wide">各班參賽名單</h2>
      <div className="grid grid-cols-2 items-start gap-x-3 gap-y-3">
        {rosters.map((c) => (
          <table key={c.classCode} className="w-full table-fixed border-collapse break-inside-avoid text-[11.5px]" data-testid="class-roster">
            <colgroup>
              <col style={{ width: '18mm' }} />
              <col style={{ width: '8mm' }} />
              <col style={{ width: '12mm' }} />
              <col style={{ width: '8mm' }} />
              <col />
              <col style={{ width: '18mm' }} />
            </colgroup>
            <thead>
              <tr>
                <th colSpan={6} className="border border-black bg-slate-200 px-1 py-0.5 text-left text-[13px] font-black">
                  {c.classCode} 班（{c.rows.length} 人次）
                </th>
              </tr>
              <tr>
                <th className={head}>項目</th>
                <th className={head}>性別</th>
                <th className={head}>名額</th>
                <th className={head}>座號</th>
                <th className={head}>姓名</th>
                <th className={cn(head, 'text-[10.5px]')}>組道／編號</th>
              </tr>
            </thead>
            <tbody>
              {c.rows.map((r, i) => (
                <tr key={i} className="h-[5.5mm]">
                  <td className={cn(cell, 'whitespace-nowrap')}>{r.item}</td>
                  <td className={cn(cell, 'text-center')}>{r.gender}</td>
                  <td className={cn(cell, 'text-center whitespace-nowrap')}>{r.slot}</td>
                  <td className={cn(cell, 'text-center tabular-nums')}>{r.seat}</td>
                  <td className={cell}>{r.name}</td>
                  <td className={cn(cell, 'text-center font-mono whitespace-nowrap tabular-nums')}>{r.code}</td>
                </tr>
              ))}
            </tbody>
          </table>
        ))}
      </div>
    </div>
  );
}
