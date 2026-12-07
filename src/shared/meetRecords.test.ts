import { describe, expect, it } from 'vitest';
import { compareToRecord, markWithUnit, meetRecordKey, meetRecordLine, meetRecordMarkError, meetRecordsOf, recordResults } from './meetRecords';
import { projectSettingsSchema } from './schema';

describe('大會紀錄（P10）', () => {
  it('key：年級-項目-性別', () => {
    expect(meetRecordKey({ grade: 6, item: '60M', gender: '男' })).toBe('6-60M-男');
  });

  it('徑賽：時間比紀錄少 = 破紀錄；一樣 = 平紀錄', () => {
    const r = { mark: '8.9' };
    expect(compareToRecord('60M', '8.8', r)).toBe('break');
    expect(compareToRecord('60M', '8.90', r)).toBe('equal');
    expect(compareToRecord('60M', '9.0', r)).toBeNull();
    expect(compareToRecord('60M', '', r)).toBeNull();
    expect(compareToRecord('60M', '8.8', null)).toBeNull();
  });

  it('田賽：距離比紀錄遠 = 破紀錄', () => {
    expect(compareToRecord('立定跳遠', '2.31', { mark: '2.30' })).toBe('break');
    expect(compareToRecord('立定跳遠', '2.29', { mark: '2.30' })).toBeNull();
  });

  it('一個單位：有狀態（棄權等）的不算', () => {
    const rows = [
      { key: 'a', mark: '8.7', status: '' as const },
      { key: 'b', mark: '8.9', status: '' as const },
      { key: 'c', mark: '8.5', status: 'DQ' as const },
      { key: 'd', mark: '9.5', status: '' as const },
    ];
    expect(recordResults('60M', rows as never, { mark: '8.9' })).toEqual({ a: 'break', b: 'equal' });
  });

  it('記錄表的一行、看不懂的成績、設定讀取', () => {
    expect(meetRecordLine('60M', { mark: '8.9', holder: '601 王小明' })).toBe('大會紀錄：8.90 秒（601 王小明）');
    expect(meetRecordLine('跳高', { mark: '1.33', holder: '李承叡，111 年' })).toBe('大會紀錄：1.33 公尺（李承叡，111 年）');
    expect(meetRecordLine('4×100接力', { mark: '1:01.02' })).toBe('大會紀錄：1 分 01.02 秒');
    expect(meetRecordLine('4×100接力', { mark: '60.64', holder: '楊佩樺等，104 年' })).toBe('大會紀錄：1 分 00.64 秒（楊佩樺等，104 年）');
    expect(markWithUnit('跳遠', '3.2')).toBe('3.20 公尺');
    expect(markWithUnit('60M', '看不懂')).toBe('看不懂');
    expect(meetRecordLine('60M', null)).toBeNull();
    expect(meetRecordMarkError('60M', 'abc')).not.toBeNull();
    expect(meetRecordMarkError('60M', '8.9')).toBeNull();
    expect(meetRecordsOf({ meetRecords: { '6-60M-男': { mark: ' 8.9 ' }, bad: { mark: '' }, x: 3 } })).toEqual({ '6-60M-男': { mark: '8.9' } });
  });

  it('專案設定的檢查', () => {
    expect(projectSettingsSchema.safeParse({ meetRecords: { '6-60M-男': { mark: '8.9', holder: '601 王小明' } } }).success).toBe(true);
    expect(projectSettingsSchema.safeParse({ meetRecords: { '6-60M-男': { mark: '' } } }).success).toBe(false);
  });
});
