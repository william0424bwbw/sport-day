import { describe, expect, it } from 'vitest';
import { dailyMetric, formatCount, formatPercent, isWarn, lastDays, monthStart, monthlyMetric, r2Class, sumByDay, taipeiDate } from './usage';

// 2026-12-03 03:00 UTC = 台灣 11:00
const NOW = Date.UTC(2026, 11, 3, 3, 0);

describe('日期', () => {
  it('過去 7 天含今天，舊 → 新（UTC）', () => {
    expect(lastDays(NOW)).toEqual(['2026-11-27', '2026-11-28', '2026-11-29', '2026-11-30', '2026-12-01', '2026-12-02', '2026-12-03']);
  });
  it('月初', () => expect(monthStart(NOW)).toBe('2026-12-01'));
  it('台灣日期：UTC 16:00 以後是隔天', () => {
    expect(taipeiDate(Date.UTC(2026, 11, 3, 15, 59))).toBe('2026-12-03');
    expect(taipeiDate(Date.UTC(2026, 11, 3, 16, 0))).toBe('2026-12-04');
  });
});

describe('加總', () => {
  const days = ['2026-12-02', '2026-12-03'];
  const rows = [
    { date: '2026-12-03', mine: true, value: 100 },
    { date: '2026-12-03', mine: false, value: 50 },
    { date: '2026-12-02', mine: true, value: 7 },
    { date: '2026-11-01', mine: true, value: 999 },
  ];
  it('依日期加總、補 0、略過範圍外', () => {
    expect(sumByDay(rows, [...days, '2026-12-04'])).toEqual([
      { date: '2026-12-02', total: 7, mine: 7 },
      { date: '2026-12-03', total: 150, mine: 100 },
      { date: '2026-12-04', total: 0, mine: 0 },
    ]);
  });
  it('每日額度看最後一天', () => {
    const m = dailyMetric('d1Read', 'x', 1000, rows, days);
    expect([m.used, m.mine, m.period]).toEqual([150, 100, 'day']);
  });
  it('每月額度從月初累計（不含上個月）', () => {
    const m = monthlyMetric('r2ClassB', 'x', 1000, rows, days, '2026-12-01');
    expect([m.used, m.mine, m.period]).toEqual([157, 107, 'month']);
  });
});

describe('R2 分類', () => {
  it.each([
    ['GetObject', 'B'],
    ['HeadObject', 'B'],
    ['PutObject', 'A'],
    ['ListObjects', 'A'],
    ['DeleteObject', 'free'],
  ] as const)('%s → %s', (a, c) => expect(r2Class(a)).toBe(c));
});

describe('顯示', () => {
  it('70% 起變紅', () => {
    expect(isWarn({ used: 3_499_999, limit: 5_000_000 })).toBe(false);
    expect(isWarn({ used: 3_500_000, limit: 5_000_000 })).toBe(true);
  });
  it('數字', () => {
    expect(formatCount(9_999)).toBe('9,999');
    expect(formatCount(12_345)).toBe('1.2 萬');
    expect(formatCount(50_000)).toBe('5 萬');
    expect(formatCount(1_500_000)).toBe('150 萬');
  });
  it('百分比', () => {
    expect(formatPercent(0.004)).toBe('0.4%');
    expect(formatPercent(0)).toBe('0%');
    expect(formatPercent(0.00044)).toBe('<0.1%');
    expect(formatPercent(0.715)).toBe('72%');
  });
});
