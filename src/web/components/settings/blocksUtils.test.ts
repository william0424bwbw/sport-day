import { describe, expect, it } from 'vitest';
import type { ScheduleEvent } from '@shared/types';
import { BLOCK_LABEL_MAX, countAudienceUsage, newAudienceId, renameAt, renameAudience, validateBlockLabel } from './blocksUtils';

describe('validateBlockLabel', () => {
  const labels = ['裁判長', '發令'];
  it('空白與只有空格不行', () => {
    expect(validateBlockLabel('', labels)).toBe('名稱不能空白');
    expect(validateBlockLabel('   ', labels)).toBe('名稱不能空白');
  });
  it('重複名稱不行（前後空格不算）', () => {
    expect(validateBlockLabel(' 發令 ', labels)).toBe('「發令」已經有了');
  });
  it('改名時不和自己比較', () => {
    expect(validateBlockLabel('發令', labels, 1)).toBeNull();
    expect(validateBlockLabel('發令', labels, 0)).toBe('「發令」已經有了');
  });
  it('太長不行', () => {
    expect(validateBlockLabel('字'.repeat(BLOCK_LABEL_MAX + 1), labels)).toContain('最多');
    expect(validateBlockLabel('字'.repeat(BLOCK_LABEL_MAX), labels)).toBeNull();
  });
  it('新名稱可以', () => {
    expect(validateBlockLabel('終點', labels)).toBeNull();
  });
});

describe('改名', () => {
  it('字串清單只改指定位置並去掉空格，不改原陣列', () => {
    const list = ['a', 'b', 'c'];
    expect(renameAt(list, 1, ' B ')).toEqual(['a', 'B', 'c']);
    expect(list).toEqual(['a', 'b', 'c']);
  });
  it('受眾改名只改 label，id 不變', () => {
    const list = [{ id: '一年級', label: '一年級' }, { id: '全校', label: '全校' }];
    expect(renameAudience(list, '一年級', ' 一年級（低） ')).toEqual([
      { id: '一年級', label: '一年級（低）' },
      { id: '全校', label: '全校' },
    ]);
  });
});

describe('newAudienceId', () => {
  it('以 aud- 開頭', () => {
    expect(newAudienceId([])).toMatch(/^aud-[0-9a-z]+$/);
  });
  it('與現有 id 重複時重新產生', () => {
    let n = 0;
    const random = () => [0, 0, 0.5][n++];
    const now = () => 1000;
    const first = newAudienceId([], now, () => 0);
    expect(newAudienceId([first], now, random)).not.toBe(first);
    expect(n).toBe(3);
  });
  it('連續產生不重複', () => {
    const ids: string[] = [];
    for (let i = 0; i < 200; i++) ids.push(newAudienceId(ids));
    expect(new Set(ids).size).toBe(200);
  });
});

describe('countAudienceUsage', () => {
  it('只計算 audienceIds 含這個 id 的賽程', () => {
    const ev = (audienceIds?: string[]) => ({ id: 'x', audienceIds }) as unknown as ScheduleEvent;
    const events = [ev(['一年級', '二年級']), ev(['二年級']), ev([]), ev(undefined)];
    expect(countAudienceUsage(events, '二年級')).toBe(2);
    expect(countAudienceUsage(events, '一年級')).toBe(1);
    expect(countAudienceUsage(events, '特教')).toBe(0);
  });
});
