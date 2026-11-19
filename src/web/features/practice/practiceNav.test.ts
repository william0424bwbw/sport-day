import { describe, expect, it } from 'vitest';
import { pathWithoutProject, withPracticePrefix } from './practiceNav';

describe('練習場切換', () => {
  it('切換時拿掉網址的 ?project=，其他參數保留', () => {
    expect(pathWithoutProject({ pathname: '/admin/record', search: '?project=x-practice&unit=6-60M', hash: '' })).toBe('/admin/record?unit=6-60M');
    expect(pathWithoutProject({ pathname: '/', search: '?project=x', hash: '#a' })).toBe('/#a');
    expect(pathWithoutProject({ pathname: '/settings', search: '', hash: '' })).toBe('/settings');
  });

  it('練習場的分頁標題加上【練習】', () => {
    expect(withPracticePrefix('運動會', 'school-sports-115-practice')).toBe('【練習】運動會');
    expect(withPracticePrefix('運動會', 'school-sports-115')).toBe('運動會');
  });
});
