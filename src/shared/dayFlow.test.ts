import { describe, expect, it } from 'vitest';
import { dayFlow, flowVenueText } from './dayFlow';

const ev = (id: string, startMin: number, endMin: number, dateId = 'd1') => ({ id, dateId, startMin, endMin, title: id });

describe('司令台今天流程', () => {
  const events = [ev('閉幕', 950, 970), ev('開幕', 470, 540), ev('頒獎1', 580, 630), ev('100M', 570, 610), ev('別天', 600, 620, 'd2')];

  it('只列這一天，依開始時間排', () => {
    expect(dayFlow(events, 'd1', null).map((r) => r.event.id)).toEqual(['開幕', '100M', '頒獎1', '閉幕']);
    expect(dayFlow(events, 'd1', null).every((r) => r.state === 'plain')).toBe(true);
  });

  it('當天：已過、進行中（可以同時好幾項）、下一項', () => {
    const at = (min: number) => Object.fromEntries(dayFlow(events, 'd1', min).map((r) => [r.event.id, r.state]));
    expect(at(600)).toEqual({ 開幕: 'past', '100M': 'now', 頒獎1: 'now', 閉幕: 'next' });
    expect(at(560)).toEqual({ 開幕: 'past', '100M': 'next', 頒獎1: 'later', 閉幕: 'later' });
    expect(at(1000)).toEqual({ 開幕: 'past', '100M': 'past', 頒獎1: 'past', 閉幕: 'past' });
  });

  it('場地：3 個以上寫全場', () => {
    const venues = [{ id: 'A', name: 'A 跑道區' }, { id: 'S', name: '台 司令台上' }];
    expect(flowVenueText(['S'], venues)).toBe('台 司令台上');
    expect(flowVenueText(['A', 'S'], venues)).toBe('A 跑道區、台 司令台上');
    expect(flowVenueText(['A', 'S', 'M'], venues)).toBe('全場');
    expect(flowVenueText([], venues)).toBe('');
  });
});
