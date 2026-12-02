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

  it('器材總表：每天每種器材用在哪些項目（都不分位置時位置明細空白）', () => {
    const t = equipmentSummary(data, data.dates);
    expect(t.header).toEqual(['日期', '器材', '合計（處）', '位置明細', '用在哪些項目']);
    expect(t.rows).toEqual([
      ['12/14 (一)', '碼表', '2', '', '08:00–08:20 跳遠\n09:00–09:30 60M'],
      ['12/14 (一)', '起跑架', '1', '', '09:00–09:30 60M'],
    ]);
  });

  it('器材總表：同一器材跨位置合計，附位置明細', () => {
    const located: ProjectData = {
      ...data,
      events: [
        ev({ id: 'a', title: '60M', startMin: 540, endMin: 570, equipment: ['發令：發令槍', '發令：旗子', '起點：起跑架', '終點：旗子', '終點：碼錶×3'] }),
        ev({ id: 'b', title: '100M', startMin: 600, endMin: 630, equipment: ['發令：旗子', '旗子'] }),
      ],
    };
    expect(equipmentSummary(located, located.dates).rows).toEqual([
      ['12/14 (一)', '發令槍', '1', '發令 1', '09:00–09:30 60M（發令）'],
      ['12/14 (一)', '旗子', '4', '不分位置 1\n發令 2\n終點 1', '09:00–09:30 60M（發令、終點）\n10:00–10:30 100M（不分位置、發令）'],
      ['12/14 (一)', '起跑架', '1', '起點 1', '09:00–09:30 60M（起點）'],
      ['12/14 (一)', '碼錶×3', '1', '終點 1', '09:00–09:30 60M（終點）'],
    ]);
    // 器材清單也依位置分組
    expect(buildTable(located, located.dates, DEFAULT_AUDIENCES, preset('equipment')).rows[0][4])
      .toBe('發令：發令槍、旗子\n起點：起跑架\n終點：旗子、碼錶×3');
  });
});
