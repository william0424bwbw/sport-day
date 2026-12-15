// 頒獎名單取前幾名（settings.awardPlaces）：設定解析、優先順序、頒獎名單／成績公告列幾名、積分不受影響。
import { describe, expect, it } from 'vitest';
import { awardPlacesFor, awardPlacesOf, awardPlacesSetting, DEFAULT_SCORING_RULES, MAX_AWARD_PLACES, type ScoringRule } from './competition';
import { boardTable } from './resultBoard';
import { awardPlacesOfUnit, awards, classPoints, type UnitDef } from './results';
import type { ResultRow, ResultUnit } from './resultTypes';
import { projectSettingsSchema } from './schema';
import { awardBatches, awardTable, type SheetInput } from './sheets';
import type { ProjectSettings } from './types';

const rules = DEFAULT_SCORING_RULES;
const settings = (awardPlaces: unknown) => ({ awardPlaces }) as unknown as ProjectSettings;

const row = (key: string, classCode: string, mark: string, extra: Partial<ResultRow> = {}): ResultRow => ({
  key, classCode, heat: null, lane: null, mark, status: '', place: null, ...extra,
});
const unit = (id: string, rows: ResultRow[], extra: Partial<ResultUnit> = {}): ResultUnit => ({
  id, status: 'published', ruleId: null, qualifyN: null, rows, photos: [], updatedAt: 1, updatedBy: 'admin', publishedAt: 1, ...extra,
});
const def = (id: string, label = id): UnitDef => {
  const [g, item, gender, round] = id.split('-');
  return { id, grade: Number(g), item, gender: gender as UnitDef['gender'], round: round as UnitDef['round'], label };
};

// 8 位選手（班級 601～608），成績依序變差；第 8 位棄權
const eightRows = (marks: string[]) => marks.map((m, i) => row(`k${i + 1}`, `60${i + 1}`, m, m ? {} : { status: 'DNS' }));
const throwUnit = unit('6-壘球擲遠-男-final', eightRows(['40.1', '38.5', '35.2', '33.0', '30.4', '28.8', '25.0', '']));
const runUnit = unit('6-60M-男-final', eightRows(['8.1', '8.3', '8.5', '8.6', '8.7', '8.8', '8.9', '']));
const relayUnit = unit('6-4×100接力-女-final', eightRows(['60.1', '61.0', '62.5', '63.0', '64.2', '65.0', '66.0', '']));

describe('awardPlacesOf / awardPlacesSetting', () => {
  it('沒設定：空設定', () => {
    expect(awardPlacesOf(undefined)).toEqual({ byRule: {}, byItem: {} });
    expect(awardPlacesOf(settings(undefined))).toEqual({ byRule: {}, byItem: {} });
    expect(awardPlacesOf(settings([3]))).toEqual({ byRule: {}, byItem: {} });
  });
  it('不合格的值略過', () => {
    const c = awardPlacesOf(settings({ all: 0, byRule: { individual6: 3, team4: 2.5, x: 'a' }, byItem: { 跳高: MAX_AWARD_PLACES + 1, 跳遠: 8 } }));
    expect(c).toEqual({ byRule: { individual6: 3 }, byItem: { 跳遠: 8 } });
    expect(awardPlacesOf(settings({ all: 6 })).all).toBe(6);
  });
  it('存檔：都沒設定 = undefined，空的層級不留', () => {
    expect(awardPlacesSetting({ byRule: {}, byItem: {} })).toBeUndefined();
    expect(awardPlacesSetting({ all: 6, byRule: {}, byItem: {} })).toEqual({ all: 6 });
    expect(awardPlacesSetting({ byRule: {}, byItem: { 跳高: 3 } })).toEqual({ byItem: { 跳高: 3 } });
  });
  it('Zod schema 接受合格設定、擋下超過上限的值', () => {
    expect(projectSettingsSchema.safeParse({ awardPlaces: { all: 6, byRule: { team4: 6 }, byItem: { 跳高: 8 } } }).success).toBe(true);
    expect(projectSettingsSchema.safeParse({ awardPlaces: { all: MAX_AWARD_PLACES + 1 } }).success).toBe(false);
    expect(projectSettingsSchema.safeParse({ awardPlaces: { byItem: { 跳高: 0 } } }).success).toBe(false);
  });
});

describe('awardPlacesFor：項目 → 積分規則 → 全部 → 規則名次數', () => {
  const ind6 = rules[0];
  const team4 = rules[2];
  it('沒設定 = 積分規則的名次數', () => {
    expect(awardPlacesFor(undefined, '60M', ind6)).toBe(6);
    expect(awardPlacesFor({ byRule: {}, byItem: {} }, '4×100接力', team4)).toBe(4);
  });
  it('優先順序', () => {
    const c = { all: 5, byRule: { team4: 3 }, byItem: { 跳高: 8 } };
    expect(awardPlacesFor(c, '跳高', ind6)).toBe(8);
    expect(awardPlacesFor(c, '跳高', team4)).toBe(8);
    expect(awardPlacesFor(c, '4×100接力', team4)).toBe(3);
    expect(awardPlacesFor(c, '60M', ind6)).toBe(5);
  });
  it('單位：依單位的積分規則（個人 individual6、團體 team4、單位另選的規則）', () => {
    const c = { byRule: { individual4: 2 }, byItem: {} };
    expect(awardPlacesOfUnit({ item: '60M' }, null, rules)).toBe(6);
    expect(awardPlacesOfUnit({ item: '4×100接力' }, null, rules)).toBe(4);
    expect(awardPlacesOfUnit({ item: '60M' }, { ruleId: 'individual4' }, rules, c)).toBe(2);
    const custom: ScoringRule[] = [...rules, { id: 'r3', label: '前三名', points: [3, 2, 1] }];
    expect(awardPlacesOfUnit({ item: '跳遠' }, { ruleId: 'r3' }, custom)).toBe(3);
  });
});

describe('awards：列幾名與得分', () => {
  const d = def(throwUnit.id);
  it('沒給名次數 = 規則名次數（行為不變）', () => {
    expect(awards(d, throwUnit, rules).map((a) => [a.place, a.points])).toEqual([[1, 7], [2, 5], [3, 4], [4, 3], [5, 2], [6, 1]]);
  });
  it('取比較少：只列前幾名', () => {
    expect(awards(d, throwUnit, rules, 3).map((a) => a.classCode)).toEqual(['601', '602', '603']);
  });
  it('取比較多：超過積分名次的得 0 分；棄權不列', () => {
    expect(awards(d, throwUnit, rules, 10).map((a) => [a.place, a.points])).toEqual([
      [1, 7], [2, 5], [3, 4], [4, 3], [5, 2], [6, 1], [7, 0],
    ]);
  });
  it('同分：最後一個名次同分的都列', () => {
    const u = unit('6-60M-男-final', [row('a', '601', '8.1'), row('b', '602', '8.3'), row('c', '603', '8.3'), row('d', '604', '8.5')]);
    expect(awards(def(u.id), u, rules, 2).map((a) => [a.rowKey, a.place])).toEqual([['a', 1], ['b', 2], ['c', 2]]);
  });
  it('積分（總錦標）不受頒獎名單名次數影響', () => {
    const before = classPoints([def(throwUnit.id)], [throwUnit], rules);
    expect(before['601']).toMatchObject({ points: 7, gold: 1 });
    expect(before['607']).toBeUndefined();
  });
});

describe('成績公告 boardTable', () => {
  const d = def(runUnit.id);
  it('沒設定：前面列得分名次（行為不變）', () => {
    const t = boardTable(d, runUnit, rules);
    expect(t.main.map((r) => r.place)).toEqual([1, 2, 3, 4, 5, 6]);
    expect(t.rest.map((r) => r.key)).toEqual(['k7', 'k8']);
  });
  it('設定比較少：前面只列前幾名，其他名次照樣可以展開看；得分照舊', () => {
    const t = boardTable(d, runUnit, rules, { all: 3, byRule: {}, byItem: {} });
    expect(t.main.map((r) => r.place)).toEqual([1, 2, 3]);
    expect(t.rest.map((r) => [r.key, r.points])).toEqual([['k4', 3], ['k5', 2], ['k6', 1], ['k7', null], ['k8', null]]);
  });
  it('設定比較多：多列的名次沒有得分', () => {
    const t = boardTable(d, runUnit, rules, { byRule: {}, byItem: { '60M': 7 } });
    expect(t.main.map((r) => [r.place, r.points])).toEqual([[1, 7], [2, 5], [3, 4], [4, 3], [5, 2], [6, 1], [7, null]]);
  });
});

describe('頒獎名單 awardBatches', () => {
  const units = { [throwUnit.id]: throwUnit, [runUnit.id]: runUnit, [relayUnit.id]: relayUnit };
  const input = (awardPlaces?: SheetInput['awardPlaces']): SheetInput => ({
    defs: [def(throwUnit.id, '六男 壘球擲遠'), def(runUnit.id, '六男 60M'), def(relayUnit.id, '六女 4×100接力')],
    units,
    entries: [],
    drawCodes: {},
    classesByGrade: {},
    events: [],
    days: [],
    venues: [],
    rules,
    awardPlaces,
  });
  // 只看比賽項目（田徑總錦標另外測）
  const races = (i: SheetInput) => awardBatches(i)[0].units.filter((u) => !u.unitId.startsWith('champion-'));
  const counts = (i: SheetInput) => races(i).map((u) => [u.unitId, u.rows.length]);

  it('沒設定：個人 6 名、團體 4 名（行為不變）', () => {
    expect(counts(input())).toEqual([[throwUnit.id, 6], [runUnit.id, 6], [relayUnit.id, 4]]);
  });
  it('全部設 6：團體也列到第 6 名，第 5、6 名得 0 分', () => {
    const b = awardBatches(input({ all: 6, byRule: {}, byItem: {} }));
    expect(races(input({ all: 6, byRule: {}, byItem: {} })).map((u) => u.rows.length)).toEqual([6, 6, 6]);
    expect(b[0].units[2].rows.map((r) => r.points)).toEqual([10, 6, 4, 2, 0, 0]);
    expect(awardTable(b).rows.filter((r) => r[2] === '六女 4×100接力').map((r) => r[7])).toEqual(['10', '6', '4', '2', '—', '—']);
  });
  it('依規則、依項目個別改', () => {
    expect(counts(input({ byRule: { team4: 3 }, byItem: { 壘球擲遠: 5 } }))).toEqual([[throwUnit.id, 5], [runUnit.id, 6], [relayUnit.id, 3]]);
  });
});
