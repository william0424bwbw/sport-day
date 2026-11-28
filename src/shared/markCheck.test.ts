import { describe, expect, it } from 'vitest';
import { markWarning } from './markCheck';

describe('markWarning：成績不像這個項目就提醒', () => {
  it('大隊接力：4:20 沒問題；4.20、420 建議改成 4:20', () => {
    expect(markWarning('大隊接力', '4:20')).toBeNull();
    expect(markWarning('大隊接力', '4.20')).toMatchObject({ fix: '4:20' });
    expect(markWarning('大隊接力', '4.20')?.message).toContain('4.20 秒');
    expect(markWarning('大隊接力', '420')).toMatchObject({ fix: '4:20' });
  });
  it('60M：8.53 沒問題；85.3 提醒但猜不到', () => {
    expect(markWarning('60M', '8.53')).toBeNull();
    expect(markWarning('60M', '85.3')).toMatchObject({ fix: undefined });
  });
  it('田賽：345 建議 3.45；3.45 沒問題', () => {
    expect(markWarning('跳遠', '3.45')).toBeNull();
    expect(markWarning('跳遠', '345')).toMatchObject({ fix: '3.45' });
  });
  it('空白、看不懂、沒有範圍的項目不提醒', () => {
    expect(markWarning('60M', '')).toBeNull();
    expect(markWarning('60M', 'abc')).toBeNull();
    expect(markWarning('拔河', '3')).toBeNull();
  });
});
