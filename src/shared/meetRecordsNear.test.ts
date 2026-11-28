import { describe, expect, it } from 'vitest';
import { closeRaceKeys, nearRecord, recordNearOf } from './meetRecords';

describe('接近紀錄、激戰', () => {
  it('徑賽：60M 紀錄 8.50，8.58 逼近、8.75 接近、8.80 不標；破紀錄不算接近', () => {
    const rec = { mark: '8.50' };
    expect(nearRecord('60M', '8.58', rec)).toBe('tight');
    expect(nearRecord('60M', '8.75', rec)).toBe('near');
    expect(nearRecord('60M', '8.80', rec)).toBeNull();
    expect(nearRecord('60M', '8.40', rec)).toBeNull();
    expect(nearRecord('60M', '8.50', rec)).toBeNull();
  });
  it('田賽：跳遠紀錄 4.00，3.96 逼近、3.88 接近', () => {
    expect(nearRecord('跳遠', '3.96', { mark: '4.00' })).toBe('tight');
    expect(nearRecord('跳遠', '3.88', { mark: '4.00' })).toBe('near');
    expect(nearRecord('跳遠', '3.80', { mark: '4.00' })).toBeNull();
  });
  it('標準可以改；設定不對用預設', () => {
    expect(nearRecord('60M', '8.75', { mark: '8.50' }, { tight: 1, near: 2 })).toBeNull();
    expect(recordNearOf({ recordNear: { tight: 5, near: 2 } } as never)).toEqual({ tight: 1, near: 3 });
    expect(recordNearOf({ recordNear: { tight: 2, near: 5 } } as never)).toEqual({ tight: 2, near: 5 });
  });
  it('激戰：相鄰名次差 0.1 秒內（不限前三）', () => {
    const rows = [
      { key: 'a', mark: '8.10', place: 1 },
      { key: 'b', mark: '8.50', place: 2 },
      { key: 'c', mark: '8.58', place: 3 },
      { key: 'd', mark: '9.00', place: 4 },
      { key: 'e', mark: '9.05', place: 5 },
      { key: 'f', mark: '', place: null },
    ];
    expect([...closeRaceKeys('60M', rows)].sort()).toEqual(['b', 'c', 'd', 'e']);
    expect([...closeRaceKeys('跳遠', [{ key: 'x', mark: '3.50', place: 1 }, { key: 'y', mark: '3.46', place: 2 }])].sort()).toEqual(['x', 'y']);
  });
});
