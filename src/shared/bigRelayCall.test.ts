import { describe, expect, it } from 'vitest';
import { bigRelayLineText, bigRelayLineup, liveBigRelayEvent } from './bigRelayCall';
import type { ScheduleEvent } from './types';

describe('大隊接力播報卡', () => {
  const codes = { '601-大隊接力-全-1': '1-3', '602-大隊接力-全-1': '1-1', '604-大隊接力-全-1': 'x' };
  const setting = { count: 16, colors: { '601': { baton: '紅', bib: '黃' }, '602': { baton: '藍', bib: '' } } };

  it('依道次排，沒抽道次的排最後；念法', () => {
    const lines = bigRelayLineup(['601', '602', '603', '604'], codes, setting);
    expect(lines.map((l) => l.classCode)).toEqual(['602', '601', '603', '604']);
    expect(bigRelayLineText(lines[1], false)).toBe('第 3 道　紅棒・黃衣　601');
    expect(bigRelayLineText(lines[0], true)).toBe('第 1 組第 1 道　藍棒　602');
    expect(bigRelayLineText(lines[2], false)).toBe('（還沒抽道次）　603');
  });

  it('只在今天、時段內（開始前 10 分鐘起）算比賽中', () => {
    const ev = { id: 'e1', dateId: '12-14', title: '六年級 大隊接力決賽', startMin: 600, endMin: 630, venueIds: [] } as unknown as ScheduleEvent;
    const days = [{ id: '12-14', label: '12/14' }];
    const on = new Date(2026, 11, 14, 10, 0);
    expect(liveBigRelayEvent([ev], days, 595, on)?.id).toBe('e1');
    expect(liveBigRelayEvent([ev], days, 585, on)).toBeNull();
    expect(liveBigRelayEvent([ev], days, 640, on)).toBeNull();
    expect(liveBigRelayEvent([ev], days, 600, new Date(2026, 11, 7, 10, 0))).toBeNull();
  });
});
