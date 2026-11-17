// 自訂匯出（管理者）：選範本或自己勾欄位、選範圍與受眾，產生表格（Excel／列印／圖片共用同一份資料）。
// 純函式，可在 node 環境測試。
import { formatAudiences, hasAudience, type Audience } from '@shared/blocks';
import { eventsOfDay, matchesFilter } from '@shared/schedule';
import { formatRange } from '@shared/time';
import type { Day, ProjectData, ScheduleEvent } from '@shared/types';
import { venueNames } from '../../components/common/labels';
import { checkInText, helperText, validReferees } from '../exportData';

export const COLUMNS = [
  { id: 'date', label: '日期' },
  { id: 'time', label: '時間' },
  { id: 'checkIn', label: '檢錄' },
  { id: 'title', label: '項目' },
  { id: 'audience', label: '受眾' },
  { id: 'venues', label: '場地' },
  { id: 'referees', label: '裁判' },
  { id: 'equipment', label: '器材' },
  { id: 'volunteers', label: '志工' },
  { id: 'students', label: '公差' },
  { id: 'laneNote', label: '道次備註' },
] as const;

export type ColumnId = (typeof COLUMNS)[number]['id'];

export interface Preset {
  id: string;
  label: string;
  columns: ColumnId[];
  /** 只列出這個欄位有資料的項目（例如器材清單只列有器材的項目） */
  onlyWith?: ColumnId;
}

export const PRESETS: Preset[] = [
  { id: 'equipment', label: '器材清單', columns: ['date', 'time', 'title', 'venues', 'equipment'], onlyWith: 'equipment' },
  { id: 'equipmentSummary', label: '器材總表（依器材整理）', columns: [] },
  { id: 'volunteers', label: '志工表', columns: ['date', 'time', 'title', 'venues', 'volunteers'], onlyWith: 'volunteers' },
  { id: 'students', label: '公差表', columns: ['date', 'time', 'title', 'venues', 'students'], onlyWith: 'students' },
  { id: 'referees', label: '裁判分工表', columns: ['date', 'time', 'checkIn', 'title', 'venues', 'referees'], onlyWith: 'referees' },
  { id: 'custom', label: '自己選欄位', columns: ['date', 'time', 'title', 'audience', 'venues'] },
];

/** 某個欄位的文字（沒有資料時是空字串） */
export function cellText(id: ColumnId, ev: ScheduleEvent, day: Day, data: ProjectData, audiences: Audience[]): string {
  switch (id) {
    case 'date':
      return day.label;
    case 'time':
      return formatRange(ev.startMin, ev.endMin);
    case 'checkIn':
      return checkInText(ev) ?? '';
    case 'title':
      return ev.title || '未命名賽程';
    case 'audience':
      return hasAudience(ev) ? formatAudiences(ev.audienceIds, audiences) : '';
    case 'venues':
      return venueNames(ev, data.venues).join('、');
    case 'referees':
      return validReferees(ev)
        .map((r) => [(r.role || '').trim(), (r.name || '').trim()].filter(Boolean).join('：'))
        .join('；');
    case 'equipment':
      return (ev.equipment || []).join('、');
    case 'volunteers':
      return helperText('志工', ev.volunteerCount, ev.volunteerTask) ?? '';
    case 'students':
      return helperText('公差學生', ev.studentCount, ev.studentTask) ?? '';
    case 'laneNote':
      return ev.laneNote ?? '';
  }
}

export interface ExportOptions {
  columns: ColumnId[];
  onlyWith?: ColumnId | null;
  /** 只列某個受眾看得到的項目（null = 不限） */
  audienceId?: string | null;
}

export interface ExportTable {
  header: string[];
  rows: string[][];
}

/** 依比賽日順序、日內依時間排序，產生表格（欄位依 COLUMNS 的順序） */
export function buildTable(data: ProjectData, days: Day[], audiences: Audience[], opts: ExportOptions): ExportTable {
  const cols = COLUMNS.filter((c) => opts.columns.includes(c.id));
  const rows: string[][] = [];
  for (const day of days) {
    for (const ev of eventsOfDay(data.events, day.id)) {
      if (opts.audienceId && !matchesFilter(ev, { grade: opts.audienceId })) continue;
      if (opts.onlyWith && !cellText(opts.onlyWith, ev, day, data, audiences)) continue;
      rows.push(cols.map((c) => cellText(c.id, ev, day, data, audiences)));
    }
  }
  return { header: cols.map((c) => c.label), rows };
}

/** 器材總表：每天每種器材用在哪些項目（器材依第一次出現的順序） */
export function equipmentSummary(data: ProjectData, days: Day[], audienceId?: string | null): ExportTable {
  const rows: string[][] = [];
  for (const day of days) {
    const byItem = new Map<string, string[]>();
    for (const ev of eventsOfDay(data.events, day.id)) {
      if (audienceId && !matchesFilter(ev, { grade: audienceId })) continue;
      for (const item of ev.equipment || []) {
        const name = item.trim();
        if (!name) continue;
        const list = byItem.get(name) ?? [];
        list.push(`${formatRange(ev.startMin, ev.endMin)} ${ev.title || '未命名賽程'}`);
        byItem.set(name, list);
      }
    }
    for (const [item, uses] of byItem) rows.push([day.label, item, String(uses.length), uses.join('；')]);
  }
  return { header: ['日期', '器材', '用到幾項', '用在哪些項目'], rows };
}
