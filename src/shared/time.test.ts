import { describe, expect, it } from 'vitest';
import { clampToDay, formatClock, formatDateWeekday, formatRange, minToTime, snapToStep, timeOptions, timeToMin } from './time';

describe('time', () => {
  it('分鐘與 HH:MM 互轉', () => {
    expect(minToTime(540)).toBe('09:00');
    expect(minToTime(605)).toBe('10:05');
    expect(timeToMin('09:00')).toBe(540);
    expect(timeToMin('7:30')).toBe(450);
    expect(timeToMin('25:00')).toBeNull();
    expect(timeToMin('abc')).toBeNull();
  });
  it('時間範圍與網格', () => {
    expect(formatRange(540, 610)).toBe('09:00–10:10');
    expect(snapToStep(544)).toBe(540);
    expect(snapToStep(546)).toBe(550);
    expect(clampToDay(300)).toBe(420);
    expect(clampToDay(1100)).toBe(1020);
    const opts = timeOptions();
    expect(opts[0]).toEqual({ value: 420, label: '07:00' });
    expect(opts.at(-1)).toEqual({ value: 1020, label: '17:00' });
  });
});

describe('數位時鐘', () => {
  it('HH:MM:SS 補零、24 小時制', () => {
    expect(formatClock(new Date(2026, 11, 14, 9, 5, 7))).toBe('09:05:07');
    expect(formatClock(new Date(2026, 11, 14, 14, 35, 8))).toBe('14:35:08');
  });
  it('日期與星期', () => {
    expect(formatDateWeekday(new Date(2026, 11, 14))).toBe('12/14（一）');
    expect(formatDateWeekday(new Date(2026, 11, 20))).toBe('12/20（日）');
  });
});
