import { describe, expect, it } from 'vitest';
import {
  audienceMatches,
  audiencesOf,
  DEFAULT_AUDIENCES,
  equipmentPresetsOf,
  formatAudiences,
  guessAudienceIds,
  refereeRolesOf,
} from './blocks';
import { EQUIPMENT_PRESETS, REFEREE_ROLE_PRESETS } from './constants';
import { matchesFilter } from './schedule';
import type { ScheduleEvent } from './types';

describe('積木設定', () => {
  it('沒有設定時用預設值', () => {
    expect(audiencesOf(undefined)).toEqual(DEFAULT_AUDIENCES);
    expect(refereeRolesOf({})).toEqual(REFEREE_ROLE_PRESETS);
    expect(equipmentPresetsOf({})).toEqual(EQUIPMENT_PRESETS);
  });

  it('有設定時用管理者的清單（含空清單）', () => {
    expect(audiencesOf({ audiences: [{ id: 'x', label: '親子組' }] })).toEqual([{ id: 'x', label: '親子組' }]);
    expect(equipmentPresetsOf({ equipmentPresets: [] })).toEqual([]);
    expect(refereeRolesOf({ refereeRoles: ['終點攝影'] })).toEqual(['終點攝影']);
  });
});

describe('guessAudienceIds：依標題自動勾選', () => {
  it.each([
    ['五、六年級 400M 接力決賽', ['五年級', '六年級']],
    ['二、三年級 立定跳遠 (全體)', ['二年級', '三年級']],
    ['一、四年級 立定跳遠', ['一年級', '四年級']],
    ['三~六年級 60M 預賽', ['三年級', '四年級', '五年級', '六年級']],
    ['三～六年級 100M', ['三年級', '四年級', '五年級', '六年級']],
    ['高年級 跳高', ['五年級', '六年級']],
    ['特教班 趣味競賽', ['特教']],
    ['運動會閉幕典禮與總錦標頒獎', ['全校']],
    ['全校運動會開幕與進場總預演', ['全校']],
    ['親師趣味大隊接力賽', ['全校']],
    ['60M 徑賽預賽', []],
    ['男子組 跳遠決賽', []],
  ])('%s', (title, ids) => {
    expect(guessAudienceIds(title)).toEqual(ids);
  });
});

describe('formatAudiences', () => {
  const fmt = (ids: string[]) => formatAudiences(ids, DEFAULT_AUDIENCES);
  it('連續 3 個以上的年級合併成範圍', () => expect(fmt(['六年級', '三年級', '四年級', '五年級'])).toBe('三～六年級'));
  it('2 個連續年級用頓號', () => expect(fmt(['五年級', '六年級'])).toBe('五、六年級'));
  it('不連續的年級分開寫', () => expect(fmt(['一年級', '四年級'])).toBe('一年級、四年級'));
  it('混合其他受眾', () => expect(fmt(['一年級', '二年級', '三年級', '特教'])).toBe('一～三年級、特教班'));
  it('已刪除的受眾不顯示；空陣列回傳空字串', () => {
    expect(fmt(['不存在'])).toBe('');
    expect(fmt([])).toBe('');
  });
});

describe('受眾篩選', () => {
  const ev = (extra: Partial<ScheduleEvent>) =>
    ({ id: 'e', title: '60M 預賽', venueIds: ['A'], referees: [], ...extra }) as ScheduleEvent;

  it('依勾選篩選，不看標題', () => {
    const e = ev({ audienceIds: ['三年級', '四年級', '五年級', '六年級'] });
    expect(matchesFilter(e, { grade: '五年級' })).toBe(true);
    expect(matchesFilter(e, { grade: '一年級' })).toBe(false);
    // 標題寫一年級，但勾選的是三～六年級：以勾選為準
    expect(matchesFilter(ev({ title: '一年級 60M', audienceIds: ['三年級'] }), { grade: '一年級' })).toBe(false);
  });

  it('沒有勾選任何受眾 = 所有年級都看得到；勾「全校」= 每個年級都看得到', () => {
    expect(matchesFilter(ev({ audienceIds: [] }), { grade: '二年級' })).toBe(true);
    expect(audienceMatches(['全校'], '二年級')).toBe(true);
    expect(audienceMatches(['五年級'], '全校')).toBe(false);
  });

  it('還沒設定受眾的舊資料仍依標題判斷', () => {
    expect(matchesFilter(ev({ title: '五年級 大隊接力' }), { grade: '五年級' })).toBe(true);
    expect(matchesFilter(ev({ title: '五年級 大隊接力' }), { grade: '一年級' })).toBe(false);
  });
});
