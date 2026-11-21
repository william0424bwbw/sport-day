import { describe, expect, it } from 'vitest';
import { awardListOf, awardListUrl, parseAwardListUrl } from './awardList';
import type { ResultRow, ResultUnit } from './resultTypes';
import type { RosterEntry } from './roster';
import type { Day, ScheduleEvent, Venue } from './types';

// 姓名都是假的
const entry = (classCode: string, item: string, slot: number, name: string): RosterEntry => ({
  id: `${classCode}-${item}-男-${slot}`,
  classCode,
  grade: Number(classCode[0]),
  item,
  gender: '男',
  slot,
  reserve: false,
  seat: null,
  name,
});

const row = (key: string, classCode: string, mark: string): ResultRow => ({ key, classCode, heat: null, lane: null, mark, status: '', place: null });

const unit = (id: string, status: 'draft' | 'published', rows: ResultRow[], publishedAt: number | null = null): ResultUnit => ({
  id,
  status,
  ruleId: null,
  qualifyN: null,
  rows,
  photos: [],
  updatedAt: 1,
  updatedBy: 'admin',
  publishedAt,
  lanesPublishedAt: null,
});

const days: Day[] = [{ id: 'd1', label: '12/14 (一)', commandDeckEnabled: false, commandSlots: [] }];
const venues: Venue[] = [{ id: 'S', name: '司令台' }];
const ev = (id: string, title: string, startMin: number, extra: Partial<ScheduleEvent> = {}): ScheduleEvent => ({
  id,
  dateId: 'd1',
  venueIds: ['S'],
  startMin,
  endMin: startMin + 20,
  title,
  color: 'blue',
  checkInOffsetMin: 15,
  checkInPlace: '司令台左側',
  linkPrev: false,
  referees: [],
  equipment: [],
  attachments: [],
  laneNote: '',
  actualStartMin: null,
  actualEndMin: null,
  ...extra,
});

const entries = [
  entry('601', '立定跳遠', 1, '王小明'),
  entry('602', '立定跳遠', 1, '李大同'),
  entry('501', '立定跳遠', 1, '陳草稿'),
  entry('502', '立定跳遠', 1, '林草稿'),
];

const src = {
  events: [ev('e1', '六年級立定跳遠', 480), ev('e2', '五年級立定跳遠', 500), ev('e-award', '頒獎：五六年級田賽', 600)],
  days,
  venues,
  settings: { meetName: '測試運動會' },
  entries,
  units: [
    unit('6-立定跳遠-男-final', 'published', [row('601-立定跳遠-男-1', '601', '1.85'), row('602-立定跳遠-男-1', '602', '1.92')], 2000),
    unit('5-立定跳遠-男-final', 'draft', [row('501-立定跳遠-男-1', '501', '1.70'), row('502-立定跳遠-男-1', '502', '1.60')]),
  ],
};

describe('獎狀名單（awardListOf）', () => {
  it('已公布的決賽列出名次與全名；還沒公布的只有項目名稱', () => {
    const data = awardListOf(src);
    expect(data.meetName).toBe('測試運動會');
    expect(data.publishedAt).toBe(2000);
    expect(data.batches.map((b) => b.title)).toContain('頒獎：五六年級田賽');
    const units = data.batches.flatMap((b) => b.units);
    const six = units.find((u) => u.unitId === '6-立定跳遠-男-final')!;
    expect(six.published).toBe(true);
    expect(six.rows.map((r) => [r.place, r.classCode, r.name, r.mark])).toEqual([
      [1, '602', '李大同', '1.92'],
      [2, '601', '王小明', '1.85'],
    ]);
    const five = units.find((u) => u.unitId === '5-立定跳遠-男-final')!;
    expect(five).toEqual({ unitId: '5-立定跳遠-男-final', label: five.label, published: false, rows: [] });
  });

  it('草稿的成績、名單上其他人的姓名都不會出現在回應裡', () => {
    const text = JSON.stringify(awardListOf(src));
    expect(text).not.toContain('陳草稿');
    expect(text).not.toContain('林草稿');
    expect(text).not.toContain('1.70');
    // 頒獎梯次的檢錄時間、檢錄地點不帶
    expect(text).not.toContain('司令台左側');
    expect(awardListOf(src).batches[0].event).toMatchObject({ day: '12/14 (一)', time: '10:00–10:20', venue: '司令台', checkIn: null, checkInPlace: '' });
  });

  it('傳進來的成績就算是草稿也不會被當成已公布（status 不是 published 一律不列）', () => {
    const data = awardListOf({ ...src, units: src.units.map((u) => ({ ...u, status: 'draft' as const })) });
    expect(data.publishedAt).toBeNull();
    expect(data.batches.flatMap((b) => b.units).every((u) => !u.published && u.rows.length === 0)).toBe(true);
  });
});

describe('獎狀名單的網址', () => {
  it('產生與讀回', () => {
    const url = awardListUrl('https://example.org', 'meet-2026', 'abcdefghijklmnopqrstuvwx');
    expect(url).toBe('https://example.org/award-list?project=meet-2026&t=abcdefghijklmnopqrstuvwx');
    expect(parseAwardListUrl(new URL(url).search)).toEqual({ projectId: 'meet-2026', token: 'abcdefghijklmnopqrstuvwx' });
  });

  it('格式不對 = null', () => {
    expect(parseAwardListUrl('?project=meet&t=short')).toBeNull();
    expect(parseAwardListUrl('?project=bad id&t=abcdefghijklmnopqrstuvwx')).toBeNull();
    expect(parseAwardListUrl('?t=abcdefghijklmnopqrstuvwx')).toBeNull();
  });
});
