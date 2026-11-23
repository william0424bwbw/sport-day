import { describe, expect, it } from 'vitest';
import { describeIssues, EXTRA_MAX, LIMITS, projectDataSchema, SETTINGS_MAX } from './schema';

const base = () => ({
  venues: [{ id: 'A', name: '跑道' }],
  dates: [{ id: 'd1', label: '12/5' }],
  events: [{ id: 'e1', dateId: 'd1', venueIds: ['A'], startMin: 480, endMin: 510, title: '60M' }],
});

const errorOf = (data: unknown) => {
  const r = projectDataSchema.safeParse(data);
  return r.success ? null : describeIssues(r.error, data);
};

describe('projectDataSchema 寫入規則', () => {
  it('正常資料通過；沒有的欄位不檢查', () => {
    expect(errorOf(base())).toBeNull();
    expect(errorOf({ events: [{ id: 'x' }] })).toBeNull();
  });

  it('時間：結束不能早於開始、不能超出 00:00～24:00', () => {
    const d = base();
    d.events[0].endMin = 470;
    expect(errorOf(d)).toBe('第 1 個賽程「60M」的結束時間：結束時間早於開始時間');
    d.events[0] = { ...d.events[0], startMin: -10, endMin: 30 };
    expect(errorOf(d)).toContain('時間不能早於 00:00');
    d.events[0] = { ...d.events[0], startMin: 0, endMin: 1500 };
    expect(errorOf(d)).toContain('時間不能晚於 24:00');
  });

  it('參照：比賽日、場地要存在', () => {
    const d = base();
    d.events[0] = { ...d.events[0], dateId: 'gone', venueIds: ['A', 'Z'] };
    expect(errorOf(d)).toBe(
      '第 1 個賽程「60M」的比賽日：比賽日不存在（可能已被刪除）；第 1 個賽程「60M」的場地：場地不存在（可能已被刪除）',
    );
  });

  it('長度與筆數上限', () => {
    const d = base();
    d.events[0].title = '長'.repeat(LIMITS.title + 1);
    expect(errorOf(d)).toContain(`最多 ${LIMITS.title} 個字`);
    const many = base();
    (many.events[0] as Record<string, unknown>).referees = Array.from({ length: LIMITS.referees + 1 }, () => ({ name: '甲甲' }));
    expect(errorOf(many)).toContain('的裁判：最多 30 筆');
  });

  it('附件：要是 data URL、不能太大', () => {
    const d = base();
    (d.events[0] as Record<string, unknown>).attachments = [{ name: 'a', dataUrl: 'https://example.com/a.png' }];
    expect(errorOf(d)).toContain('附件格式不對');
    (d.events[0] as Record<string, unknown>).attachments = [{ name: 'a', dataUrl: 'data:' + 'x'.repeat(LIMITS.attachmentDataUrl) }];
    expect(errorOf(d)).toContain('附件太大');
  });

  it('設定：受眾、積木、顯示設定的格式', () => {
    expect(errorOf({ ...base(), settings: { audiences: [{ id: '五年級', label: '五年級' }], refereeRoles: ['終點'] } })).toBeNull();
    expect(errorOf({ ...base(), settings: { visibility: { teacher: { equipment: 'yes' } } } })).not.toBeNull();
    expect(errorOf({ ...base(), settings: { equipmentPresets: ['x'.repeat(61)] } })).toContain('每個最多 60 個字');
  });

  it('設定：抽籤各組人數用哪幾道（人數 = 道數、不重複、1～12）', () => {
    expect(errorOf({ ...base(), settings: { drawLaneUsage: { '5': [1, 2, 3, 4, 5], '4': [2, 3, 4, 5] } } })).toBeNull();
    expect(errorOf({ ...base(), settings: { drawLaneUsage: { '4': [1, 2, 3] } } })).toContain('4 人要選 4 道');
    expect(errorOf({ ...base(), settings: { drawLaneUsage: { '2': [3, 3] } } })).toContain('道次重複');
    expect(errorOf({ ...base(), settings: { drawLaneUsage: { '13': [1] } } })).not.toBeNull();
    expect(errorOf({ ...base(), settings: { drawLaneUsage: { '1': [13] } } })).not.toBeNull();
  });

  it('問題很多時只列前 5 個', () => {
    const d = base();
    d.events = Array.from({ length: 8 }, (_, i) => ({ ...d.events[0], id: `e${i}`, endMin: 0 }));
    expect(errorOf(d)).toContain('另外還有 3 個問題');
  });
});

describe('未知欄位（extra）與設定的大小上限', () => {
  it('欄位清單和 schema 一致（新增欄位時兩邊都要加，不然會被當成未知欄位計算大小）', async () => {
    const m = await import('./schema');
    const keys = (s: unknown) => Object.keys((s as { shape: Record<string, unknown> }).shape).sort();
    expect(keys(m.eventSchema)).toEqual([...m.KNOWN_KEYS.event].sort());
    expect(keys(m.venueSchema)).toEqual([...m.KNOWN_KEYS.venue].sort());
    expect(keys(m.daySchema)).toEqual([...m.KNOWN_KEYS.day].sort());
    expect(keys(m.commandSlotSchema)).toEqual([...m.KNOWN_KEYS.slot].sort());
    expect(keys(m.refereeSchema)).toEqual([...m.KNOWN_KEYS.referee].sort());
  });

  it('未知欄位可以保留，但太大就擋下', () => {
    const d = base();
    (d.events[0] as Record<string, unknown>).customNote = '舊版欄位';
    expect(errorOf(d)).toBeNull();
    (d.events[0] as Record<string, unknown>).customNote = 'x'.repeat(EXTRA_MAX);
    expect(errorOf(d)).toBe(`第 1 個賽程「60M」：其他欄位太大（最多 ${EXTRA_MAX} 字）`);
    const v = base();
    (v.venues[0] as Record<string, unknown>).blob = 'x'.repeat(EXTRA_MAX);
    expect(errorOf(v)).toContain('第 1 個場地「跑道」：其他欄位太大');
  });

  it('設定整份太大就擋下', () => {
    expect(errorOf({ ...base(), settings: { note: 'x'.repeat(SETTINGS_MAX) } })).toContain('設定太大');
  });

  it('賽前準備的組別：名稱字數、組數上限', () => {
    const group = (i: number, name = '競賽組') => ({ id: `g${i}`, name });
    expect(errorOf({ ...base(), settings: { prepGroups: [] } })).toBeNull();
    expect(errorOf({ ...base(), settings: { prepGroups: [group(1), group(2, '獎狀組'), group(3, '字'.repeat(20))] } })).toBeNull();
    expect(errorOf({ ...base(), settings: { prepGroups: [group(1, '字'.repeat(21))] } })).toContain('組別名稱最多 20 個字');
    expect(errorOf({ ...base(), settings: { prepGroups: [group(1, '  ')] } })).toContain('組別名稱不能空白');
    expect(errorOf({ ...base(), settings: { prepGroups: Array.from({ length: 21 }, (_, i) => group(i)) } })).toContain('組別最多 20 組');
    expect(errorOf({ ...base(), settings: { prepGroups: [{ id: 'g1', name: '競賽組', leader: '王老師', duty: '賽程與場地' }] } })).toBeNull();
    expect(errorOf({ ...base(), settings: { prepGroups: [{ id: 'g1', name: '競賽組', leader: '字'.repeat(21) }] } })).toContain('組長最多 20 個字');
    expect(errorOf({ ...base(), settings: { prepGroups: [{ id: 'g1', name: '競賽組', duty: '字'.repeat(61) }] } })).toContain('權責最多 60 個字');
    expect(errorOf({ ...base(), settings: { prepGroups: [{ id: 'admin', name: '管理' }] } })).not.toBeNull();
    expect(errorOf({ ...base(), settings: { prepGroups: [{ id: 'x'.repeat(65), name: 'a' }] } })).not.toBeNull();
  });

  it('自動檢查歸哪一組：只能是已知的檢查項目，值是組別 id 或 null（管理組）', () => {
    expect(errorOf({ ...base(), settings: { prepCheckGroups: {} } })).toBeNull();
    expect(errorOf({ ...base(), settings: { prepCheckGroups: { roster: 'record', meetName: null } } })).toBeNull();
    expect(errorOf({ ...base(), settings: { prepCheckGroups: { nope: 'record' } } })).toContain('自動檢查的項目不對');
    expect(errorOf({ ...base(), settings: { prepCheckGroups: { roster: '' } } })).not.toBeNull();
    expect(errorOf({ ...base(), settings: { prepCheckGroups: { roster: 'x'.repeat(65) } } })).not.toBeNull();
    expect(errorOf({ ...base(), settings: { prepCheckGroups: { roster: 3 } } })).not.toBeNull();
    expect(errorOf({ ...base(), settings: { prepCheckGroups: ['record'] } })).not.toBeNull();
    const many = Object.fromEntries(Array.from({ length: 31 }, (_, i) => [`c${i}`, null]));
    expect(errorOf({ ...base(), settings: { prepCheckGroups: many } })).toContain('最多改 30 項');
  });
});
