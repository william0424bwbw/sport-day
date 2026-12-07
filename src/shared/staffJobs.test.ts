import { describe, expect, it } from 'vitest';
import { DEFAULT_PREP_GROUPS } from './prepTodos';
import { projectSettingsSchema } from './schema';
import { jobOwner, jobOwners, jobsOfGroup, settingsKeysOf, staffJobsFrom, staffJobsSetting } from './staffJobs';

const groups = DEFAULT_PREP_GROUPS.map((g) => ({ ...g }));

describe('分工（staffJobs）', () => {
  it('沒設定過用預設：名單、抽籤、表格 → 競賽組；成績登錄 → 記錄組；成績公布 → 成績組', () => {
    expect(jobOwners({})).toEqual({ roster: 'competition', draw: 'competition', record: 'record', awards: 'results', ceremony: 'announce', awardCall: 'competition', tables: 'competition' });
    expect(jobsOfGroup({}, 'announce')).toEqual(['ceremony']);
    expect(jobsOfGroup({}, 'competition')).toEqual(['roster', 'draw', 'awardCall', 'tables']);
    expect(jobsOfGroup({}, 'record')).toEqual(['record']);
    expect(jobsOfGroup({}, null)).toEqual([]);
  });

  it('改過的優先；null = 只有管理者；改到已經刪掉的組別 = 用預設', () => {
    expect(jobOwner({ staffJobs: { draw: 'record' } }, 'draw')).toBe('record');
    expect(jobOwner({ staffJobs: { draw: null } }, 'draw')).toBeNull();
    expect(jobOwner({ staffJobs: { draw: 'gone' } }, 'draw')).toBe('competition');
  });

  it('預設的組別被刪掉 = 只有管理者', () => {
    const only = [{ id: 'g1', name: '成績登錄組' }];
    expect(jobOwner({ prepGroups: only }, 'record')).toBeNull();
    expect(jobOwner({ prepGroups: only, staffJobs: { record: 'g1' } }, 'record')).toBe('g1');
  });

  it('看不懂的設定略過', () => {
    expect(staffJobsFrom({ draw: 'record', bogus: 'x', record: 5 })).toEqual({ draw: 'record' });
    expect(staffJobsFrom([])).toEqual({});
    expect(staffJobsFrom('x')).toEqual({});
  });

  it('存回設定時只存和預設不同的；全部一樣 = undefined', () => {
    expect(staffJobsSetting(jobOwners({}), groups)).toBeUndefined();
    expect(staffJobsSetting({ ...jobOwners({}), draw: 'record', tables: null }, groups)).toEqual({ draw: 'record', tables: null });
  });

  it('各組可以改的設定：抽籤 → 大隊接力、每組幾道；名單、表格 → 沒有', () => {
    expect([...settingsKeysOf(['draw'])].sort()).toEqual(['bigRelay', 'drawHeatPins', 'drawLaneUsage', 'drawLanes', 'relayBibs']);
    expect(settingsKeysOf(['roster', 'tables']).size).toBe(0);
    expect(settingsKeysOf(['awards']).has('classCounts')).toBe(false);
  });

  it('專案設定的檢查：staffJobs 的工作要認得', () => {
    expect(projectSettingsSchema.safeParse({ staffJobs: { draw: 'record', tables: null } }).success).toBe(true);
    expect(projectSettingsSchema.safeParse({ staffJobs: { cook: 'record' } }).success).toBe(false);
  });
});
