import { describe, expect, it } from 'vitest';
import { DEFAULT_AUDIENCES } from '@shared/blocks';
import type { ProjectData, ScheduleEvent } from '@shared/types';
import { buildTable, equipmentSummary, PRESETS } from './customExport';

const ev = (p: Partial<ScheduleEvent>): ScheduleEvent =>
  ({ dateId: 'd1', venueIds: ['A'], startMin: 480, endMin: 510, checkInOffsetMin: 0, linkPrev: false, color: 'blue',
    referees: [], equipment: [], attachments: [], title: '', ...p }) as ScheduleEvent;

const data: ProjectData = {
  venues: [{ id: 'A', name: 'A 跑道區' }],
  dates: [{ id: 'd1', label: '12/14 (一)' }, { id: 'd2', label: '12/19 (六)' }],
  events: [
    ev({ id: 'e1', title: '60M', startMin: 540, endMin: 570, equipment: ['起跑架', '碼表'], audienceIds: ['五年級'], volunteerCount: 2, volunteerTask: '計時' }),
    ev({ id: 'e2', title: '跳遠', startMin: 480, endMin: 500, equipment: ['碼表'], audienceIds: ['一年級'], studentCount: 4 }),
    ev({ id: 'e3', title: '預演', dateId: 'd2', referees: [{ role: '發令', name: '王' }], audienceIds: ['全校'] }),
  ],
};
const preset = (id: string) => PRESETS.find((p) => p.id === id)!;

describe('自訂匯出', () => {
  it('器材清單：只列有器材的項目，依時間排序', () => {
    const t = buildTable(data, data.dates, DEFAULT_AUDIENCES, preset('equipment'));
    expect(t.header).toEqual(['日期', '時間', '項目', '場地', '器材']);
    expect(t.rows.map((r) => r[2])).toEqual(['跳遠', '60M']);
    expect(t.rows[1][4]).toBe('起跑架、碼表');
  });

  it('志工表、公差表、裁判表只列有資料的項目', () => {
    expect(buildTable(data, data.dates, DEFAULT_AUDIENCES, preset('volunteers')).rows).toEqual([
      ['12/14 (一)', '09:00–09:30', '60M', 'A 跑道區', '志工 ×2（計時）'],
    ]);
    expect(buildTable(data, data.dates, DEFAULT_AUDIENCES, preset('students')).rows.map((r) => r[2])).toEqual(['跳遠']);
    expect(buildTable(data, data.dates, DEFAULT_AUDIENCES, preset('referees')).rows[0]).toContain('發令：王');
  });

  it('受眾篩選：全校的項目每個年級都列出', () => {
    const t = buildTable(data, data.dates, DEFAULT_AUDIENCES, { columns: ['title', 'audience'], audienceId: '五年級' });
    expect(t.rows).toEqual([['60M', '五年級'], ['預演', '全校 / 親師']]);
  });

  it('器材總表：每天每種器材用在哪些項目', () => {
    const t = equipmentSummary(data, data.dates);
    expect(t.rows).toEqual([
      ['12/14 (一)', '碼表', '2', '08:00–08:20 跳遠；09:00–09:30 60M'],
      ['12/14 (一)', '起跑架', '1', '09:00–09:30 60M'],
    ]);
  });
});
