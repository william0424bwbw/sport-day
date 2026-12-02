// 成績記錄表 → 預覽／列印的頁：徑賽橫式（同一性別一張、最多四組）、田賽直式（一個項目一張）。分頁見 shared/sheets.ts 的 recordPages。
import type { ReactNode } from 'react';
import { recordPages, type RecordSheet } from '@shared/sheets';
import { FieldRecordPage, TrackRecordPage } from './SheetViews';

/** 每一頁的內容，和每一頁是不是橫式（給 A4Preview 的 landscape） */
export function recordPageNodes(sheets: RecordSheet[]): { pages: ReactNode[]; landscape: boolean[] } {
  const list = recordPages(sheets);
  return {
    pages: list.map((p) =>
      p.kind === 'track' ? (
        <TrackRecordPage key={p.key} title={p.title} heading={p.heading} blocks={p.blocks} />
      ) : (
        <FieldRecordPage key={p.key} sheet={p.sheet} />
      ),
    ),
    landscape: list.map((p) => p.kind === 'track'),
  };
}
