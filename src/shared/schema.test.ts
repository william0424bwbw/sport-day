import { describe, expect, it } from 'vitest';
import { describeIssues, LIMITS, projectDataSchema } from './schema';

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

  it('問題很多時只列前 5 個', () => {
    const d = base();
    d.events = Array.from({ length: 8 }, (_, i) => ({ ...d.events[0], id: `e${i}`, endMin: 0 }));
    expect(errorOf(d)).toContain('另外還有 3 個問題');
  });
});
