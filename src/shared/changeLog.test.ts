import { describe, expect, it } from 'vitest';
import { actorLabel, cleanLabel, describeDetails, describeEntry, describeHeadline, unitLabel, type ChangeSummary } from './changeLog';

describe('裝置名稱整理', () => {
  it('解碼、去控制字元、合併空白、最多 30 字；空白 = null', () => {
    expect(cleanLabel(encodeURIComponent(' 體育組長的\n手機 '), 30)).toBe('體育組長的 手機');
    expect(cleanLabel('a\u0000b​c', 30)).toBe('abc');
    expect(cleanLabel('長'.repeat(40), 30)).toBe('長'.repeat(30));
    expect(cleanLabel('   ', 30)).toBeNull();
    expect(cleanLabel(null, 30)).toBeNull();
    expect(cleanLabel('%E4%B8', 30)).toBe('%E4%B8'); // 解碼失敗照原樣
  });
});

describe('給人看的文字', () => {
  it('修改賽程：開始、結束都改時合成「時間」；欄位名稱翻成中文', () => {
    expect(
      describeEntry({
        kind: 'event', id: 'e1', title: '六年級 60M 決賽', action: 'edit',
        fields: ['startMin', 'endMin', 'venueIds', 'referees', 'mystery'],
        values: { startMin: [540, 560], endMin: [560, 580] },
      }),
    ).toBe('修改賽程『六年級 60M 決賽』：時間 09:00–09:20→09:20–09:40、場地、裁判、其他欄位');
    expect(describeEntry({ kind: 'event', id: 'e1', title: '跳遠', action: 'edit', fields: ['startMin'], values: { startMin: [540, 560] } }))
      .toBe('修改賽程『跳遠』：開始時間 09:00→09:20');
    expect(describeEntry({ kind: 'venue', id: 'v', title: '操場', action: 'delete' })).toBe('刪除場地『操場』');
    expect(describeEntry({ kind: 'settings', id: '', title: '', action: 'edit', fields: ['contact'], values: { contact: ['', '學務處'] } }))
      .toBe('修改設定：聯絡窗口 （空白）→學務處');
  });

  it('標題與明細', () => {
    const one: ChangeSummary = { type: 'save', entries: [{ kind: 'event', id: 'e', title: '拔河', action: 'add' }] };
    expect(describeHeadline(one)).toBe('新增賽程『拔河』');
    expect(describeDetails(one)).toEqual([]);
    const many: ChangeSummary = {
      type: 'save',
      entries: [{ kind: 'event', id: 'a', title: 'A', action: 'add' }, { kind: 'event', id: 'b', title: 'B', action: 'delete' }],
      more: 3,
      reordered: 2,
    };
    expect(describeHeadline(many)).toBe('修改賽程資料（5 筆）');
    expect(describeDetails(many)).toEqual(['新增賽程『A』', '刪除賽程『B』', '另外還有 3 筆', '調整排列順序（2 筆）']);
    expect(describeHeadline({ type: 'save', entries: [], reordered: 4 })).toBe('調整排列順序（4 筆）');
    expect(describeHeadline({ type: 'save', entries: [], restoredFrom: '11/20 定稿' })).toBe('還原到版本「11/20 定稿」');
    expect(describeHeadline({ type: 'results-publish', unitId: '6-60M-男-final', published: true })).toBe('公布成績：六年級 男 60M 決賽');
    expect(describeHeadline({ type: 'final-lanes', unitId: '3-60M-女-final', published: false })).toBe('取消公布決賽道次：三年級 女 60M 決賽');
    expect(describeHeadline({ type: 'roster-import', classes: ['601', '602'], count: 50 })).toBe('匯入選手名單：601、602（50 人）');
    expect(describeHeadline({ type: 'results-clear', units: 3, photos: 1 })).toBe('清除全部成績（3 個項目、1 張照片）');
  });

  it('成績單位、身分', () => {
    expect(unitLabel('nonsense')).toBe('nonsense');
    expect(actorLabel('admin')).toBe('管理者');
    expect(actorLabel('record')).toBe('記錄組');
    expect(actorLabel('prep:g1', [{ id: 'g1', name: '獎狀組' }])).toBe('獎狀組');
    expect(actorLabel('prep:gone')).toBe('某一組');
  });
});
