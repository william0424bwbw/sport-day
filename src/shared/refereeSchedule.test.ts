import { describe, expect, it } from 'vitest';
import { parseRefereeNames, refereeDuties, refereeNames, refereeSchedule } from './refereeSchedule';
import type { Day, ScheduleEvent } from './types';

const ev = (
  id: string,
  dateId: string,
  startMin: number,
  referees: ScheduleEvent['referees'],
): ScheduleEvent => ({
  id,
  dateId,
  venueIds: [],
  startMin,
  endMin: startMin + 30,
  checkInOffsetMin: 0,
  linkPrev: false,
  title: id,
  color: '',
  referees,
  equipment: [],
  attachments: [],
});

describe('parseRefereeNames', () => {
  it('一格寫好幾個人：斜線、頓號、空白都拆開', () => {
    expect(parseRefereeNames('甲甲/乙乙').map((p) => p.name)).toEqual(['甲甲', '乙乙']);
    expect(parseRefereeNames('甲甲、乙乙、丙丙').map((p) => p.name)).toEqual(['甲甲', '乙乙', '丙丙']);
    expect(parseRefereeNames('  甲甲  ').map((p) => p.name)).toEqual(['甲甲']);
  });
  it('括號是註記；人數註記 x2 略過；一個字的不算', () => {
    expect(parseRefereeNames('甲甲(確認道次與紀錄)')).toEqual([{ name: '甲甲', note: '確認道次與紀錄' }]);
    expect(parseRefereeNames('甲甲（輪替）、乙乙')).toEqual([
      { name: '甲甲', note: '輪替' },
      { name: '乙乙', note: '' },
    ]);
    expect(parseRefereeNames('獎狀組 x2').map((p) => p.name)).toEqual(['獎狀組']);
    expect(parseRefereeNames('王')).toEqual([]);
    expect(parseRefereeNames(undefined)).toEqual([]);
  });
  it('括號裡的頓號不拆', () => {
    expect(parseRefereeNames('甲甲（發令、計時）')).toEqual([{ name: '甲甲', note: '發令、計時' }]);
  });
});

describe('refereeSchedule', () => {
  const days: Day[] = [
    { id: 'd1', label: '11/27', category: '會前賽' } as Day,
    { id: 'd2', label: '12/5', category: '正式賽' } as Day,
  ];
  const events = [
    ev('60M', 'd1', 480, [
      { role: '終點', name: '甲甲/乙乙' },
      { role: '發令', name: '丙丙' },
    ]),
    ev('跳遠', 'd1', 540, [{ role: '丈量', name: '乙乙(確認道次與紀錄)' }]),
    ev('接力', 'd2', 600, [
      { role: '終點', name: '乙乙' },
      { role: '檢查', name: '乙乙' },
    ]),
    ev('沒裁判', 'd2', 660, []),
  ];

  it('列出所有裁判（不重複）', () => {
    expect(refereeNames(events).sort()).toEqual(['丙丙', '乙乙', '甲甲'].sort());
  });

  it('只列這位裁判負責的項目，標出職務', () => {
    const groups = refereeSchedule(days, events, '乙乙', '全部');
    expect(groups.map((g) => g.events.map((e) => e.id))).toEqual([['60M', '跳遠'], ['接力']]);
    expect(refereeDuties(events[1], '乙乙')).toEqual(['丈量（確認道次與紀錄）']);
    expect(refereeDuties(events[2], '乙乙')).toEqual(['終點', '檢查']);
    expect(refereeSchedule(days, events, '丙丙', '全部').map((g) => g.day.id)).toEqual(['d1']);
  });

  it('依範圍篩選；名字要完全相同', () => {
    expect(refereeSchedule(days, events, '乙乙', '正式賽').map((g) => g.day.id)).toEqual(['d2']);
    expect(refereeSchedule(days, events, '乙', '全部')).toEqual([]);
  });
});
