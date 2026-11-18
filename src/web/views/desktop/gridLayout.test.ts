import { describe, expect, it } from 'vitest';
import type { ScheduleEvent, Venue } from '@shared/types';
import { ACTIVE_MAX_WIDTH, COLLAPSED_WIDTH, layoutColumnStyle, layoutMaxWidth, layoutTemplate, venueLayout } from './gridLayout';

const venues: Venue[] = ['A', 'B', 'C', 'D'].map((id) => ({ id, name: id }));
const ev = (id: string, venueIds: string[]) => ({ id, venueIds }) as ScheduleEvent;

describe('venueLayout', () => {
  it('沒有相關賽程的場地縮成細條，其他依賽程數分配寬度（5 筆以上才到 2 倍）', () => {
    const cols = venueLayout(venues, [ev('1', ['A']), ev('2', ['A']), ev('3', ['A']), ev('4', ['C'])]);
    expect(cols.map((c) => c.collapsed)).toEqual([false, true, false, true]);
    expect(cols[0].weight).toBe(1.5);
    expect(cols[2].weight).toBe(1);
    expect(layoutTemplate(cols)).toBe(`minmax(0, 1.5fr) ${COLLAPSED_WIDTH}px minmax(0, 1fr) ${COLLAPSED_WIDTH}px`);
    const many = venueLayout(venues, [1, 2, 3, 4, 5, 6].map((i) => ev(String(i), ['A'])));
    expect(many[0].weight).toBe(2);
  });

  it('手動展開的空場地不縮', () => {
    const cols = venueLayout(venues, [ev('1', ['A'])], new Set(['B']));
    expect(cols.map((c) => c.collapsed)).toEqual([false, false, true, true]);
  });

  it('全部場地都沒有相關賽程時，全部不縮', () => {
    expect(venueLayout(venues, []).every((c) => !c.collapsed && c.weight === 1)).toBe(true);
  });

  it('橫跨大部分場地的全場活動不讓每個場地都展開', () => {
    const cols = venueLayout(venues, [ev('1', ['A', 'B', 'C', 'D']), ev('2', ['A'])]);
    expect(cols.map((c) => c.collapsed)).toEqual([false, true, true, true]);
  });

  it('跨場地賽程每個場地各算一次', () => {
    const cols = venueLayout(venues, [ev('1', ['A', 'B'])]);
    expect(cols.map((c) => c.count)).toEqual([1, 1, 0, 0]);
  });
});

describe('layoutColumnStyle', () => {
  it('位置 = 前面細條寬 + 比重比例，寬度涵蓋跨越的欄位', () => {
    const cols = venueLayout(venues, [ev('1', ['A']), ev('2', ['C'])]); // A、C 各 1，B、D 細條
    expect(layoutColumnStyle(cols, 2, 1)).toEqual({
      left: `calc(${COLLAPSED_WIDTH}px + (100% - ${COLLAPSED_WIDTH * 2}px) * 0.500000 + 5px)`,
      width: `calc(0px + (100% - ${COLLAPSED_WIDTH * 2}px) * 0.500000 - 10px)`,
    });
    // 從 A 跨到 C：包含中間的細條 B
    expect(layoutColumnStyle(cols, 0, 3).width).toBe(`calc(${COLLAPSED_WIDTH}px + (100% - ${COLLAPSED_WIDTH * 2}px) * 1.000000 - 10px)`);
  });
});

describe('layoutMaxWidth', () => {
  it('只有少數場地有賽程時，格狀表有最大寬度（不撐滿畫面）', () => {
    const cols = venueLayout(venues, [ev('1', ['B'])]);
    expect(layoutMaxWidth(cols)).toBe(ACTIVE_MAX_WIDTH + COLLAPSED_WIDTH * 3);
  });
});
