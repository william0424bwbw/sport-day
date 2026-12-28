// 獎狀套印 Excel 的樣式（照學校舊檔：標題淺黃、欄名灰褐、每個年級＋性別換一個底色、破大會紀錄紅字；
// 冠亞季殿表欄名淺藍、隔列黃底、標楷體）。內容見 shared/awardMerge.ts。
import type { AwardMergeSheet } from '@shared/awardMerge';
import { buildXlsx, colName, type XSheet, type XStyle } from './xlsx';

/** 名單表每一塊輪流的底色（淺粉、玫瑰、淺綠、淺藍） */
export const BAND_FILLS = ['F2DCDB', 'DA9694', 'D8E4BC', 'B7DEE8'];
const TITLE_FILL = 'FFF2CC';
const HEADER_FILL = 'DDD9C4';
const PODIUM_HEAD_FILL = 'DAEEF3';
const PODIUM_ALT_FILL = 'FFFF00';
const RECORD_NOTE_FILL = 'D8E4BC';

const LIST_FONT = '微軟正黑體';
const SERIF_FONT = '標楷體';

/** Word 合併列印選的範圍名稱：名單_立定跳遠 */
export const rangeNameOf = (sheetName: string) => `名單_${sheetName}`.replace(/[^\p{L}\p{N}_]/gu, '_');

function listSheet(s: AwardMergeSheet): XSheet {
  const base: XStyle = { font: LIST_FONT, size: 14, border: true };
  const n = s.header.length;
  return {
    name: s.name,
    cols: [13, 13, 11, 6, 7, 15, 10, 7, 13],
    rows: [
      { cells: [{ v: s.title, style: { font: LIST_FONT, size: 18, border: true, fill: TITLE_FILL } }, ...Array.from({ length: n - 1 }, () => ({ v: '', style: { border: true, fill: TITLE_FILL } }))], height: 36 },
      { cells: s.header.map((v) => ({ v, style: { ...base, fill: HEADER_FILL } })), height: 24 },
      ...s.rows.map((r) => ({
        cells: r.cells.map((v, i) => ({
          v,
          style: { ...base, fill: BAND_FILLS[r.band % BAND_FILLS.length], ...(i === n - 1 && r.record ? { color: 'FF0000' } : {}) },
        })),
        height: 22,
      })),
    ],
    merges: [`A1:${colName(n - 1)}1`],
    definedName: { name: rangeNameOf(s.name), ref: `A2:${colName(n - 1)}${s.rows.length + 2}` },
  };
}

function podiumSheet(s: AwardMergeSheet): XSheet {
  const base: XStyle = { font: SERIF_FONT, size: 14, border: true, wrap: true };
  const n = s.header.length;
  return {
    name: s.name,
    cols: [13, 12, 12, 12, 12],
    rows: [
      { cells: [{ v: s.title, style: { font: SERIF_FONT, size: 14, border: true } }, ...Array.from({ length: n - 1 }, () => ({ v: '', style: { border: true } }))], height: 40 },
      { cells: s.header.map((v) => ({ v, style: { ...base, fill: PODIUM_HEAD_FILL } })), height: 30 },
      ...s.rows.map((r) => ({ cells: r.cells.map((v) => ({ v, style: { ...base, ...(r.band % 2 ? { fill: PODIUM_ALT_FILL } : {}) } })), height: 34 })),
    ],
    merges: [`A1:${colName(n - 1)}1`],
  };
}

/** 沒有標題列：第 1 列欄名，Word 合併列印直接選工作表就好 */
function plainSheet(s: AwardMergeSheet): XSheet {
  const base: XStyle = { font: LIST_FONT, size: 14, border: true };
  return {
    name: s.name,
    cols: [16, 13, 17, 10],
    rows: [
      { cells: s.header.map((v) => ({ v, style: { ...base, fill: HEADER_FILL } })), height: 24 },
      ...s.rows.map((r) => ({ cells: r.cells.map((v) => ({ v, style: { ...base, fill: BAND_FILLS[r.band % BAND_FILLS.length] } })), height: 22 })),
    ],
  };
}

function recordsSheet(s: AwardMergeSheet): XSheet {
  const base: XStyle = { font: SERIF_FONT, size: 14, border: true, wrap: true };
  const n = s.header.length;
  return {
    name: s.name,
    cols: [14, 13, 11, 6, 14, 22, 20],
    rows: [
      { cells: [{ v: s.title, style: { font: LIST_FONT, size: 16, border: true, fill: TITLE_FILL } }, ...Array.from({ length: n - 1 }, () => ({ v: '', style: { border: true, fill: TITLE_FILL } }))], height: 32 },
      { cells: s.header.map((v) => ({ v, style: { ...base, bold: true, fill: HEADER_FILL } })), height: 24 },
      ...s.rows.map((r) => ({
        cells: r.cells.map((v, i) => ({ v, style: { ...base, ...(i === n - 1 ? { bold: true, fill: RECORD_NOTE_FILL } : {}) } })),
        height: 44,
      })),
    ],
    merges: [`A1:${colName(n - 1)}1`],
    definedName: { name: rangeNameOf(s.name), ref: `A2:${colName(n - 1)}${s.rows.length + 2}` },
  };
}

export function awardWorkbookSheets(sheets: AwardMergeSheet[]): XSheet[] {
  return sheets.map((s) => (s.kind === 'list' ? listSheet(s) : s.kind === 'podium' ? podiumSheet(s) : s.kind === 'plain' ? plainSheet(s) : recordsSheet(s)));
}

export const buildAwardWorkbook = (sheets: AwardMergeSheet[]) => buildXlsx(awardWorkbookSheets(sheets));
