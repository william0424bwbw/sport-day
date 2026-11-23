import { describe, expect, it } from 'vitest';
import { DEFAULT_LANE_ORDER, finalLaneRuleOf, laneOrderError, laneOrderText, rankFinalLanes, rankLanesBlocked } from './laneRule';
import type { ResultRow } from './resultTypes';
import { projectSettingsSchema } from './schema';

const row = (key: string, mark = '', extra: Partial<ResultRow> = {}): ResultRow => ({
  key, classCode: `6${key.padStart(2, '0')}`.slice(0, 3), heat: null, lane: null, mark, status: '', place: null, ...extra,
});
/** 預賽：key 1～n，成績 8.1、8.2…（1 最快） */
const heatOf = (n: number) => Array.from({ length: n }, (_, i) => row(String(i + 1), `8.${i + 1}`));
/** 決賽名單（亂序，模擬名單順序） */
const finalOf = (keys: string[]) => keys.map((k) => row(k));
const laneOf = (rows: ResultRow[], key: string) => rows.find((r) => r.key === key)?.lane;

describe('laneOrderError', () => {
  it('預設規則沒問題', () => {
    expect(laneOrderError([...DEFAULT_LANE_ORDER])).toBeNull();
    expect(laneOrderError([1])).toBeNull();
  });
  it('每一道只能用一次', () => {
    expect(laneOrderError([3, 4, 3])).toBe('第 1 名和第 3 名都排在第 3 道，每一道只能用一次。');
  });
  it('道次要是 1～12 的整數、至少一個名次', () => {
    expect(laneOrderError([])).toBe('至少要排 1 個名次。');
    expect(laneOrderError('3,4')).toBe('至少要排 1 個名次。');
    expect(laneOrderError([3, 0])).toBe('第 2 名的道次要是 1～12。');
    expect(laneOrderError([13])).toBe('第 1 名的道次要是 1～12。');
    expect(laneOrderError([2.5])).toBe('第 1 名的道次要是 1～12。');
    expect(laneOrderError(Array.from({ length: 13 }, (_, i) => i + 1))).toBe('最多 12 個名次。');
  });
});

describe('finalLaneRuleOf', () => {
  it('沒設定：依名次、3 4 2 5 1 6', () => {
    expect(finalLaneRuleOf(undefined)).toEqual({ mode: 'rank', order: [3, 4, 2, 5, 6, 1] });
    expect(finalLaneRuleOf({})).toEqual({ mode: 'rank', order: [3, 4, 2, 5, 6, 1] });
  });
  it('讀設定；不合格的順序用預設', () => {
    expect(finalLaneRuleOf({ finalLaneRule: { mode: 'draw', order: [4, 3, 5, 2] } })).toEqual({ mode: 'draw', order: [4, 3, 5, 2] });
    expect(finalLaneRuleOf({ finalLaneRule: { mode: 'x', order: [3, 3] } })).toEqual({ mode: 'rank', order: [3, 4, 2, 5, 6, 1] });
  });
  it('規則文字', () => {
    expect(laneOrderText([3, 4, 2])).toBe('第1名→3道、第2名→4道、第3名→2道');
  });
});

describe('settings schema：finalLaneRule、resultsPublicPlaces', () => {
  const ok = (settings: unknown) => projectSettingsSchema.safeParse(settings).success;
  it('合格', () => {
    expect(ok({ finalLaneRule: { mode: 'rank', order: [3, 4, 2, 5, 6, 1] } })).toBe(true);
    expect(ok({ finalLaneRule: { mode: 'draw' } })).toBe(true);
    expect(ok({ resultsPublicPlaces: 3 })).toBe(true);
    expect(ok({ resultsPublicPlaces: 'all' })).toBe(true);
  });
  it('不合格', () => {
    expect(ok({ finalLaneRule: { order: [3, 3] } })).toBe(false);
    expect(ok({ finalLaneRule: { order: [0, 1] } })).toBe(false);
    expect(ok({ finalLaneRule: { order: [] } })).toBe(false);
    expect(ok({ finalLaneRule: { mode: 'random' } })).toBe(false);
    expect(ok({ resultsPublicPlaces: 0 })).toBe(false);
    expect(ok({ resultsPublicPlaces: 2.5 })).toBe(false);
    expect(ok({ resultsPublicPlaces: '6' })).toBe(false);
  });
});

describe('rankFinalLanes', () => {
  it('預設規則（學校競賽規則 3-4-2-5-6-1）：第1名→3道、第2名→4道、第3名→2道、第4名→5道、第5名→6道、第6名→1道', () => {
    const res = rankFinalLanes('60M', heatOf(8), finalOf(['4', '1', '6', '2', '5', '3']), DEFAULT_LANE_ORDER);
    expect(res.rows.map((r) => [r.key, r.heat, r.lane])).toEqual([
      ['6', null, 1],
      ['3', null, 2],
      ['1', null, 3],
      ['2', null, 4],
      ['4', null, 5],
      ['5', null, 6],
    ]);
    expect(res.ties).toEqual([]);
    expect(res.unranked).toEqual([]);
  });

  it('人數少於道數：只用前面的規則', () => {
    const res = rankFinalLanes('60M', heatOf(3), finalOf(['3', '1', '2']), DEFAULT_LANE_ORDER);
    expect([laneOf(res.rows, '1'), laneOf(res.rows, '2'), laneOf(res.rows, '3')]).toEqual([3, 4, 2]);
  });

  it('自訂規則', () => {
    const res = rankFinalLanes('60M', heatOf(4), finalOf(['1', '2', '3', '4']), [4, 3, 5, 2]);
    expect(res.rows.map((r) => [r.key, r.lane])).toEqual([
      ['4', 2],
      ['2', 3],
      ['1', 4],
      ['3', 5],
    ]);
  });

  it('預賽同名次：依分組先後（競賽規則），前面組別的排前面', () => {
    const heat = [row('1', '8.1', { heat: 1 }), row('2', '8.3', { heat: 1 }), row('3', '8.3', { heat: 2 }), row('4', '8.5', { heat: 2 })];
    // 3 在決賽名單上比 2 前面，但 2 是第 1 組 → 2 排第 2 名的道（4 道）
    const res = rankFinalLanes('60M', heat, finalOf(['1', '3', '2', '4']), DEFAULT_LANE_ORDER);
    expect([laneOf(res.rows, '1'), laneOf(res.rows, '2'), laneOf(res.rows, '3'), laneOf(res.rows, '4')]).toEqual([3, 4, 2, 5]);
    expect(res.ties).toEqual([['2', '3']]);
  });

  it('預賽同名次、同一組（或沒有組別）：依決賽名單原本的順序排，列在 ties', () => {
    const heat = [row('1', '8.1'), row('2', '8.3'), row('3', '8.3'), row('4', '8.5')];
    const res = rankFinalLanes('60M', heat, finalOf(['1', '3', '2', '4']), DEFAULT_LANE_ORDER);
    // 3 在名單上比 2 前面 → 3 排第 2 名的道（4 道）
    expect([laneOf(res.rows, '1'), laneOf(res.rows, '3'), laneOf(res.rows, '2'), laneOf(res.rows, '4')]).toEqual([3, 4, 2, 5]);
    expect(res.ties).toEqual([['3', '2']]);
  });

  it('田賽成績越大越前面（一樣依預賽名次）', () => {
    const heat = [row('1', '3.10'), row('2', '3.50')];
    const res = rankFinalLanes('跳遠', heat, finalOf(['1', '2']), DEFAULT_LANE_ORDER);
    expect([laneOf(res.rows, '2'), laneOf(res.rows, '1')]).toEqual([3, 4]);
  });

  it('預賽找不到名次的人排在最後', () => {
    const res = rankFinalLanes('60M', heatOf(2), finalOf(['x', '2', '1']), DEFAULT_LANE_ORDER);
    expect([laneOf(res.rows, '1'), laneOf(res.rows, '2'), laneOf(res.rows, 'x')]).toEqual([3, 4, 2]);
    expect(res.unranked).toEqual(['x']);
  });

  it('人數比規則多：平均分組，第 1 組是名次最前面的', () => {
    const res = rankFinalLanes('60M', heatOf(8), finalOf(['1', '2', '3', '4', '5', '6', '7', '8']), DEFAULT_LANE_ORDER);
    const h1 = res.rows.filter((r) => r.heat === 1).map((r) => r.key).sort();
    const h2 = res.rows.filter((r) => r.heat === 2).map((r) => r.key).sort();
    expect(h1).toEqual(['1', '2', '3', '4']);
    expect(h2).toEqual(['5', '6', '7', '8']);
    expect(laneOf(res.rows, '1')).toBe(3);
    expect(laneOf(res.rows, '5')).toBe(3);
    expect(laneOf(res.rows, '8')).toBe(5);
  });

  it('不合格的規則用預設；成績、狀態不動', () => {
    const final = [row('1', '', { status: 'DNS' }), row('2')];
    const res = rankFinalLanes('60M', heatOf(2), final, [3, 3]);
    expect(res.rows.find((r) => r.key === '1')).toMatchObject({ lane: 3, status: 'DNS' });
  });
});

describe('rankLanesBlocked', () => {
  const heat = { rows: heatOf(2) };
  it('可以排', () => {
    expect(rankLanesBlocked({ status: 'draft' }, finalOf(['1', '2']), heat)).toBeNull();
    expect(rankLanesBlocked(undefined, finalOf(['1', '2']), heat)).toBeNull();
  });
  it('不能排的原因', () => {
    expect(rankLanesBlocked({ status: 'published' }, finalOf(['1']), heat)).toContain('已經公布');
    expect(rankLanesBlocked(undefined, [row('1', '8.0')], heat)).toContain('已經有決賽成績');
    expect(rankLanesBlocked(undefined, [], heat)).toContain('還沒有決賽名單');
    expect(rankLanesBlocked(undefined, finalOf(['1']), undefined)).toContain('預賽還沒有成績');
    expect(rankLanesBlocked(undefined, finalOf(['1']), { rows: [row('1')] })).toContain('預賽還沒有成績');
  });
});
