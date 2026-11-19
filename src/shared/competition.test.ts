import { describe, expect, it } from 'vitest';
import {
  bigRelayColorTexts,
  bigRelayOf,
  bigRelaySetting,
  classCountsOf,
  classesOfGrade,
  DEFAULT_SCORING_RULES,
  gradeOfClass,
  normalizeClass,
  parsePoints,
  scoringRulesOf,
} from './competition';

describe('班級', () => {
  it('舊檔案裡的各種班級寫法統一成三碼', () => {
    const cases: [string, string | null][] = [
      ['601', '601'],
      ['510', '510'],
      ['1年06班', '106'],
      ['一年02班', '102'],
      ['三年2班', '302'],
      ['六年一班', '601'],
      ['五年十一班', '511'],
      ['6年級1班', '601'],
      ['6-1', '601'],
      [' 4年09班 ', '409'],
      ['600', null],
      ['七年1班', null],
      ['班級', null],
      ['', null],
    ];
    for (const [input, want] of cases) expect(normalizeClass(input), input).toBe(want);
  });

  it('班級數：沒設定過是 0；不合理的值略過', () => {
    expect(classCountsOf(undefined)).toEqual({ 1: 0, 2: 0, 3: 0, 4: 0, 5: 0, 6: 0 });
    expect(classCountsOf({ classCounts: { 5: 11, 6: 'x', 3: -1 } })[5]).toBe(11);
    expect(classCountsOf({ classCounts: { 6: 'x' } })[6]).toBe(0);
    expect(classesOfGrade({ classCounts: { 6: 3 } }, 6)).toEqual(['601', '602', '603']);
    expect(gradeOfClass('511')).toBe(5);
  });
});

describe('積分規則', () => {
  it('沒設定過用學校積分辦法', () => {
    expect(scoringRulesOf({})).toBe(DEFAULT_SCORING_RULES);
    expect(scoringRulesOf({}).map((r) => r.points.join(','))).toEqual(['7,5,4,3,2,1', '5,3,2,1', '10,6,4,2']);
  });

  it('分數文字轉數字', () => {
    expect(parsePoints('7,5,4,3,2,1')).toEqual([7, 5, 4, 3, 2, 1]);
    expect(parsePoints('10、6、4、2')).toEqual([10, 6, 4, 2]);
    expect(parsePoints('5.3.2.1')).toEqual([5, 3, 2, 1]);
    expect(parsePoints('5 x 1')).toBeNull();
    expect(parsePoints('')).toBeNull();
  });
});

describe('大隊接力設定', () => {
  it('讀取：不合格的值略過，顏色都沒填的班不列', () => {
    const settings = {
      bigRelay: {
        '6': { count: 16, colors: { '601': { baton: ' 紅 ', bib: '黃' }, '602': { baton: '', bib: '' }, '603': { bib: '藍色號碼衣很長很長很長很長' } } },
        '5': { count: 0, colors: 'x' },
        '9': { count: 10 },
        x: { count: 5 },
      },
    };
    expect(bigRelayOf(settings)).toEqual({
      6: { count: 16, colors: { '601': { baton: '紅', bib: '黃' }, '603': { baton: '', bib: '藍色號碼衣很長很長很長很' } } },
    });
    expect(bigRelayOf(undefined)).toEqual({});
    expect(bigRelayOf({ bigRelay: [] })).toEqual({});
  });

  it('存檔格式：空的欄位不存', () => {
    expect(bigRelaySetting({ count: 16, colors: { '601': { baton: '紅', bib: '' }, '602': { baton: ' ', bib: '' } } })).toEqual({
      count: 16,
      colors: { '601': { baton: '紅' } },
    });
    expect(bigRelaySetting({ count: null, colors: {} })).toEqual({});
  });

  it('老師畫面的顏色短句', () => {
    expect(bigRelayColorTexts({ baton: '紅', bib: '黃' })).toEqual(['紅棒', '黃衣']);
    expect(bigRelayColorTexts({ baton: '紅棒', bib: '' })).toEqual(['紅棒']);
    expect(bigRelayColorTexts(undefined)).toEqual([]);
  });
});
