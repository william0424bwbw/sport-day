import { describe, expect, it } from 'vitest';
import { dayDateOf, dayRelation, daysUntil, defaultDayId, homeViewOf, isMeetDay, nowMinForDay, startOnGrade } from './meetDate';

const DAYS = [
  { id: '12-14', label: '12/14 (一) 立定跳遠' },
  { id: '12-16', label: '12/16 (三) 壘球擲遠' },
  { id: '12-19', label: '12/19 (六) 運動會正式賽' },
];
const at = (y: number, m: number, d: number, h = 9) => new Date(y, m - 1, d, h, 0);

describe('dayDateOf', () => {
  it('從 id「12-14」推出日期，年份取最近的', () => {
    expect(dayDateOf(DAYS[0], at(2026, 11, 20))).toEqual(new Date(2026, 11, 14));
  });
  it('跨年：1 月看 12 月的比賽日是去年', () => {
    expect(dayDateOf(DAYS[0], at(2027, 1, 5))).toEqual(new Date(2026, 11, 14));
  });
  it('跨年：12 月看 1 月的比賽日是明年', () => {
    expect(dayDateOf({ id: 'd1', label: '1/8 (五) 預賽' }, at(2026, 12, 20))).toEqual(new Date(2027, 0, 8));
  });
  it('id 看不出來時看名稱', () => {
    expect(dayDateOf({ id: 'day-1', label: '會前賽 12/16 壘球' }, at(2026, 11, 20))).toEqual(new Date(2026, 11, 16));
  });
  it('明確的 date 欄位優先', () => {
    expect(dayDateOf({ id: '12-14', date: '2025-12-14' }, at(2026, 11, 20))).toEqual(new Date(2025, 11, 14));
  });
  it('看不出日期 → null', () => {
    expect(dayDateOf({ id: 'd1', label: '第一天' }, at(2026, 11, 20))).toBeNull();
    expect(dayDateOf({ id: '13-40', label: '' }, at(2026, 11, 20))).toBeNull();
  });
});

describe('dayRelation / daysUntil', () => {
  it('還沒到、今天、已經過了', () => {
    expect(dayRelation(DAYS[0], at(2026, 11, 20))).toBe('future');
    expect(dayRelation(DAYS[0], at(2026, 12, 14, 23))).toBe('today');
    expect(dayRelation(DAYS[0], at(2026, 12, 15, 0))).toBe('past');
    expect(dayRelation({ id: 'x', label: '第一天' }, at(2026, 12, 14))).toBe('unknown');
  });
  it('距離今天幾天', () => {
    expect(daysUntil(DAYS[0], at(2026, 11, 20))).toBe(24);
    expect(daysUntil(DAYS[2], at(2026, 12, 19, 7))).toBe(0);
  });
});

describe('defaultDayId', () => {
  it('今天是比賽日 → 今天', () => expect(defaultDayId(DAYS, at(2026, 12, 16))).toBe('12-16'));
  it('不是比賽日 → 下一個比賽日', () => {
    expect(defaultDayId(DAYS, at(2026, 11, 20))).toBe('12-14');
    expect(defaultDayId(DAYS, at(2026, 12, 17))).toBe('12-19');
  });
  it('都過了 → 最後一天', () => expect(defaultDayId(DAYS, at(2026, 12, 25))).toBe('12-19'));
  it('看不出日期 → null', () => expect(defaultDayId([{ id: 'a', label: '第一天' }], at(2026, 12, 25))).toBeNull());
});

describe('nowMinForDay', () => {
  it('過去全部結束、未來全部未開始、今天用現在時間', () => {
    expect(nowMinForDay('past', 600)).toBe(Number.POSITIVE_INFINITY);
    expect(nowMinForDay('future', 600)).toBe(Number.NEGATIVE_INFINITY);
    expect(nowMinForDay('today', 600)).toBe(600);
    expect(nowMinForDay('unknown', 600)).toBe(600);
  });
});

describe('首頁先顯示哪一頁', () => {
  it('預設自動', () => {
    expect(homeViewOf(undefined)).toBe('auto');
    expect(homeViewOf({ homeView: 'grade' })).toBe('grade');
    expect(homeViewOf({ homeView: 'x' })).toBe('auto');
  });
  it('自動：比賽日當天今日，其他日子年級', () => {
    expect(isMeetDay(DAYS, at(2026, 12, 14))).toBe(true);
    expect(startOnGrade('auto', DAYS, at(2026, 12, 14))).toBe(false);
    expect(startOnGrade('auto', DAYS, at(2026, 11, 20))).toBe(true);
  });
  it('比賽日都看不出日期時維持今日', () => {
    expect(startOnGrade('auto', [{ id: 'a', label: '第一天' }], at(2026, 11, 20))).toBe(false);
  });
  it('一律', () => {
    expect(startOnGrade('grade', DAYS, at(2026, 12, 14))).toBe(true);
    expect(startOnGrade('today', DAYS, at(2026, 11, 20))).toBe(false);
  });
});
