import { describe, expect, it } from 'vitest';
import { ALL_AUDIENCE, ALL_RANGE, gradeSchedule, rangeOptions } from './gradeSchedule';
import type { Day, ScheduleEvent } from './types';

const days: Day[] = [
  { id: 'd1', label: '12/10 (二)', category: '會前賽' },
  { id: 'd2', label: '12/11 (三)', category: '會前賽' },
  { id: 'd3', label: '12/19 (六)', category: '運動會正式賽' },
];

const ev = (id: string, dateId: string, startMin: number, audienceIds?: string[]): ScheduleEvent =>
  ({ id, dateId, startMin, endMin: startMin + 30, title: id, venueIds: ['A'], audienceIds }) as ScheduleEvent;

const events = [
  ev('五年級跳遠', 'd1', 600, ['五年級']),
  ev('60M 預賽', 'd1', 510, ['三年級', '四年級', '五年級', '六年級']),
  ev('一年級接力', 'd2', 540, ['一年級']),
  ev('預演', 'd3', 470, ['全校']),
  ev('沒指定', 'd3', 500, []),
];

describe('gradeSchedule', () => {
  it('依日期分組、日內依時間排序；全校與沒指定的賽程每個年級都看得到', () => {
    const r = gradeSchedule(days, events, '五年級', ALL_RANGE);
    expect(r.map((g) => g.day.id)).toEqual(['d1', 'd3']);
    expect(r[0].events.map((e) => e.id)).toEqual(['60M 預賽', '五年級跳遠']);
    expect(r[1].events.map((e) => e.id)).toEqual(['預演', '沒指定']);
  });

  it('全部項目：不分受眾列出所有賽程', () => {
    const r = gradeSchedule(days, events, ALL_AUDIENCE, ALL_RANGE);
    expect(r.map((g) => g.day.id)).toEqual(['d1', 'd2', 'd3']);
    expect(r.flatMap((g) => g.events)).toHaveLength(events.length);
    expect(gradeSchedule(days, events, ALL_AUDIENCE, '運動會正式賽').flatMap((g) => g.events.map((e) => e.id))).toEqual(['預演', '沒指定']);
  });

  it('範圍只列出該分類的比賽日', () => {
    expect(gradeSchedule(days, events, '一年級', '會前賽').map((g) => g.day.id)).toEqual(['d2']);
    expect(gradeSchedule(days, events, '一年級', '運動會正式賽').map((g) => g.day.id)).toEqual(['d3']);
  });

  it('範圍選項：全部 + 出現過的分類', () => {
    expect(rangeOptions(days)).toEqual([ALL_RANGE, '會前賽', '運動會正式賽']);
    expect(rangeOptions([{ id: 'x', label: 'x' }])).toEqual([ALL_RANGE]);
  });
});
