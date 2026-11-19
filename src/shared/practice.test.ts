import { describe, expect, it } from 'vitest';
import { isPracticeId, officialIdOf, practiceIdOf } from './practice';

describe('練習場代碼', () => {
  it('正式代碼加上 -practice', () => {
    expect(practiceIdOf('school-sports-115')).toBe('school-sports-115-practice');
    expect(isPracticeId('school-sports-115-practice')).toBe(true);
    expect(isPracticeId('school-sports-115')).toBe(false);
    expect(isPracticeId('-practice')).toBe(false);
  });

  it('練習場不能再建練習場；太長或不合法時回傳 null', () => {
    expect(practiceIdOf('school-sports-115-practice')).toBeNull();
    expect(practiceIdOf('a'.repeat(55))).toBe(`${'a'.repeat(55)}-practice`);
    expect(practiceIdOf('a'.repeat(56))).toBeNull();
    expect(practiceIdOf('bad id')).toBeNull();
    expect(practiceIdOf('')).toBeNull();
  });

  it('練習場代碼換回正式代碼', () => {
    expect(officialIdOf('school-sports-115-practice')).toBe('school-sports-115');
    expect(officialIdOf('school-sports-115')).toBe('school-sports-115');
  });
});
