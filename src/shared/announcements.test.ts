import { describe, expect, it } from 'vitest';
import { activeAnnouncements, ANNOUNCEMENT_LINKS, announcementState, announcementsOf, isInternalLink, isSafeUrl, untilFromDuration } from './announcements';

describe('announcements', () => {
  const list = [
    { id: 'a', text: '舊公告', createdAt: 1 },
    { id: 'b', text: '60M 複賽名單已公布', createdAt: 3, until: 5000 },
    { id: 'c', text: '   ', createdAt: 2 },
    { id: 'bad', text: 123 },
  ];

  it('略過格式不對的公告，新的在前', () => {
    expect(announcementsOf({ announcements: list }).map((a) => a.id)).toEqual(['b', 'c', 'a']);
    expect(announcementsOf(undefined)).toEqual([]);
    expect(announcementsOf({ announcements: 'x' })).toEqual([]);
  });

  it('只顯示有內容、還沒過期的', () => {
    const all = announcementsOf({ announcements: list });
    expect(activeAnnouncements(all, 4000).map((a) => a.id)).toEqual(['b', 'a']);
    expect(activeAnnouncements(all, 5000).map((a) => a.id)).toEqual(['a']);
  });

  it('顯示多久 → 結束時間；0 = 一直顯示', () => {
    expect(untilFromDuration(1000, 30)).toBe(1000 + 30 * 60_000);
    expect(untilFromDuration(1000, 0)).toBeUndefined();
  });

  it('外部網址只接受 http(s)', () => {
    expect(isSafeUrl('https://example.com/a')).toBe(true);
    expect(isSafeUrl('javascript:alert(1)')).toBe(false);
    expect(isSafeUrl('')).toBe(false);
  });
});

describe('站內連結', () => {
  it('成績公告、總錦標也是站內連結', () => {
    expect(isInternalLink('results')).toBe(true);
    expect(isInternalLink('champion')).toBe(true);
    expect(isInternalLink('https://example.com')).toBe(false);
    expect(ANNOUNCEMENT_LINKS.map((l) => l.label)).toContain('成績公告');
  });
});

describe('預約公告', () => {
  const a = { id: 's', text: '六年級 60M 決賽成績已公布', startAt: 1000, until: 5000, createdAt: 0 };
  it('開始時間以前不顯示，到了才顯示，過期後消失', () => {
    expect(announcementState(a, 999)).toBe('scheduled');
    expect(activeAnnouncements([a], 999)).toEqual([]);
    expect(announcementState(a, 1000)).toBe('active');
    expect(activeAnnouncements([a], 1000).map((x) => x.id)).toEqual(['s']);
    expect(announcementState(a, 5000)).toBe('expired');
  });
  it('沒有開始時間的公告照舊立刻顯示', () => {
    expect(announcementState({ id: 'n', text: 'x', createdAt: 0 }, 0)).toBe('active');
  });
});
