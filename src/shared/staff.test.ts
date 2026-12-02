import { describe, expect, it } from 'vitest';
import { refereeNames } from './refereeSchedule';
import { peopleOfDay } from './schedule';
import { staffSourceOptions, studentRows, syncStaff, teacherRows, withGroup } from './staff';
import type { ScheduleEvent } from './types';

const ev = (p: Partial<ScheduleEvent>): ScheduleEvent => ({
  id: 'e', dateId: 'd1', venueIds: [], startMin: 780, endMin: 820, checkInOffsetMin: 0, linkPrev: false,
  title: '', color: 'blue', referees: [], equipment: [], attachments: [], ...p,
});

const crew = [
  { role: '發令', name: '世乙' },
  { role: '接力區(一)', name: '韓宜臻(協助引導準備區)', group: 'student' as const },
  { role: '號碼衣整理', name: '許澤翔、許鈜瑋', group: 'student' as const },
];

describe('工作人員分組', () => {
  it('老師、學生分開；沒有 group 的舊資料都是老師', () => {
    const e = ev({ referees: [...crew, { role: '', name: '' }] });
    expect(teacherRows(e).map((r) => r.name)).toEqual(['世乙']);
    expect(studentRows(e).map((r) => r.role)).toEqual(['接力區(一)', '號碼衣整理']);
  });

  it('改組別：老師不寫 group', () => {
    expect(withGroup({ role: 'a', name: 'b', group: 'student' }, 'teacher')).toEqual({ role: 'a', name: 'b' });
    expect(withGroup({ role: 'a', name: 'b' }, 'student')).toEqual({ role: 'a', name: 'b', group: 'student' });
  });

  it('裁判名單只有老師；學生另外列；篩選晶片不列學生', () => {
    const events = [ev({ referees: crew })];
    expect(refereeNames(events)).toEqual(['世乙']);
    expect(refereeNames(events, 'student')).toEqual(expect.arrayContaining(['韓宜臻', '許澤翔', '許鈜瑋']));
    expect(peopleOfDay(events, 'd1')).toEqual(['世乙']);
  });
});

describe('分工沿用', () => {
  const src = ev({ id: 'g3', title: '三年級 大隊接力', referees: crew });
  const g4 = ev({ id: 'g4', title: '四年級 大隊接力', staffFrom: 'g3', referees: [{ role: '裁判人員', name: '同上' }] });

  it('沿用的賽程人員跟著來源；沒有變動時回傳同一個陣列', () => {
    const synced = syncStaff([src, g4]);
    expect(synced[1].referees).toEqual(crew);
    expect(syncStaff(synced)).toBe(synced);
  });

  it('來源被刪掉時保留最後一次的人員；不能沿用自己或已經沿用別人的賽程', () => {
    expect(syncStaff([g4])[0].referees).toEqual(g4.referees);
    const chain = ev({ id: 'g5', staffFrom: 'g4' });
    expect(syncStaff([src, g4, chain])[2].referees).toEqual([]);
    expect(staffSourceOptions([src, g4], 'g4').map((e) => e.id)).toEqual(['g3']);
  });
});
