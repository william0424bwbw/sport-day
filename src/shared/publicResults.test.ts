import { describe, expect, it } from 'vitest';
import { DEFAULT_SCORING_RULES } from './competition';
import { capPublicUnit, capPublicUnits, publicPlacesOf, publicPlacesText } from './publicResults';
import { boardTable, championBoard } from './resultBoard';
import { awards, classPoints, rankRows, type UnitDef } from './results';
import type { ResultRow, ResultUnit } from './resultTypes';

const rules = DEFAULT_SCORING_RULES;
const row = (key: string, classCode: string, mark: string, extra: Partial<ResultRow> = {}): ResultRow => ({
  key, classCode, heat: null, lane: 1, mark, status: '', place: null, ...extra,
});
const unit = (id: string, rows: ResultRow[], extra: Partial<ResultUnit> = {}): ResultUnit => ({
  id, status: 'published', ruleId: null, qualifyN: null, rows, photos: [], updatedAt: 1, updatedBy: 'admin', publishedAt: 1, ...extra,
});
const def = (id: string): UnitDef => {
  const [g, item, gender, round] = id.split('-');
  return { id, grade: Number(g), item, gender: gender as UnitDef['gender'], round: round as UnitDef['round'], label: id };
};
/** 10 人的 60M：k1 最快（8.01）… k10 最慢；班級 601～610 */
const ten = () => Array.from({ length: 10 }, (_, i) => row(`k${i + 1}`, `6${String(i + 1).padStart(2, '0')}`, `8.${String(i + 1).padStart(2, '0')}`));
const placesOf = (u: ResultUnit) => {
  const ranks = rankRows('60M', u.rows);
  return Object.fromEntries(u.rows.map((r) => [r.key, ranks[r.key].place]));
};

/** 第 1～n 名 */
const top = (n: number) => Array.from({ length: n }, (_, i) => i + 1);

describe('publicPlacesOf', () => {
  it('沒設定 = 第 1～6 名；舊的數字 N = 前 N 名；all = 全部', () => {
    expect(publicPlacesOf(undefined)).toEqual([1, 2, 3, 4, 5, 6]);
    expect(publicPlacesOf({ resultsPublicPlaces: 3 })).toEqual([1, 2, 3]);
    expect(publicPlacesOf({ resultsPublicPlaces: 'all' })).toBeNull();
    expect(publicPlacesOf({ resultsPublicPlaces: 0 })).toEqual([1, 2, 3, 4, 5, 6]);
    expect(publicPlacesOf({ resultsPublicPlaces: '3' })).toEqual([1, 2, 3, 4, 5, 6]);
  });
  it('勾選的名次：排好、去掉重複；不合格的用預設', () => {
    expect(publicPlacesOf({ resultsPublicPlaces: [7, 1, 2, 3, 4, 5, 6] })).toEqual([1, 2, 3, 4, 5, 6, 7]);
    expect(publicPlacesOf({ resultsPublicPlaces: [1, 3] })).toEqual([1, 3]);
    expect(publicPlacesOf({ resultsPublicPlaces: [] })).toEqual([1, 2, 3, 4, 5, 6]);
    expect(publicPlacesOf({ resultsPublicPlaces: [0, 2] })).toEqual([1, 2, 3, 4, 5, 6]);
  });
  it('說法：連續從 1 開始寫「前 N 名」，否則列出名次', () => {
    expect(publicPlacesText([1, 2, 3, 4, 5, 6, 7])).toBe('前 7 名');
    expect(publicPlacesText([1, 2, 3, 5])).toBe('第 1、2、3、5 名');
  });
});

describe('capPublicUnit：只勾某些名次', () => {
  it('沒勾的名次拿掉（例如只勾 1、2、3、5）', () => {
    const u = capPublicUnit(unit('6-60M-男-final', ten()), [1, 2, 3, 5], rules);
    expect(u.rows.find((r) => r.key === 'k4')).toMatchObject({ mark: '' });
    expect(u.rows.find((r) => r.key === 'k5')!.mark).toBe('8.05');
    expect(u.rows.find((r) => r.key === 'k6')).toMatchObject({ mark: '' });
  });
});

describe('capPublicUnit：決賽', () => {
  it('前 6 名完整；後面的成績、名次都拿掉（組道、班級留著）', () => {
    const u = capPublicUnit(unit('6-60M-男-final', ten()), top(6), rules);
    expect(u.rows.slice(0, 6).map((r) => r.mark)).toEqual(['8.01', '8.02', '8.03', '8.04', '8.05', '8.06']);
    for (const r of u.rows.slice(6)) expect(r).toMatchObject({ mark: '', status: '', place: null, lane: 1 });
    expect(u.rows.map((r) => r.classCode)).toEqual(ten().map((r) => r.classCode));
    expect(JSON.stringify(u)).not.toContain('8.07');
  });

  it('名次不變（前端照樣用 rankRows 算）', () => {
    const before = placesOf(unit('6-60M-男-final', ten()));
    const after = placesOf(capPublicUnit(unit('6-60M-男-final', ten()), top(6), rules));
    for (let i = 1; i <= 6; i++) expect(after[`k${i}`]).toBe(before[`k${i}`]);
    for (let i = 7; i <= 10; i++) expect(after[`k${i}`]).toBeNull();
  });

  it('同名次跨過第 N 名：同名次的都留', () => {
    const rows = ten().map((r) => (r.key === 'k7' ? { ...r, mark: '8.06' } : r));
    const u = capPublicUnit(unit('6-60M-男-final', rows), top(6), rules);
    expect(placesOf(u).k6).toBe(6);
    expect(placesOf(u).k7).toBe(6);
    expect(u.rows.find((r) => r.key === 'k7')!.mark).toBe('8.06');
  });

  it('棄權、犯規（沒有名次）的狀態也拿掉', () => {
    const rows = [row('a', '601', '8.1'), row('b', '602', '', { status: 'DQ' })];
    const u = capPublicUnit(unit('6-60M-男-final', rows), top(6), rules);
    expect(u.rows[1]).toMatchObject({ status: '', mark: '' });
  });

  it('手動名次照樣保留', () => {
    const rows = [row('a', '601', '8.1', { place: 2 }), row('b', '602', '8.1', { place: 1 }), row('c', '603', '8.5')];
    const u = capPublicUnit(unit('6-60M-男-final', rows), top(3), rules);
    expect(placesOf(u)).toEqual({ a: 2, b: 1, c: 3 });
  });

  it('N 比積分名次少：積分名次內只留名次（不給成績），總錦標、得獎照樣算得對', () => {
    const full = unit('6-60M-男-final', ten());
    const u = capPublicUnit(full, top(3), rules);
    expect(u.rows.find((r) => r.key === 'k5')).toMatchObject({ mark: '', place: 5 });
    expect(u.rows.find((r) => r.key === 'k7')).toMatchObject({ mark: '', place: null });
    expect(JSON.stringify(u.rows.slice(3))).not.toMatch(/8\.\d/);
    const d = def('6-60M-男-final');
    expect(classPoints([d], [u], rules)).toEqual(classPoints([d], [full], rules));
    expect(awards(d, u, rules).map((a) => [a.place, a.classCode])).toEqual(awards(d, full, rules).map((a) => [a.place, a.classCode]));
    expect(championBoard(6, [d], [u], rules, []).ranking).toEqual(championBoard(6, [d], [full], rules, []).ranking);
  });

  it('頒獎名單取的名次比積分名次多：頒獎名次內也只留名次', () => {
    const u = capPublicUnit(unit('6-60M-男-final', ten()), top(3), rules, { all: 8, byRule: {}, byItem: {} });
    expect(u.rows.find((r) => r.key === 'k8')).toMatchObject({ mark: '', place: 8 });
    expect(u.rows.find((r) => r.key === 'k9')).toMatchObject({ mark: '', place: null });
  });
});

describe('capPublicUnit：預賽', () => {
  it('晉級的人一定完整（就算超過 N）；沒晉級的只留前 N 名', () => {
    const heat = unit('6-60M-男-heat', ten(), { qualifyN: 8 });
    const u = capPublicUnit(heat, top(3), rules);
    expect(u.rows.slice(0, 8).every((r) => r.mark !== '')).toBe(true);
    expect(u.rows.slice(8).every((r) => r.mark === '' && r.place === null)).toBe(true);
    const u6 = capPublicUnit(unit('6-60M-男-heat', ten(), { qualifyN: 4 }), top(6), rules);
    expect(u6.rows.filter((r) => r.mark !== '').map((r) => r.key)).toEqual(['k1', 'k2', 'k3', 'k4', 'k5', 'k6']);
  });

  it('最後一個晉級名額同分：同分的都留', () => {
    const rows = ten().map((r) => (r.key === 'k5' ? { ...r, mark: '8.04' } : r));
    const u = capPublicUnit(unit('6-60M-男-heat', rows, { qualifyN: 4 }), top(3), rules);
    expect(u.rows.find((r) => r.key === 'k5')!.mark).toBe('8.04');
    expect(u.rows.find((r) => r.key === 'k6')!.mark).toBe('');
  });
});

describe('capPublicUnits', () => {
  it('導師也看得到每個人的成績：伺服器原樣送出（名次只在畫面上標勾選的）', () => {
    const units = [unit('6-60M-男-final', ten())];
    expect(capPublicUnits(units, undefined)).toBe(units);
    expect(capPublicUnits(units, { resultsPublicPlaces: [1, 2, 3] })).toBe(units);
  });
});

describe('boardTable 的 publicPlaces（導師畫面）', () => {
  it('決賽：上段列勾選的名次；下段全部選手依成績記錄表順序、都有成績，只標勾選的名次', () => {
    // 成績倒過來：第 10 號最快（第 1 名）
    const rows = ten().map((r, i) => ({ ...r, mark: '8.' + String(20 - i).padStart(2, '0') }));
    const t = boardTable(def('6-60M-男-final'), unit('6-60M-男-final', rows), rules, undefined, top(6));
    expect(t.restIsAll).toBe(true);
    expect(t.main.map((r) => r.place)).toEqual([1, 2, 3, 4, 5, 6]);
    expect(t.main[0].key).toBe('k10');
    // 下段：k1～k10 原本順序，每個人都有成績
    expect(t.rest.map((r) => r.key)).toEqual(ten().map((r) => r.key));
    expect(t.rest.every((r) => r.mark !== '')).toBe(true);
    // k10 是第 1 名（標名次）；k1 是第 10 名（不標）
    expect(t.rest.find((r) => r.key === 'k10')!.place).toBe(1);
    expect(t.rest.find((r) => r.key === 'k1')!.place).toBeNull();
    expect(t.rest.filter((r) => r.place !== null).length).toBe(6);
  });
  it('只勾 1、2、3：上段 3 人，下段只標這 3 個名次', () => {
    const t = boardTable(def('6-60M-男-final'), unit('6-60M-男-final', ten()), rules, undefined, top(3));
    expect(t.main.map((r) => r.place)).toEqual([1, 2, 3]);
    expect(t.rest.map((r) => r.place)).toEqual([1, 2, 3, null, null, null, null, null, null, null]);
  });
  it('預賽：上段晉級者；下段全部選手、標晉級', () => {
    const t = boardTable(def('6-60M-男-heat'), unit('6-60M-男-heat', ten(), { qualifyN: 4 }), rules, undefined, top(6));
    expect(t.main.map((r) => r.key)).toEqual(['k1', 'k2', 'k3', 'k4']);
    expect(t.rest).toHaveLength(10);
    expect(t.rest.filter((r) => r.qualified).map((r) => r.key)).toEqual(['k1', 'k2', 'k3', 'k4']);
  });
  it('沒給 publicPlaces（管理者）：全部', () => {
    const t = boardTable(def('6-60M-男-final'), unit('6-60M-男-final', ten()), rules);
    expect(t.main.length + t.rest.length).toBe(10);
  });
});
