import { describe, expect, it } from 'vitest';
import {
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
