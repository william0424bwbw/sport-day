import { describe, expect, it } from 'vitest';
import { drawBlocks, randomDraw } from './draw';
import { heatDrawShow, mergeGradeCodes, orderBlocks } from './heatDrawShow';
import type { RosterEntry } from './roster';

const entry = (classCode: string, item: string, gender: '男' | '女', slot: number): RosterEntry => ({
  id: `${classCode}-${item}-${gender}-${slot}`,
  classCode,
  grade: Number(classCode[0]),
  item,
  gender,
  slot,
  reserve: false,
  seat: null,
  name: '假名',
});
const seeded = (seed: number) => () => ((seed = (seed * 16807) % 2147483647) / 2147483647);

const classes = (grade: number) => [1, 2, 3].map((n) => `${grade}0${n}`);
const roster = [5, 6].flatMap((g) =>
  classes(g).flatMap((c) => ['60M', '100M'].flatMap((it) => (['男', '女'] as const).flatMap((s) => [entry(c, it, s, 1), entry(c, it, s, 2)]))),
);
const blocks = [6, 5].flatMap((g) => drawBlocks(g, classes(g), roster, []));

describe('orderBlocks', () => {
  it('依年級：年級小的先，同年級 60M → 100M、男 → 女', () => {
    expect(orderBlocks(blocks, 'grade').map((b) => b.key)).toEqual([
      '5-60M-男', '5-60M-女', '5-100M-男', '5-100M-女',
      '6-60M-男', '6-60M-女', '6-100M-男', '6-100M-女',
    ]);
  });
  it('依項目：60M 各年級 → 100M 各年級', () => {
    expect(orderBlocks(blocks, 'item').map((b) => b.key)).toEqual([
      '5-60M-男', '5-60M-女', '6-60M-男', '6-60M-女',
      '5-100M-男', '5-100M-女', '6-100M-男', '6-100M-女',
    ]);
  });
});

describe('heatDrawShow', () => {
  it('和電腦抽一樣的結果（同一組亂數），依組道排好，各年級分開', () => {
    const res = heatDrawShow(blocks, 5, roster, { order: 'item', random: seeded(7) });
    expect(res.sections.map((s) => s.block.key)).toEqual(orderBlocks(blocks, 'item').map((b) => b.key));
    // 依同樣的順序、同一組亂數逐塊電腦抽，結果相同
    const rnd = seeded(7);
    for (const s of res.sections) {
      const expected = randomDraw(s.block, 5, roster, { random: rnd });
      const got = Object.fromEntries(s.cells.map((c) => [c.id, c.heat === null ? `${c.lane}` : `${c.heat}-${c.lane}`]));
      expect(got).toEqual(expected);
      const order = s.cells.map((c) => (c.heat ?? 0) * 100 + c.lane);
      expect(order).toEqual([...order].sort((a, b) => a - b));
    }
    expect(Object.keys(res.codesByGrade).sort()).toEqual(['5', '6']);
    expect(Object.keys(res.codesByGrade[6])).toHaveLength(4 * 6);
    expect(Object.keys(res.codesByGrade[6]).every((id) => id.startsWith('6'))).toBe(true);
  });
});

describe('mergeGradeCodes', () => {
  it('這次抽的塊整塊換掉，別塊、別年級不動', () => {
    const saved = { '601-60M-男-1': '1-1', '601-60M-男-2': '2-2', '601-100M-男-1': '1-3', '501-60M-男-1': '1-4' };
    const out = mergeGradeCodes(saved, 6, ['601-60M-男-1', '601-60M-男-2'], { '601-60M-男-1': '2-5' });
    expect(out).toEqual({ '601-60M-男-1': '2-5', '601-100M-男-1': '1-3' });
  });
});
