import { describe, expect, it } from 'vitest';
import { mergeCodes, mergeRelay } from './draftMerge';

describe('mergeCodes', () => {
  it('雲端資料晚到：自己輸入的保留，沒動的換成雲端內容', () => {
    // 剛打開時雲端還沒讀到（base 空），已經輸入 601；讀到雲端有 602
    expect(mergeCodes({}, { '601-x': '1-3' }, { '602-x': '1-4' })).toEqual({ '601-x': '1-3', '602-x': '1-4' });
  });
  it('自己改過的格子以自己為準；自己清空的維持清空', () => {
    const base = { a: '1-1', b: '1-2' };
    expect(mergeCodes(base, { a: '2-2', b: '' }, { a: '1-5', b: '1-2' })).toEqual({ a: '2-2' });
  });
  it('沒改過任何格子：等於雲端內容（存檔、復原後）', () => {
    expect(mergeCodes({ a: '1-1' }, { a: '1-1' }, { a: '1-3', c: '2-1' })).toEqual({ a: '1-3', c: '2-1' });
  });
});

describe('mergeRelay', () => {
  const empty = { count: null, colors: {} };
  it('雲端資料晚到：已輸入的人數、棒子、號碼衣都保留', () => {
    const draft = { count: 16, colors: { '601': { baton: '紅', bib: '' } } };
    expect(mergeRelay(empty, draft, empty)).toEqual(draft);
  });
  it('同一班：自己改棒子、雲端改號碼衣，兩個都留', () => {
    const base = { count: 16, colors: { '601': { baton: '紅', bib: '黃' } } };
    const draft = { count: 16, colors: { '601': { baton: '藍', bib: '黃' } } };
    const incoming = { count: 20, colors: { '601': { baton: '紅', bib: '白' }, '602': { baton: '綠', bib: '' } } };
    expect(mergeRelay(base, draft, incoming)).toEqual({
      count: 20,
      colors: { '601': { baton: '藍', bib: '白' }, '602': { baton: '綠', bib: '' } },
    });
  });
  it('自己清空人數維持清空', () => {
    expect(mergeRelay({ count: 16, colors: {} }, { count: null, colors: {} }, { count: 16, colors: {} }).count).toBeNull();
  });
});
