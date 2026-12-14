import { describe, expect, it } from 'vitest';
import { awardOrderOf, awardScriptsOf, awardScriptsSchema, newHostId, callingUnit, mergeBatchOrder, nextUnit, orderBatches, orderUnits, planFromList, readyQueue, type AwardProgress } from './awardProgress';

const u = (unitId: string, published = true) => ({ unitId, published });
const p = (entries: Record<string, '' | 'calling' | 'done'>): AwardProgress =>
  Object.fromEntries(Object.entries(entries).map(([k, status]) => [k, { status, arrived: [], updatedAt: 0, updatedBy: null }]));

describe('頒獎順序與進度（P11）', () => {
  it('依設定排：有列的照順序，沒列的照原本順序排在後面', () => {
    const list = [u('a'), u('b'), u('c'), u('d')];
    expect(orderUnits(list, ['c', 'a']).map((x) => x.unitId)).toEqual(['c', 'a', 'b', 'd']);
    expect(orderUnits(list, undefined).map((x) => x.unitId)).toEqual(['a', 'b', 'c', 'd']);
    expect(orderUnits(list, ['gone', 'b']).map((x) => x.unitId)).toEqual(['b', 'a', 'c', 'd']);
  });

  it('頒獎中、下一項：跳過已頒、還沒公布的；從頒獎中的下一個往後找，找不到再從頭', () => {
    const list = [u('a'), u('b', false), u('c'), u('d')];
    expect(callingUnit(p({}))).toBeNull();
    expect(nextUnit(list, p({}))).toBe('a');
    expect(nextUnit(list, p({ a: 'calling' }))).toBe('c');
    expect(nextUnit(list, p({ a: 'done', c: 'calling' }))).toBe('d');
    expect(nextUnit(list, p({ d: 'calling' }))).toBe('a');
    expect(nextUnit(list, p({ a: 'done', c: 'done', d: 'calling' }))).toBeNull();
  });

  it('三區：待頒有項目時，下一項 = 待頒排第一的（檢錄組排的順序）；別天的待頒不算', () => {
    const list = [u('a'), u('b'), u('c'), u('d')];
    const prog: AwardProgress = {
      a: { status: 'calling', arrived: [], updatedAt: 0, updatedBy: null },
      c: { status: 'ready', arrived: [], queuePos: 2, updatedAt: 0, updatedBy: null },
      d: { status: 'ready', arrived: [], queuePos: 1, updatedAt: 0, updatedBy: null },
      x: { status: 'ready', arrived: [], queuePos: 0, updatedAt: 0, updatedBy: null },
    };
    expect(readyQueue(prog)).toEqual(['x', 'd', 'c']);
    expect(nextUnit(list, prog)).toBe('d');
    // 待頒清空：照原本的順序
    expect(nextUnit(list, { a: prog.a })).toBe('b');
  });

  it('設定讀取：看不懂的略過', () => {
    expect(awardOrderOf({ awardOrder: { e1: ['a', 3, 'b'], bad: 'x' } })).toEqual({ e1: ['a', 'b'] });
    expect(awardOrderOf(undefined)).toEqual({});
  });
});

describe('整天的頒獎安排（拖到別的梯次）', () => {
  const b = (key: string) => ({ kind: 'batch' as const, key });
  const x = (unitId: string, batchKey: string) => ({ kind: 'unit' as const, unitId, batchKey });
  const before = [b('e1'), x('a', 'e1'), x('b', 'e1'), b('e2'), x('c', 'e2')];

  it('同一梯次換順序', () => {
    expect(planFromList(before, [b('e1'), x('b', 'e1'), x('a', 'e1'), b('e2'), x('c', 'e2')])).toEqual({ order: { e1: ['b', 'a'], e2: ['c'] }, moved: [] });
  });

  it('拖到下一個梯次：記下換梯次', () => {
    expect(planFromList(before, [b('e1'), x('a', 'e1'), b('e2'), x('b', 'e1'), x('c', 'e2')])).toEqual({
      order: { e1: ['a'], e2: ['b', 'c'] },
      moved: [{ unitId: 'b', batchKey: 'e2' }],
    });
  });

  it('拖到最上面 = 第一個梯次', () => {
    expect(planFromList(before, [x('c', 'e2'), b('e1'), x('a', 'e1'), x('b', 'e1'), b('e2')])?.moved).toEqual([{ unitId: 'c', batchKey: 'e1' }]);
  });

  it('拖梯次標題換先後：整個梯次連項目一起搬，項目不換梯次', () => {
    expect(planFromList(before, [x('a', 'e1'), x('b', 'e1'), b('e2'), b('e1'), x('c', 'e2')])).toEqual({
      order: { e1: ['a', 'b'], e2: ['c'] },
      moved: [],
      batchOrder: ['e2', 'e1'],
    });
  });

  it('梯次先後：有列的照順序；併進其他天', () => {
    expect(orderBatches([{ key: 'e1' }, { key: 'e2' }, { key: 'e3' }], ['e3', 'e1']).map((x) => x.key)).toEqual(['e3', 'e1', 'e2']);
    expect(mergeBatchOrder(['d1a', 'e1', 'e2'], ['e1', 'e2'], ['e2', 'e1'])).toEqual(['d1a', 'e2', 'e1']);
  });
});

describe('司儀稿：一天好幾位主持人', () => {
  it('舊資料一段文字讀成一位「主持人」，空白略過', () => {
    expect(awardScriptsOf({ awardScripts: { d1: '開場', d2: '  ' } })).toEqual({ d1: [{ id: 'host-1', name: '主持人', text: '開場' }] });
  });
  it('新格式照讀，新 id 不重複，schema 兩種都收', () => {
    const hosts = [
      { id: 'host-1', name: '上午場', text: 'A' },
      { id: 'host-3', name: '下午場', text: '' },
    ];
    expect(awardScriptsOf({ awardScripts: { d1: hosts } })).toEqual({ d1: hosts });
    expect(newHostId(hosts)).toBe('host-4');
    expect(newHostId([{ id: 'host-2', name: '', text: '' }])).toBe('host-3');
    expect(awardScriptsSchema.safeParse({ d1: hosts, d2: '舊的' }).success).toBe(true);
    expect(awardScriptsSchema.safeParse({ d1: Array.from({ length: 9 }, (_, i) => ({ id: `h${i}`, name: '', text: '' })) }).success).toBe(false);
  });
});
