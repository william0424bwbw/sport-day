import { describe, expect, it } from 'vitest';
import { checkInCopiesOf, toggleCheckInCopy } from './checkInCopies';

describe('檢錄名單要給誰', () => {
  it('依固定順序；不認得的略過；沒有欄位 = 空陣列', () => {
    expect(checkInCopiesOf({ checkInCopies: ['終點', '亂寫', '檢錄', '第一接力區'] })).toEqual(['檢錄', '終點', '第一接力區']);
    expect(checkInCopiesOf({})).toEqual([]);
  });

  it('勾／取消', () => {
    expect(toggleCheckInCopy(undefined, '起點')).toEqual(['起點']);
    expect(toggleCheckInCopy(['起點'], '檢錄')).toEqual(['檢錄', '起點']);
    expect(toggleCheckInCopy(['檢錄', '起點'], '檢錄')).toEqual(['起點']);
  });
});
