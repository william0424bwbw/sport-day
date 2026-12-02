import { describe, expect, it } from 'vitest';
import { fitScale, resizeColumns, toPercents } from './sheetLayout';

describe('版面微調', () => {
  it('拖拉欄寬：只動這欄和右邊那欄，總和不變，不會小於最小寬度', () => {
    expect(resizeColumns([20, 30, 50], 0, 10)).toEqual([30, 20, 50]);
    expect(resizeColumns([20, 30, 50], 1, -100)).toEqual([20, 4, 76]);
    expect(resizeColumns([20, 30, 50], 1, 100)).toEqual([20, 76, 4]);
    // 最後一欄沒有右邊線
    expect(resizeColumns([20, 30, 50], 2, 10)).toEqual([20, 30, 50]);
  });

  it('量到的寬度換成百分比', () => {
    expect(toPercents([100, 100, 200])).toEqual([25, 25, 50]);
    expect(toPercents([0, 0])).toEqual([50, 50]);
  });

  it('縮成一頁：放得下就不縮；太高時縮到放得下（變寬後折行變少）', () => {
    expect(fitScale(() => 500, 700, 1000)).toEqual({ scale: 1, height: 500 });
    // 內容面積固定：寬度變大、高度等比例變小
    const r = fitScale((w) => 2_000_000 / w, 700, 1000);
    expect(r.height * r.scale).toBeLessThanOrEqual(1000);
    expect(r.scale).toBeLessThan(1);
    expect(r.scale).toBeGreaterThan(0.3);
  });
});
