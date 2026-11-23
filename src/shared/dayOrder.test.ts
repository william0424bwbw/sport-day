import { describe, expect, it } from 'vitest';
import {
  groupByCategory,
  insertDayByDate,
  moveCategory,
  moveDayBy,
  moveDayTo,
  orderDays,
  sameDayOrder,
  setDayCategory,
  sortDaysByDate,
} from './dayOrder';

type D = { id: string; label: string; category?: string };
const now = new Date(2026, 10, 23);
const ids = (list: D[]) => list.map((d) => d.id);
const day = (id: string, label: string, category?: string): D => ({ id, label, category });

// 使用者回報的情況：會前賽 12/14、12/18，正式賽 12/19
const base: D[] = [
  day('a', '12/14 (一) 立定跳遠', '會前賽'),
  day('b', '12/18 (五) 大隊接力預賽', '會前賽'),
  day('c', '12/19 (六) 運動會正式賽', '運動會正式賽'),
];

describe('groupByCategory', () => {
  it('固定分類在前、未分類最後、空的固定分類保留', () => {
    const groups = groupByCategory([
      { id: '1', category: '運動會正式賽' },
      { id: '2' },
      { id: '3', category: '其他' },
    ]);
    expect(groups.map((g) => g.category)).toEqual(['會前賽', '運動會正式賽', '其他', '未分類']);
    expect(groups[0].items).toEqual([]);
  });

  it('分類順序依第一次出現（正式賽排在前面就先顯示正式賽）', () => {
    const groups = groupByCategory([base[2], base[0], base[1]]);
    expect(groups.map((g) => g.category)).toEqual(['運動會正式賽', '會前賽']);
  });

  it('orderDays：同分類排在一起', () => {
    expect(ids(orderDays([base[0], base[2], base[1]]))).toEqual(['a', 'b', 'c']);
  });
});

describe('insertDayByDate', () => {
  it('12/15 會前賽排在 12/14 和 12/18 之間（不是加在最後）', () => {
    const next = insertDayByDate(base, day('n', '12/15 (二) 跳繩', '會前賽'), now);
    expect(ids(next)).toEqual(['a', 'n', 'b', 'c']);
  });

  it('12/15 放在正式賽：排在正式賽分類裡、12/19 前面', () => {
    const next = insertDayByDate(base, day('n', '12/15 (二) 跳繩', '運動會正式賽'), now);
    expect(ids(next)).toEqual(['a', 'b', 'n', 'c']);
  });

  it('看不出日期的放在該分類最後；新分類放在未分類前面', () => {
    expect(ids(insertDayByDate(base, day('n', '雨備日', '會前賽'), now))).toEqual(['a', 'b', 'n', 'c']);
    const withNone = [...base, day('x', '其他')];
    expect(ids(insertDayByDate(withNone, day('n', '12/20 補賽', '補賽'), now))).toEqual(['a', 'b', 'c', 'n', 'x']);
  });

  it('比分類裡所有日期都早 → 放在最前面；舊資料沒排好時一起整理成同分類相連', () => {
    const messy = [base[0], base[2], base[1]];
    expect(ids(insertDayByDate(messy, day('n', '12/10 練習', '會前賽'), now))).toEqual(['n', 'a', 'b', 'c']);
  });
});

describe('sortDaysByDate', () => {
  it('分類裡依日期排，看不出日期的維持原順序放最後；分類依最早日期排', () => {
    const list = [
      day('c', '12/19 正式賽', '運動會正式賽'),
      day('u1', '雨備 A', '會前賽'),
      day('b', '12/18', '會前賽'),
      day('u2', '雨備 B', '會前賽'),
      day('a', '12/14', '會前賽'),
      day('x', '沒有分類'),
    ];
    expect(ids(sortDaysByDate(list, now))).toEqual(['a', 'b', 'u1', 'u2', 'c', 'x']);
  });

  it('跨年也正確（12 月在 1 月前面）', () => {
    const list = [day('j', '1/3 補賽', '會前賽'), day('d', '12/28 預賽', '會前賽')];
    expect(ids(sortDaysByDate(list, now))).toEqual(['d', 'j']);
  });
});

describe('移動', () => {
  it('moveDayBy：同分類上下移，到邊界不動', () => {
    expect(ids(moveDayBy(base, 'b', -1))).toEqual(['b', 'a', 'c']);
    expect(moveDayBy(base, 'a', -1)).toBe(base);
    expect(moveDayBy(base, 'b', 1)).toBe(base);
    expect(moveDayBy(base, 'zz', 1)).toBe(base);
  });

  it('moveDayTo：同分類換位置、拖到別的分類會改分類', () => {
    expect(ids(moveDayTo(base, 'a', '會前賽', 1))).toEqual(['b', 'a', 'c']);
    const next = moveDayTo(base, 'c', '會前賽', 1);
    expect(ids(next)).toEqual(['a', 'c', 'b']);
    expect(next.find((d) => d.id === 'c')?.category).toBe('會前賽');
    // 運動會正式賽沒有比賽日了，畫面上仍保留空分類
    expect(groupByCategory(next).map((g) => g.category)).toEqual(['會前賽', '運動會正式賽']);
    // 拖到空的分類
    const back = moveDayTo(next, 'b', '運動會正式賽', 0);
    expect(ids(back)).toEqual(['a', 'c', 'b']);
    expect(back.find((d) => d.id === 'b')?.category).toBe('運動會正式賽');
    // 原本的物件不會被改到
    expect(base[2].category).toBe('運動會正式賽');
  });

  it('moveDayTo：同分類的比賽日沒排在一起時，移走分類的第一天，分類順序不變', () => {
    // 舊資料常見：會前賽、正式賽、會前賽（同分類沒排在一起）
    const mixed = [day('d1', '12/14 (一)', '會前賽'), day('d2', '12/19 (六)', '運動會正式賽'), day('d3', '12/18 (五)', '會前賽')];
    const next = moveDayTo(mixed, 'd1', '會前賽', 1);
    expect(ids(next)).toEqual(['d3', 'd1', 'd2']);
    expect(groupByCategory(next).map((g) => g.category)).toEqual(['會前賽', '運動會正式賽']);
  });

  it('setDayCategory：改分類後依日期排進新分類', () => {
    const list = [...base, day('n', '12/15 跳繩', '運動會正式賽')];
    const next = setDayCategory(list, 'n', '會前賽', now);
    expect(ids(next)).toEqual(['a', 'n', 'b', 'c']);
    expect(next.find((d) => d.id === 'n')?.category).toBe('會前賽');
  });

  it('moveCategory：分類整段移動，未分類固定最後', () => {
    const list = [...base, day('x', '沒有分類')];
    expect(ids(moveCategory(list, '運動會正式賽', -1))).toEqual(['c', 'a', 'b', 'x']);
    expect(moveCategory(list, '運動會正式賽', 1)).toBe(list);
    expect(moveCategory(list, '未分類', -1)).toBe(list);
  });

  it('sameDayOrder：順序或分類不同就算不同', () => {
    expect(sameDayOrder(base, base.slice())).toBe(true);
    expect(sameDayOrder(base, moveDayBy(base, 'b', -1))).toBe(false);
    expect(sameDayOrder(base, base.map((d) => (d.id === 'a' ? { ...d, category: '其他' } : d)))).toBe(false);
  });
});
