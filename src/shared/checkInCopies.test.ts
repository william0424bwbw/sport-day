import { describe, expect, it } from 'vitest';
import { checkInCopyBlocksOf } from './blocks';
import { checkInCopiesOf, toggleCheckInCopy } from './checkInCopies';

describe('檢錄名單要給誰', () => {
  it('預設 8 個積木（播報改叫司令台）；設定裡可以自己改', () => {
    expect(checkInCopyBlocksOf(undefined)).toEqual(['檢錄', '起點', '終點', '發令', '司令台', '第一接力區', '第二接力區', '第三接力區']);
    expect(checkInCopyBlocksOf({ checkInCopyBlocks: ['檢錄', '紀錄組'] })).toEqual(['檢錄', '紀錄組']);
  });

  it('照存的順序；去掉空白、重複；沒有欄位 = 空陣列', () => {
    expect(checkInCopiesOf({ checkInCopies: ['檢錄', ' 終點 ', '', '檢錄'] })).toEqual(['檢錄', '終點']);
    expect(checkInCopiesOf({})).toEqual([]);
  });

  it('勾／取消依積木順序；積木裡沒有的舊對象接在後面', () => {
    const blocks = ['檢錄', '起點', '終點', '紀錄組'];
    expect(toggleCheckInCopy(undefined, '起點', blocks)).toEqual(['起點']);
    expect(toggleCheckInCopy(['起點'], '檢錄', blocks)).toEqual(['檢錄', '起點']);
    expect(toggleCheckInCopy(['播報', '起點'], '紀錄組', blocks)).toEqual(['起點', '紀錄組', '播報']);
    expect(toggleCheckInCopy(['播報', '起點'], '播報', blocks)).toEqual(['起點']);
  });
});
