// 競賽表格的紙本樣式（預覽、列印、存成圖片共用）：成績記錄表、檢錄名單、頒獎名單、各班參賽名單。
// 資料由 shared/sheets.ts 產生；這裡只負責排版。紙張內容寬 186mm、高 273mm（A4 直式扣掉 12mm 邊界）；檢錄名單、徑賽成績記錄表是橫式（277×190mm）。
import type { ReactNode } from 'react';
import { formatPoints } from '@shared/competition';
import { RECORD_LABELS } from '@shared/meetRecords';
import {
  checkInGridColumns,
  recordColumns,
  TRIAL_HEAD,
  trackRowLabels,
  type AwardBatch,
  type CheckInBlock,
  type CheckInClassCell,
  type CheckInGroup,
  type CheckInOrder,
  type CheckInSheet,
  type ClassRoster,
  type RecordSheet,
  type RecordSheetRow,
  type TrackBlock,
  type TrackLane,
} from '@shared/sheets';
import { useMeetName } from '../../hooks/useMeetName';
import { cn } from '../../ui/cn';
import { chunk } from '../chunk';
import { RepeatHeader } from '../RepeatHeader';

const cell = 'border border-black px-1.5';
const head = 'border border-black bg-slate-100 px-1 py-1 text-center font-bold whitespace-nowrap';

// ---- 成績記錄表 ----
// 照學校的紙本：徑賽 A4 橫式（同一性別一張、最多四組，欄 = 道次），田賽 A4 直式（○成 ×敗 三欄＋灰底成績欄；跳遠寫三次距離）、跳高 A4 橫式（一個高度一欄）。資料見 shared/sheets.ts 的 recordSheet、recordPages。

/** 這一份給誰（右上角大框，例「檢錄」「起點」）；沒有 = 不印 */
function CopyLabel({ copy }: { copy: string | null }) {
  if (!copy) return null;
  return (
    <span
      className="absolute top-0 right-0 border-[3px] border-black bg-white px-3 py-0.5 text-[24px] leading-tight font-black tracking-widest"
      data-testid="checkin-copy"
    >
      {copy}
    </span>
  );
}

/** 大會章的框 */
function StampBox({ size }: { size: string }) {
  return (
    <div
      className="flex shrink-0 items-center justify-center border-2 border-dashed border-slate-500 text-[13px] text-slate-500"
      style={{ width: size, height: size }}
    >
      大會章
    </div>
  );
}

/** 「大會紀錄：○○」那一行佔的高度（mm）：一定要算進去，不然簽名欄會被擠到第 2 頁（12/7 老師回報） */
const MEET_RECORD_MM = 7;

/** 每列的高度（mm）：姓名留兩行（班級＋姓名），成績欄留大一點好手寫 */
const TRACK_ROW_MM: Record<string, number> = {
  姓名: 15,
  預賽成績: 10,
  決賽成績: 16,
  成績: 18,
  名次: 11,
  備註: 9,
};

/** 徑賽記錄表每頁可用高度（mm）：190 − 標題 − 項目列 − 表頭 − 簽名欄（含大會章 16mm）− 餘裕（列印時字、框線會多佔一點） */
const TRACK_BODY_MM = 190 - 10 - 8 - 8 - 21 - 6;

/**
 * 徑賽記錄表（一張 A4 橫式，內容寬 277mm、高 190mm）：照學校紙本，同一性別一張、最多四組，
 * 整張一個表格：表頭道次只印一次，每一組「姓名、成績、名次、備註」往下排，左邊標組別。
 * 組數多時列高等比例縮小，四組也印在同一張。
 */
export function TrackRecordPage({ title, heading, blocks, copy = null }: { title: string; heading: string; blocks: TrackBlock[]; copy?: string | null }) {
  const first = blocks[0];
  const ev = first?.event ?? null;
  const laneHeads = first?.lanes ?? [];
  const byClass = !!first?.byClass;
  const notes = blocks.flatMap((b) => (b.note ? [b.note] : []));
  const meetRecord = blocks.find((b) => b.meetRecord)?.meetRecord ?? null;
  const rowsMm = blocks.reduce((n, b) => n + trackRowLabels(b).reduce((m, l) => m + (TRACK_ROW_MM[l] ?? 10), 0), 0) || 1;
  const space = TRACK_BODY_MM - notes.length * 7 - (meetRecord ? MEET_RECORD_MM : 0);
  const scale = Math.min(1, space / rowsMm);
  // 字的大小跟著姓名格的高度（12/7 使用者：字太小）：格子高（三組以內）用大字，四組時一頁放不下大字
  const nameMm = (TRACK_ROW_MM['姓名'] ?? 15) * scale;
  const size: TrackSize = nameMm >= 11 ? 'l' : nameMm >= 10 ? 'm' : 's';
  return (
    <div className="print-landscape relative flex flex-col text-black" data-testid="record-sheet" data-kind="track" data-copy={copy ?? undefined}>
      <CopyLabel copy={copy} />
      <h2
        className="mb-1 text-center text-[20px] leading-tight font-black tracking-wide"
        data-testid="record-sheet-title"
      >
        {title}
      </h2>
      <p className={cn('mb-1 flex flex-wrap items-baseline justify-between gap-x-4', copy && 'pr-[30mm]')}>
        <span className="text-[16px] font-black" data-testid="record-sheet-heading">
          {heading}
        </span>
        <span className="flex gap-x-3 text-[12px] font-semibold" data-testid="record-sheet-meta">
          {ev ? (
            <>
              <span>{ev.day}</span>
              <span>{ev.time}</span>
              {ev.venue && <span>{ev.venue}</span>}
            </>
          ) : (
            <>
              <span>日期：＿＿＿＿</span>
              <span>時間：＿＿＿＿</span>
            </>
          )}
        </span>
      </p>
      {notes.map((n, i) => (
        <p key={i} className="mb-1 border border-dashed border-black px-2 py-0.5 text-[11.5px]">
          ※ {n}
        </p>
      ))}
      <table className="w-full table-fixed border-collapse text-[13px]" data-testid="record-track-table">
        <colgroup>
          <col style={{ width: '14mm' }} />
          <col style={{ width: '20mm' }} />
          {laneHeads.map((l) => (
            <col key={l.key} />
          ))}
        </colgroup>
        <thead>
          <tr className="h-[7mm]">
            <th className={cn(head, 'text-[12px]')}>組別</th>
            <th className={cn(head, 'text-[12px]')}>{byClass ? '班級' : '道次'}</th>
            {laneHeads.map((l) => (
              <th key={l.key} className={cn(head, 'text-[14px]')} data-testid="record-lane-head">
                {byClass ? (
                  <>
                    <span className="font-mono text-[16px] font-black tabular-nums">{l.classCode}</span>
                    {l.color && <span className="block text-[12px] font-bold">（{l.color}）</span>}
                  </>
                ) : l.lane === null ? (
                  '第＿道'
                ) : (
                  `第${l.lane}道`
                )}
              </th>
            ))}
          </tr>
        </thead>
        {blocks.map((b) => {
          const labels = trackRowLabels(b);
          return (
            <tbody key={`${b.unitId}-${b.heat ?? 0}`} className="break-inside-avoid" data-testid="record-track-block" data-unit-id={b.unitId}>
              {labels.map((label, i) => (
                <tr
                  key={label}
                  style={{ height: `${((TRACK_ROW_MM[label] ?? 10) * scale).toFixed(1)}mm` }}
                  data-testid="record-track-row"
                  data-row={label}
                >
                  {i === 0 && (
                    <th rowSpan={labels.length} className={cn(head, 'border-b-2 text-[14px]')} data-testid="record-block-title" title={b.title}>
                      {b.heat !== null ? `第${b.heat}組` : byClass ? '全班' : '—'}
                    </th>
                  )}
                  <th className={cn(head, 'text-[13px]', i === labels.length - 1 && 'border-b-2')}>{label}</th>
                  {laneHeads.map((h, j) => {
                    const l = b.lanes[j];
                    return (
                      <td
                        key={h.key}
                        className={cn(
                          cell,
                          'text-center',
                          label === '姓名' ? 'align-middle leading-tight' : 'font-mono font-bold tabular-nums',
                          i === labels.length - 1 && 'border-b-2',
                        )}
                      >
                        {l ? trackCell(label, l, size) : ''}
                      </td>
                    );
                  })}
                </tr>
              ))}
            </tbody>
          );
        })}
      </table>
      {meetRecord && (
        <p className="mt-0.5 text-[13px] font-bold" data-testid="record-meet-record">
          {meetRecord}
        </p>
      )}
      <footer
        className="mt-3 flex items-end justify-between gap-4 break-inside-avoid text-[14px] font-semibold"
        data-testid="sign-footer"
      >
        <p className="flex flex-wrap gap-x-8 pb-1">
          <span>終點記錄：＿＿＿＿＿＿</span>
          <span>計時主任：＿＿＿＿＿＿</span>
          <span>終點主任：＿＿＿＿＿＿</span>
        </p>
        <StampBox size="16mm" />
      </footer>
    </div>
  );
}

type TrackSize = 'l' | 'm' | 's';
const TRACK_CLASS_PX: Record<TrackSize, string> = { l: 'text-[15px]', m: 'text-[13px]', s: 'text-[12px]' };
const TRACK_NAME_PX: Record<TrackSize, string> = { l: 'text-[18px] leading-tight', m: 'text-[14.5px] leading-tight', s: 'text-[13px] leading-tight' };

function trackCell(label: string, l: TrackLane, size: TrackSize = 'l'): ReactNode {
  switch (label) {
    case '姓名':
      if (!l.classCode) return '';
      return (
        <>
          {/* 班級＋背心顏色同一行（接力、大隊接力；設定在「抽籤分組」） */}
          <span className="block leading-tight whitespace-nowrap">
            <span className={cn('font-mono font-black tabular-nums', TRACK_CLASS_PX[size])}>{l.classCode}</span>
            {l.color && (
              <span className={cn('font-bold', size === 's' ? 'text-[11px]' : 'text-[12.5px]')} data-testid="record-lane-color">
                （{l.color.endsWith('背心') ? l.color : `${l.color}背心`}）
              </span>
            )}
          </span>
          {l.name && <span className={cn('block font-semibold', TRACK_NAME_PX[size])}>{l.name}</span>}
          {/* 接力隊員：一個名字不拆開（12/7 使用者：「吳／宥蓁」斷在名字中間很亂），一行兩位、置中 */}
          {l.members.length > 0 && (
            <span className={cn('mx-auto grid w-fit grid-cols-2 gap-x-2.5 leading-tight font-semibold', size === 'l' ? 'text-[14px]' : 'text-[12.5px]')} data-testid="record-lane-members">
              {l.members.map((m, k) => (
                <span key={k} className="whitespace-nowrap">
                  {m}
                </span>
              ))}
            </span>
          )}
        </>
      );
    case '預賽成績':
      return <span className="text-[13px] font-semibold">{l.heatMark}</span>;
    case '成績':
    case '決賽成績':
      return <span className="text-[15px]">{l.mark}</span>;
    case '名次':
      return <span className="text-[15px]">{l.place}</span>;
    case '備註':
      return <span className="font-sans text-[11.5px] font-normal">{l.note}</span>;
    default:
      return '';
  }
}

/** 田賽每頁可用高度（mm）：273 − 標題、規則 − 表頭 − 簽名欄（含大會章 28mm）− 餘裕 */
const FIELD_BODY_MM = 273 - 22 - 10 - 36 - 5;

/** 列高：盡量印在同一張（最高 11mm 好手寫，最低 7mm） */
function fieldRowMm(sheet: RecordSheet): number {
  const rows = sheet.groups.reduce((n, g) => n + g.rows.length, 0) || 1;
  const space = FIELD_BODY_MM - (sheet.note ? 8 : 0) - (sheet.meetRecord ? MEET_RECORD_MM : 0);
  return Math.max(7, Math.min(11, Math.floor((space / rows) * 10) / 10));
}

/** 欄寬（依欄名；備註吃剩下的寬度） */
const FIELD_WIDTH: Record<string, string> = {
  參賽項目: '16mm',
  編號: '11mm',
  班級: '13mm',
  姓名: '24mm',
  參賽者姓名: '30mm',
  [TRIAL_HEAD]: '21mm',
  第1次成績: '20mm',
  第2次成績: '20mm',
  第3次成績: '20mm',
  成績: '27mm',
  最佳成績: '20mm',
  名次: '13mm',
};

/** 田賽、跳高共用的抬頭：標題、規則、日期時間人數、提醒 */
function FieldHeader({ sheet, title, copy }: { sheet: RecordSheet; title?: string; copy: string | null }) {
  const ev = sheet.event;
  return (
    <>
      <header className="mb-2 text-center">
        <h2 className="text-[19px] leading-tight font-black tracking-wide" data-testid="record-sheet-title">
          {title ?? sheet.title}
        </h2>
        <p className="mt-1 text-[14px] font-bold" data-testid="record-sheet-rules">
          {sheet.rules}
        </p>
        <p
          className={cn('mt-0.5 flex justify-end gap-x-3 text-[11.5px] font-semibold text-slate-700', copy && 'pr-[30mm]')}
          data-testid="record-sheet-meta"
        >
          {ev ? (
            <>
              <span>{ev.day}</span>
              <span>{ev.time}</span>
            </>
          ) : (
            <>
              <span>日期：＿＿＿＿</span>
              <span>時間：＿＿＿＿</span>
            </>
          )}
          <span>共 {sheet.count || '＿＿'} 人</span>
        </p>
      </header>
      {sheet.note && <p className="mb-2 border border-dashed border-black px-2 py-1 text-[12px]">※ {sheet.note}</p>}
    </>
  );
}

/** 田賽、跳高共用的頁尾：大會紀錄、裁判簽名、大會章 */
function FieldFooter({ sheet }: { sheet: RecordSheet }) {
  return (
    <>
      {sheet.meetRecord && (
        <p className="mt-1 text-[14px] font-bold" data-testid="record-meet-record">
          {sheet.meetRecord}
        </p>
      )}
      <footer
        className="mt-4 flex items-end justify-between gap-4 break-inside-avoid text-[14px] font-semibold"
        data-testid="sign-footer"
      >
        <p className="pb-1">裁判簽名：＿＿＿＿＿＿＿＿＿＿</p>
        <StampBox size="28mm" />
      </footer>
    </>
  );
}

/** 田賽記錄表（一個項目一張 A4 直式；跳高見 HighJumpRecordPage） */
export function FieldRecordPage({ sheet, title, copy = null }: { sheet: RecordSheet; title?: string; copy?: string | null }) {
  if (sheet.kind === 'high') return <HighJumpRecordPage sheet={sheet} title={title} copy={copy} />;
  const cols = recordColumns(sheet);
  const h = fieldRowMm(sheet);
  const rows = sheet.groups.flatMap((g) => g.rows);
  return (
    <div
      className="relative mx-auto flex w-full max-w-[186mm] flex-col text-black"
      data-testid="record-sheet"
      data-kind={sheet.kind}
      data-unit-id={sheet.unitId}
      data-copy={copy ?? undefined}
    >
      <CopyLabel copy={copy} />
      <FieldHeader sheet={sheet} title={title} copy={copy} />
      <table className="w-full table-fixed border-collapse text-[13px]">
        <colgroup>
          {cols.map((c, i) => (
            <col key={i} style={{ width: FIELD_WIDTH[c] }} />
          ))}
        </colgroup>
        <thead>
          <tr className="h-[9mm]">
            {cols.map((c, i) => (
              <th key={i} className={cn(head, GRAY_COLS.has(c) && 'bg-neutral-300', c.startsWith('第') && 'text-[12px]')}>
                {c}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {rows.map((r) => (
            <tr key={r.key} style={{ height: `${h}mm` }} data-testid="record-sheet-row">
              {cols.map((c, i) => (
                <td key={i} className={cn(cell, fieldCellClass(c, h))}>
                  {fieldCell(c, r, sheet)}
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
      <FieldFooter sheet={sheet} />
    </div>
  );
}

/** 跳高每頁可用高度（mm）：A4 橫式 190 − 標題、規則 − 表頭 − 簽名欄（含大會章 28mm）− 餘裕 */
const HIGH_BODY_MM = 190 - 22 - 12 - 36 - 5;

/** 跳高記錄表（照學校紙本，A4 橫式）：參賽項目｜班級｜姓名｜編號｜一個高度一欄（每格三小格寫 ○ ×）｜最佳成績｜名次 */
export function HighJumpRecordPage({ sheet, title, copy = null }: { sheet: RecordSheet; title?: string; copy?: string | null }) {
  const cols = recordColumns(sheet);
  const rows = sheet.groups.flatMap((g) => g.rows);
  const space = HIGH_BODY_MM - (sheet.note ? 8 : 0) - (sheet.meetRecord ? MEET_RECORD_MM : 0);
  const h = Math.max(9, Math.min(13.5, Math.floor((space / (rows.length || 1)) * 10) / 10));
  const isHeight = (c: string) => c === '';
  return (
    <div
      className="print-landscape relative flex flex-col text-black"
      data-testid="record-sheet"
      data-kind="high"
      data-unit-id={sheet.unitId}
      data-copy={copy ?? undefined}
    >
      <CopyLabel copy={copy} />
      <FieldHeader sheet={sheet} title={title} copy={copy} />
      <table className="w-full table-fixed border-collapse text-[13px]">
        <colgroup>
          {cols.map((c, i) => (
            <col key={i} style={{ width: isHeight(c) ? undefined : FIELD_WIDTH[c] }} />
          ))}
        </colgroup>
        <thead>
          <tr className="h-[10mm]">
            {cols.map((c, i) => (
              <th
                key={i}
                className={cn(head, GRAY_COLS.has(c) && 'bg-neutral-300', isHeight(c) && 'px-0 text-[12px]')}
                data-testid={isHeight(c) ? 'high-height-head' : undefined}
              >
                {c}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {rows.map((r) => (
            <tr key={r.key} style={{ height: `${h}mm` }} data-testid="record-sheet-row">
              {cols.map((c, i) =>
                isHeight(c) ? (
                  <td key={i} className="border border-black p-0">
                    {/* 三小格：一個高度最多跳三次 */}
                    <div className="grid h-full grid-rows-3 divide-y divide-black/60" style={{ height: `${h}mm` }}>
                      <span />
                      <span />
                      <span />
                    </div>
                  </td>
                ) : (
                  <td key={i} className={cn(cell, fieldCellClass(c, h))}>
                    {fieldCell(c, r, sheet)}
                  </td>
                ),
              )}
            </tr>
          ))}
        </tbody>
      </table>
      <FieldFooter sheet={sheet} />
    </div>
  );
}

/** 灰底的欄（照學校紙本：編號、最佳成績；○成 ×敗 樣式的「成績」） */
const GRAY_COLS = new Set(['成績', '最佳成績']);

function fieldCellClass(col: string, rowMm: number) {
  // 格子高就用大字（12/7 使用者：字太小、姓名要置中）；人多、格子矮（9mm 以下）時字小一點，一行放得下
  const big = rowMm >= 9;
  if (col === '編號' || col === '名次') return cn('text-center font-mono font-bold tabular-nums', big ? 'text-[18px]' : 'text-[15px]');
  if (col === '班級') return cn('text-center font-mono font-semibold tabular-nums', big ? 'text-[16px]' : 'text-[14px]');
  if (col === '姓名' || col === '參賽者姓名') return cn('text-center', big ? 'text-[18px]' : 'text-[15px]');
  if (col === '參賽項目') return cn('text-center', big && 'text-[15px]');
  if (GRAY_COLS.has(col)) return cn('bg-neutral-200 text-center font-mono font-bold tabular-nums', big && 'text-[16px]');
  return '';
}

function fieldCell(col: string, r: RecordSheetRow, sheet: RecordSheet): ReactNode {
  switch (col) {
    case '參賽項目':
      return sheet.item;
    case '編號':
      return r.no;
    case '班級':
      return r.classCode;
    case '姓名':
    case '參賽者姓名':
      return <span className="font-semibold">{r.name ?? ''}</span>;
    case '成績':
    case '最佳成績':
      return r.mark;
    case '名次':
      return r.place;
    case '備註':
      return <span className="text-[12px]">{r.note}</span>;
    default:
      return '';
  }
}

// ---- 檢錄名單 ----
// 一筆賽程一張 A4 橫式（列印時用 @page checkin，見 index.css）；紙張內容寬 277mm、高 190mm（扣掉 10mm 邊界）。
// 一個年級＋性別一個區塊。order = 'class'（依班級）：一班一格（上排 601～605、下排 606～610），每班表頭一個「全班到齊 ☐」，
// 每位選手（大隊接力每班一行）後面也有 ☐。order = 'heat'（依組道，預設）：個人徑賽改成一組一張小表（依道次：組-道｜班級｜姓名｜☐），
// 抽好組道的大隊接力也是一組一張表（組-道｜班級｜棒子｜號碼衣｜應到｜實到｜☐）；
// 4×100 接力依組道是一組一排班級格（照道次）；對列接力、田賽兩種都印班級格。

/** 一筆賽程的檢錄名單（一張橫式 A4） */
export function CheckInSheetPage({ sheet: s, order = 'heat', copy = null }: { sheet: CheckInSheet; order?: CheckInOrder; copy?: string | null }) {
  const meetName = useMeetName();
  const teams = s.blocks.length > 0 && s.blocks.every((b) => b.relay || b.bigRelay);
  return (
    <div className="print-checkin text-black" data-testid="checkin-sheet" data-event-id={s.eventId} data-copy={copy ?? undefined}>
      {/* 抬頭放在表格的 thead：一筆賽程印好幾張時，每一張都重複印抬頭和右上角「給誰」（12/7 使用者：少一張會不知道是哪一項、給誰） */}
      <table className="w-full border-collapse">
        <thead>
          <tr>
            <td className="p-0 pb-2">
      <header className="flex items-start justify-between gap-x-4 border-b-2 border-black pb-1" data-testid="checkin-header">
        <div className="flex min-w-0 flex-1 flex-wrap items-baseline justify-between gap-x-4">
        <h2 className="text-[20px] leading-tight font-black tracking-wide">
          {meetName && <span className="mr-2 text-[15px] font-bold">{meetName}</span>}
          {s.title} <span className="text-[15px] font-bold">檢錄名單</span>
        </h2>
        <p className="flex flex-wrap gap-x-4 text-[13px] font-semibold" data-testid="checkin-meta">
          {s.day && <span>{s.day}</span>}
          <span>比賽時間 {s.time}</span>
          {s.checkIn && (
            <span className="font-black">
              檢錄 {s.checkIn} 起{s.checkInPlace && `・${s.checkInPlace}`}
            </span>
          )}
          {s.venue && <span>場地：{s.venue}</span>}
          <span>
            共 {s.count} {teams ? '隊' : '人／隊'}
          </span>
        </p>
        </div>
        {/* 這一份給誰（照紙本：右上角大框） */}
        {copy && (
          <span className="shrink-0 border-[3px] border-black px-3 py-0.5 text-[26px] leading-tight font-black tracking-widest" data-testid="checkin-copy">
            {copy}
          </span>
        )}
      </header>
            </td>
          </tr>
        </thead>
        <tbody>
          {s.blocks.map((b, i) => (
            <tr key={i} className="break-inside-avoid">
              <td className={cn('p-0', i > 0 && 'pt-3')}>
                <CheckInGrid block={b} heading={s.blocks.length > 1 || b.note === null} byHeat={order === 'heat' && b.byHeat} />
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

/** 一個年級＋性別的班級格 */
function CheckInGrid({ block: b, heading, byHeat }: { block: CheckInBlock; heading: boolean; byHeat: boolean }) {
  const cols = checkInGridColumns(b.cells.length);
  return (
    <section className="break-inside-avoid" data-testid="checkin-block">
      {heading && (
        <h3 className="mb-1 flex items-baseline gap-3 text-[15px] font-black">
          <span>{b.label}</span>
          {b.note === null && (
            <span className="text-[12px] font-semibold text-slate-600">
              {b.relay ? (byHeat ? '依組道・棒次＋姓名' : '棒次＋姓名') : b.oneColor ? '顏色・人數' : b.bigRelay ? `${b.codeLabel}・顏色・人數` : byHeat ? '依組道' : `${b.codeLabel}＋姓名`}
              ・共 {b.count} {b.relay || b.bigRelay ? '隊' : '人'}
              {b.bigRelay && b.expected !== null && `・每班 ${b.expected} 人`}
            </span>
          )}
        </h3>
      )}
      {b.note !== null ? (
        <p className="border border-dashed border-black px-3 py-3 text-center text-[14px] font-bold text-slate-700">{b.note}</p>
      ) : byHeat ? (
        b.bigRelay ? (
          <BigRelayHeatLists groups={b.groups} />
        ) : b.relay ? (
          <RelayHeatRows block={b} />
        ) : (
          <HeatLists groups={b.groups} />
        )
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

/**
 * 4×100 接力依組道：一組一排班級格，依道次（1-1、1-2…）；格子和依班級一樣（表頭班級、組道、背心顏色，下面棒次＋姓名）
 * （12/21 使用者：檢錄單照組別排、要有號碼衣顏色）
 */
function RelayHeatRows({ block: b }: { block: CheckInBlock }) {
  const teamsOf = (g: CheckInGroup): CheckInClassCell[] => {
    const out: CheckInClassCell[] = [];
    for (const r of g.rows) {
      const line = { key: r.key, code: r.code, slot: r.slot, name: r.name };
      if (r.span === 0 && out.length) out[out.length - 1].lines.push(line);
      else out.push({ classCode: r.classCode, lines: [line], colors: null, ...(r.bib !== undefined && { bib: r.bib }) });
    }
    return out;
  };
  const heats = b.groups.map((g) => ({ g, teams: teamsOf(g) }));
  const cols = Math.max(1, ...heats.map((h) => h.teams.length));
  return (
    <div className="space-y-1.5">
      {heats.map(({ g, teams }, i) => (
        <div key={i} data-testid="checkin-heat" data-heat={g.heat ?? undefined}>
          <p className="text-[13.5px] font-black">
            {g.heat === null ? '未抽籤' : `第 ${g.heat} 組`}
            <span className="ml-1.5 text-[12px] font-semibold text-slate-600">{teams.length} 隊</span>
          </p>
          <div className="grid border-t border-l border-black" style={{ gridTemplateColumns: `repeat(${cols}, minmax(0, 1fr))` }}>
            {teams.map((c) => (
              <ClassCell key={c.classCode} cell={c} block={b} />
            ))}
          </div>
        </div>
      ))}
    </div>
  );
}

/** 依組道：一組一張小表（最多一排 4 組），依道次一行一位：組-道｜班級｜姓名｜☐｜備註（請假、未到、犯規、棄權等現場手寫） */
function HeatLists({ groups }: { groups: CheckInGroup[] }) {
  const cols = Math.min(4, Math.max(1, groups.length));
  return (
    <div className="grid gap-2" style={{ gridTemplateColumns: `repeat(${cols}, minmax(0, 1fr))` }}>
      {groups.map((g, i) => (
        <table key={i} className="w-full border-collapse text-[15px]" data-testid="checkin-heat" data-heat={g.heat ?? undefined}>
          <caption className="border border-b-0 border-black bg-slate-100 py-0.5 text-[14px] font-black">
            {g.heat === null ? '不分組' : `第 ${g.heat} 組`}
            <span className="ml-1.5 text-[12px] font-semibold text-slate-600">{g.count} 人</span>
            <span className="ml-1.5 text-[10.5px] font-normal text-slate-500">☐ 報到・右格備註</span>
          </caption>
          <tbody>
            {g.rows.map((r, k) => (
              <tr key={k} className="h-[8mm]" data-testid="checkin-row">
                <td className="w-[13mm] border border-black px-1 text-center font-mono text-[13px] font-bold tabular-nums">{r.code || '＿＿'}</td>
                <td className="w-[11mm] border border-black px-1 text-center font-mono text-[13px] tabular-nums">{r.classCode}</td>
                <td className="border border-black px-1.5 font-semibold">{r.name ?? ''}</td>
                <td className="w-[8mm] border border-black text-center text-[20px] leading-none" data-testid="checkin-line-tick">
                  ☐
                </td>
                <td className="w-[15mm] border border-black" data-testid="checkin-line-note" />
              </tr>
            ))}
          </tbody>
        </table>
      ))}
    </div>
  );
}

/**
 * 大隊接力依組道：一組一張表（一排 2 組），依道次一班一列：組-道｜班級｜棒子｜號碼衣｜應到｜實到｜☐｜備註
 * （12/21 使用者：檢錄單照組別排、要有號碼衣顏色）
 */
function BigRelayHeatLists({ groups }: { groups: CheckInGroup[] }) {
  const cols = Math.min(2, Math.max(1, groups.length));
  const th = 'border border-black bg-slate-50 px-1 py-0.5 text-[11.5px] font-bold whitespace-nowrap';
  const blank = <span className="text-slate-400">＿＿</span>;
  return (
    <div className="grid gap-2" style={{ gridTemplateColumns: `repeat(${cols}, minmax(0, 1fr))` }}>
      {groups.map((g, i) => (
        <table key={i} className="w-full border-collapse text-[15px]" data-testid="checkin-heat" data-heat={g.heat ?? undefined}>
          <caption className="border border-b-0 border-black bg-slate-100 py-0.5 text-[14px] font-black">
            {g.heat === null ? '未抽籤' : `第 ${g.heat} 組`}
            <span className="ml-1.5 text-[12px] font-semibold text-slate-600">{g.count} 隊</span>
          </caption>
          <thead>
            <tr>
              <th className={cn(th, 'w-[13mm]')}>組-道</th>
              <th className={cn(th, 'w-[12mm]')}>班級</th>
              <th className={th}>棒子</th>
              <th className={th}>號碼衣</th>
              <th className={cn(th, 'w-[12mm]')}>應到</th>
              <th className={cn(th, 'w-[14mm]')}>實到</th>
              <th className={cn(th, 'w-[9mm]')}>報到</th>
              <th className={cn(th, 'w-[20mm]')}>備註</th>
            </tr>
          </thead>
          <tbody>
            {g.rows.map((r, k) => (
              <tr key={k} className="h-[9mm]" data-testid="checkin-row" data-class={r.classCode}>
                <td className="border border-black px-1 text-center font-mono text-[14px] font-bold tabular-nums">{r.code || '＿＿'}</td>
                <td className="border border-black px-1 text-center font-mono text-[16px] font-black tabular-nums">{r.classCode}</td>
                <td className="border border-black px-1 text-center font-bold" data-testid="checkin-baton">
                  {r.colors?.baton || blank}
                </td>
                <td className="border border-black px-1 text-center font-black" data-testid="checkin-bib">
                  {r.colors?.bib || blank}
                </td>
                <td className="border border-black px-1 text-center text-[13px] tabular-nums" data-testid="checkin-expected">
                  {g.expected === null ? '' : `${g.expected} 人`}
                </td>
                <td className="border border-black px-1 text-right text-[12px]" data-testid="checkin-actual">
                  人
                </td>
                <td className="border border-black text-center text-[20px] leading-none" data-testid="checkin-line-tick">
                  ☐
                </td>
                <td className="border border-black" data-testid="checkin-line-note" />
              </tr>
            ))}
          </tbody>
        </table>
      ))}
    </div>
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
      {/* 4×100 接力：這一隊的號碼背心顏色（抽籤分組填的；表頭放不下，獨立一行） */}
      {c.bib && (
        <p className="truncate border-b border-black px-1.5 py-0.5 text-[13.5px] font-black" data-testid="checkin-bib">
          {c.bib.endsWith('背心') ? c.bib : `${c.bib}背心`}
        </p>
      )}
      {empty ? (
        <p className="flex flex-1 items-center justify-center py-2 text-[13px] font-semibold text-slate-400" data-testid="checkin-empty">
          未報名
        </p>
      ) : b.bigRelay ? (
        <BigRelayFields cell={c} expected={b.expected} oneColor={!!b.oneColor} />
      ) : (
        <ul className="px-1.5 py-0.5">
          {c.lines.map((l, i) => (
            <li key={i} className="flex min-h-[8mm] items-center gap-1 text-[15px] leading-tight" data-testid="checkin-line">
              {b.relay ? (
                <span className={cn('w-[10mm] shrink-0 text-center text-[12px] font-bold', l.slot?.startsWith('候補') && 'text-[10.5px] text-slate-600')}>
                  {l.slot && !l.slot.startsWith('候補') ? `第${l.slot}棒` : l.slot}
                </span>
              ) : (
                <span className="min-w-[5mm] shrink-0 font-mono text-[13px] font-bold tabular-nums">{l.code || '＿＿'}</span>
              )}
              {/* 姓名要完整印出來（檢錄是工作人員用）：姓名不縮、不蓋到勾選格；格子窄時備註格縮小（最小 6mm），四個字以上的名字字小一點 */}
              {!b.bigRelay && (
                <span
                  className={cn(
                    'shrink-0 font-semibold whitespace-nowrap',
                    [...(l.name ?? '')].length >= 4 && 'text-[12.5px] tracking-tight',
                    l.slot?.startsWith('候補') && 'font-normal text-slate-600',
                  )}
                  data-testid="checkin-line-name"
                >
                  {l.name ?? ''}
                </span>
              )}
              {b.bigRelay && <span className="flex-1" />}
              <span className="ml-auto shrink-0 pl-1 text-[20px] leading-none" data-testid="checkin-line-tick">☐</span>
              {/* 備註：請假、未到、犯規、棄權等現場手寫 */}
              <span className={cn('h-[7mm] min-w-[6mm] flex-1 border border-black', b.relay ? 'max-w-[10mm]' : 'max-w-[16mm]')} data-testid="checkin-line-note" />
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

/** 大隊接力的班級格內容（沒有姓名）：棒子、號碼衣顏色（對列接力只有一個顏色），應到人數，實到人數現場寫 */
function BigRelayFields({ cell: c, expected, oneColor }: { cell: CheckInClassCell; expected: number | null; oneColor: boolean }) {
  const blank = <span className="text-slate-400">＿＿＿</span>;
  const row = 'flex min-h-[7.5mm] items-center justify-between gap-1 border-b border-dotted border-slate-400 last:border-b-0';
  return (
    <dl className="px-1.5 py-0.5 text-[14px] leading-tight" data-testid="checkin-bigrelay">
      {oneColor ? (
        <div className={row}>
          <dt className="text-[12.5px] font-semibold text-slate-700">顏色</dt>
          <dd className="font-black" data-testid="checkin-color">
            {c.colors?.baton || blank}
          </dd>
        </div>
      ) : (
      <>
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
      </>
      )}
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
      <div className={row}>
        <dt className="text-[12.5px] font-semibold text-slate-700">備註</dt>
        <dd className="flex-1 pl-2" data-testid="checkin-line-note">
          <span className="block h-[7mm] w-full border border-black" />
        </dd>
      </div>
    </dl>
  );
}

// ---- 頒獎名單 ----

/**
 * 頒獎名單；checkColumns = 獎狀核對版：每列多「印」「核」兩格空白方框，
 * 印獎狀的老師印好一張勾「印」，成績組核對姓名、名次後勾「核」（紙本勾，不用進系統）
 */
export function AwardSheets({
  batches,
  checkColumns = false,
  meetName: givenMeetName,
}: {
  batches: AwardBatch[];
  checkColumns?: boolean;
  /** 大會名稱（獎狀名單連結的頁面沒有載入賽程，由伺服器給）；沒給 = 用賽程設定的 */
  meetName?: string;
}) {
  const storeMeetName = useMeetName();
  const meetName = givenMeetName ?? storeMeetName;
  const cols = checkColumns ? 7 : 5;
  const box = <span aria-hidden className="inline-block size-[3.2mm] border border-black align-middle" />;
  return (
    <div className="space-y-5 text-black">
      <h2 className="border-b-2 border-black pb-1.5 text-center text-[20px] font-black tracking-wide">
        {meetName}頒獎名單{checkColumns && '（獎狀核對）'}
      </h2>
      {checkColumns && (
        <p className="text-center text-[11.5px] text-slate-700" data-testid="award-check-hint">
          印好一張在「印」打勾；核對姓名、名次無誤後在「核」打勾。
        </p>
      )}
      {batches.map((b, i) => (
        <section key={i} data-testid="award-batch">
          {/* 梯次標題放在 thead：一個梯次印好幾張時，每一張都有梯次和活動名稱（12/7 使用者：少一張會不知道是哪一份） */}
          <RepeatHeader
            rowGap="pt-2.5"
            header={
              <h3 className="flex flex-wrap items-baseline gap-x-3 border-b border-black pb-0.5" data-testid="award-batch-header">
                <span className="text-[16px] font-black">{b.title}</span>
                {b.event && (
                  <span className="flex flex-wrap gap-x-3 text-[12px] font-semibold text-slate-700">
                    <span>{b.event.day}</span>
                    <span>{b.event.time}</span>
                    {b.event.venue && <span>{b.event.venue}</span>}
                  </span>
                )}
                <span className="ml-auto text-[11.5px] font-bold">
                  {meetName}頒獎名單{checkColumns && '（獎狀核對）'}
                </span>
              </h3>
            }
            rows={chunk(b.units, 2).map((pair) => (
          <div className="grid grid-cols-2 items-start gap-x-3">
            {pair.map((u) => (
              <div key={u.unitId} data-testid="award-unit" data-unit-id={u.unitId}>
                <h4 className="text-[13.5px] font-black">{u.label}</h4>
                {u.published ? (
                  <table className="w-full table-fixed border-collapse text-[12px]">
                    <colgroup>
                      <col style={{ width: '10mm' }} />
                      <col style={{ width: '11mm' }} />
                      <col />
                      <col style={{ width: '15mm' }} />
                      <col style={{ width: '9mm' }} />
                      {checkColumns && <col style={{ width: '6.5mm' }} />}
                      {checkColumns && <col style={{ width: '6.5mm' }} />}
                    </colgroup>
                    <thead>
                      <tr>
                        <th className={head}>名次</th>
                        <th className={head}>班級</th>
                        <th className={head}>姓名</th>
                        <th className={head}>成績</th>
                        <th className={head}>得分</th>
                        {checkColumns && <th className={head}>印</th>}
                        {checkColumns && <th className={head}>核</th>}
                      </tr>
                    </thead>
                    <tbody>
                      {u.rows.length === 0 && (
                        <tr>
                          <td colSpan={cols} className={cn(cell, 'py-1 text-center text-slate-600')}>
                            沒有名次
                          </td>
                        </tr>
                      )}
                      {u.rows.map((r, j) => (
                        <tr key={j} className="h-[6.5mm]" data-testid="award-row">
                          <td className={cn(cell, 'text-center font-bold tabular-nums')}>{r.place}</td>
                          <td className={cn(cell, 'text-center font-mono tabular-nums')}>{r.classCode}</td>
                          <td className={cell}>
                            {r.name ? (
                              <span className="font-semibold">{r.name}</span>
                            ) : (
                              // 接力隊員：一個名字不拆開，一行兩位（12/7 使用者：名字斷在中間很亂，同記錄表）
                              <span className="grid w-fit grid-cols-2 gap-x-2 text-[10.5px] leading-tight font-semibold" data-testid="award-members">
                                {r.members.map((m, k) => (
                                  <span key={k} className="whitespace-nowrap">
                                    {m}
                                  </span>
                                ))}
                              </span>
                            )}
                          </td>
                          <td className={cn(cell, 'text-center font-mono tabular-nums')}>
                            {r.mark}
                            {r.record && (
                              <span className="block text-[10px] leading-tight font-bold" data-testid="award-record">
                                {RECORD_LABELS[r.record]}
                              </span>
                            )}
                          </td>
                          <td className={cn(cell, 'text-center tabular-nums')}>{r.points > 0 ? formatPoints(r.points) : '—'}</td>
                          {checkColumns && <td className={cn(cell, 'text-center')} data-testid="award-check-print">{box}</td>}
                          {checkColumns && <td className={cn(cell, 'text-center')}>{box}</td>}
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
            ))}
          />
        </section>
      ))}
    </div>
  );
}

// ---- 各班參賽名單 ----

export function ClassRosterSheets({ rosters }: { rosters: ClassRoster[] }) {
  const meetName = useMeetName();
  return (
    <div className="text-black">
      {/* 標題放在 thead：每一張都有（12/7 使用者：每一頁都要有標題）；字 13px（原本 11.5px 太小） */}
      <RepeatHeader
        header={
          <h2 className="border-b-2 border-black pb-1.5 text-center text-[20px] font-black tracking-wide" data-testid="class-roster-title">
            {meetName}各班參賽名單
          </h2>
        }
        rows={chunk(rosters, 2).map((pair) => (
      <div className="grid grid-cols-2 items-start gap-x-3">
        {pair.map((c) => (
          <table key={c.classCode} className="w-full table-fixed border-collapse text-[13px]" data-testid="class-roster">
            <colgroup>
              <col style={{ width: '21mm' }} />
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
                <th className={cn(head, 'text-[11.5px]')}>組道／編號</th>
              </tr>
            </thead>
            <tbody>
              {c.rows.map((r, i) => (
                <tr key={i} className="h-[6mm]">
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
        ))}
      />
    </div>
  );
}
