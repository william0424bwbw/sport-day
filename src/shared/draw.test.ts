import { describe, expect, it } from 'vitest';
import {
  assignHeats,
  checkDraws,
  drawBlocks,
  drawId,
  drawIdOfEntry,
  drawRowName,
  drawText,
  fieldOrderNo,
  heatPinsOf,
  heatSizes,
  laneListText,
  lanesForSize,
  lanesOf,
  laneUsageOf,
  parseDrawCode,
  randomDraw,
} from './draw';
import type { RosterEntry } from './roster';
import type { ScheduleEvent } from './types';

const entry = (classCode: string, item: string, gender: '男' | '女', slot: number): RosterEntry => ({
  id: `${classCode}-${item}-${gender}-${slot}`,
  classCode,
  grade: Number(classCode[0]),
  item,
  gender,
  slot,
  reserve: item === '4×100接力' && slot > 4,
  seat: null,
  name: '假名',
});
const named = (classCode: string, item: string, gender: '男' | '女', slot: number, name: string) => ({ ...entry(classCode, item, gender, slot), name });

const ev = (title: string, audienceIds?: string[]): ScheduleEvent =>
  ({ id: title, dateId: 'd1', venueIds: [], startMin: 480, endMin: 540, title, ...(audienceIds ? { audienceIds } : {}) }) as unknown as ScheduleEvent;

describe('parseDrawCode', () => {
  it('接受各種寫法', () => {
    expect(parseDrawCode('1-5')).toEqual({ heat: 1, lane: 5 });
    expect(parseDrawCode(' 2－3 ')).toEqual({ heat: 2, lane: 3 });
    expect(parseDrawCode('3 4')).toEqual({ heat: 3, lane: 4 });
    expect(parseDrawCode('15')).toEqual({ heat: 1, lane: 5 });
    expect(parseDrawCode('１-２')).toEqual({ heat: 1, lane: 2 });
    expect(parseDrawCode('4')).toEqual({ heat: null, lane: 4 });
    expect(parseDrawCode('')).toBeNull();
    expect(parseDrawCode('abc')).toBe('invalid');
    expect(parseDrawCode('123')).toBe('invalid');
  });

  it('給老師看的寫法', () => {
    expect(drawText('1-5')).toBe('第1組第5道');
    expect(drawText('3')).toBe('第3道');
    expect(drawText('')).toBeNull();
  });
});

describe('drawBlocks', () => {
  it('依名單有報的項目，個人徑賽一個項目＋性別一塊（一班兩格）、接力一塊，賽程有大隊接力就加上', () => {
    const entries = [entry('601', '60M', '男', 1), entry('601', '4×100接力', '女', 1), entry('601', '跳高', '男', 1)];
    const blocks = drawBlocks(6, ['601', '602'], entries, [ev('六年級 大隊接力')]);
    expect(blocks.map((b) => b.label)).toEqual(['六男 60M', '六女 60M', '六男 4×100接力', '六女 4×100接力', '六年級 大隊接力']);
    expect(blocks[0].rows.map((r) => r.id)).toEqual(['601-60M-男-1', '601-60M-男-2', '602-60M-男-1', '602-60M-男-2']);
    expect(blocks[2].rows.map((r) => r.id)).toEqual(['601-4×100接力-男-1', '602-4×100接力-男-1']);
    expect(blocks[4].rows.map((r) => r.id)).toEqual(['601-大隊接力-全-1', '602-大隊接力-全-1']);
  });

  it('沒有名單時用預設項目；低年級沒有徑賽抽籤', () => {
    expect(drawBlocks(5, ['501'], [], []).map((b) => b.item)).toContain('4×100接力');
    expect(drawBlocks(1, ['101'], [], [])).toEqual([]);
  });

  it('選手對到抽籤格：個人看名額，接力整班一格，田賽不用', () => {
    expect(drawIdOfEntry(entry('601', '60M', '男', 2))).toBe('601-60M-男-2');
    expect(drawIdOfEntry(entry('601', '4×100接力', '女', 6))).toBe('601-4×100接力-女-1');
    expect(drawIdOfEntry(entry('601', '跳高', '男', 1))).toBeNull();
  });

  it('抽籤表上的姓名：個人徑賽有名字，接力沒有（不會拿第 1 棒的名字）', () => {
    const entries = [named('601', '60M', '男', 1, '王小一'), named('601', '60M', '男', 2, '許小二'), named('601', '4×100接力', '男', 1, '陳第一')];
    const byId = new Map(entries.map((e) => [e.id, e]));
    const [run, , relay] = drawBlocks(6, ['601'], entries, []);
    expect(run.rows.map((r) => drawRowName(run, r, byId))).toEqual(['王小一', '許小二']);
    expect(drawRowName(relay, relay.rows[0], byId)).toBeNull();
  });
});

describe('各組人數用哪幾道', () => {
  it('預設：6 道時 6 人 1～6、5 人 1～5、4 人 2～5、3 人 2～4、2 人 3～4、1 人第 3 道', () => {
    expect([6, 5, 4, 3, 2, 1].map((n) => lanesForSize(n, 6))).toEqual([
      [1, 2, 3, 4, 5, 6],
      [1, 2, 3, 4, 5],
      [2, 3, 4, 5],
      [2, 3, 4],
      [3, 4],
      [3],
    ]);
  });

  it('設定可以改；不合理的設定（數量不對、超過道數）用預設', () => {
    expect(lanesForSize(4, 6, { '4': [1, 2, 3, 4] })).toEqual([1, 2, 3, 4]);
    expect(lanesForSize(4, 6, { '4': [1, 2, 3] })).toEqual([2, 3, 4, 5]);
    expect(lanesForSize(2, 6, { '2': [6, 7] })).toEqual([3, 4]);
    expect(laneUsageOf({ drawLaneUsage: { '5': [2, 3, 4, 5, 6], '3': [1, 1, 2], x: [1] } })).toEqual({ '5': [2, 3, 4, 5, 6] });
    expect(laneUsageOf(undefined)).toEqual({});
    expect(laneListText([2, 3, 4, 5])).toBe('第 2～5 道');
    expect(laneListText([3])).toBe('第 3 道');
    expect(laneListText([1, 3])).toBe('第 1、3 道');
  });

  it('各組人數盡量平均：22 人 6 道 → 6、6、5、5', () => {
    expect(heatSizes(22, 6)).toEqual([6, 6, 5, 5]);
    expect(heatSizes(24, 6)).toEqual([6, 6, 6, 6]);
    expect(heatSizes(7, 6)).toEqual([4, 3]);
    expect(heatSizes(0, 6)).toEqual([]);
  });
});

describe('checkDraws', () => {
  const entries = [entry('601', '60M', '男', 1), entry('602', '60M', '男', 1), entry('603', '60M', '男', 2)];
  const blocks = drawBlocks(6, ['601', '602', '603'], entries, []).filter((b) => b.item === '60M' && b.gender === '男');

  it('同一組同一道兩班都標紅、道次超過範圍、看不懂', () => {
    const { issues, errors } = checkDraws(blocks, { '601-60M-男-1': '1-3', '602-60M-男-1': '1-3', '603-60M-男-2': '3-9' }, 5, entries);
    expect(issues['601-60M-男-1'].message).toContain('602');
    expect(issues['602-60M-男-1'].message).toContain('601');
    expect(issues['603-60M-男-2'].message).toContain('1～5');
    expect(errors).toBe(3);
    expect(checkDraws(blocks, { '601-60M-男-1': '?' }, 5, entries).issues['601-60M-男-1'].level).toBe('error');
  });

  it('有報名沒填、名單上沒報都只是提醒；舊格式（第 3 組）不算錯', () => {
    const { issues, errors, missing } = checkDraws(blocks, { '601-60M-男-1': '3-1', '601-60M-男-2': '4-2' }, 5, entries);
    expect(errors).toBe(0);
    expect(issues['601-60M-男-1']).toBeUndefined();
    expect(issues['601-60M-男-2'].message).toContain('沒有報');
    expect(missing).toBe(2); // 602 名額 1、603 名額 2
  });

  it('全部填好後：人少的組用了平常不用的道、同一班兩位同一組 → 提醒', () => {
    const cls = ['601', '602', '603', '604', '605'];
    const all = cls.flatMap((c) => [entry(c, '60M', '男', 1), entry(c, '60M', '男', 2)]);
    const [block] = drawBlocks(6, cls, all, []);
    // 第 1 組 5 人（605 用到第 6 道、602 兩位同組）、第 2 組 5 人（601 兩位同組）
    const codes = {
      '601-60M-男-1': '2-1',
      '601-60M-男-2': '2-2',
      '602-60M-男-1': '1-1',
      '602-60M-男-2': '1-2',
      '603-60M-男-1': '1-3',
      '603-60M-男-2': '2-3',
      '604-60M-男-1': '1-4',
      '604-60M-男-2': '2-4',
      '605-60M-男-1': '1-6',
      '605-60M-男-2': '2-5',
    };
    const { issues, errors } = checkDraws([block], codes, 6, all);
    expect(errors).toBe(0);
    expect(issues['605-60M-男-1']).toEqual({ level: 'warn', message: '這一組只有 5 人，通常不用第 6 道' });
    expect(issues['601-60M-男-1'].message).toBe('601 兩位都在第 2 組，盡量分開');
    expect(issues['601-60M-男-2'].message).toBe('601 兩位都在第 2 組，盡量分開');
    expect(issues['602-60M-男-2'].message).toBe('602 兩位都在第 1 組，盡量分開');
    expect(Object.keys(issues).sort()).toEqual(['601-60M-男-1', '601-60M-男-2', '602-60M-男-1', '602-60M-男-2', '605-60M-男-1']);
    // 設定 5 人用 2～6 道：第 6 道不提醒
    const custom = checkDraws([block], codes, 6, all, { '5': [2, 3, 4, 5, 6] }).issues;
    expect(custom['605-60M-男-1']).toBeUndefined();
    // 還沒填完時不提醒道次
    const partial = { ...codes, '605-60M-男-2': '' };
    expect(checkDraws([block], partial, 6, all).issues['605-60M-男-1']).toBeUndefined();
  });
});

describe('電腦抽籤', () => {
  const seeded = (seed: number) => () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
  const CLASSES = Array.from({ length: 11 }, (_, i) => String(601 + i));

  it('11 班 22 人、每組 6 道：分 4 組 6、6、5、5，同一班不同組，5 人組用 1～5 道', () => {
    const entries = CLASSES.flatMap((c) => [entry(c, '60M', '男', 1), entry(c, '60M', '男', 2)]);
    const [block] = drawBlocks(6, CLASSES, entries, []);
    for (let seed = 1; seed <= 200; seed++) {
      const out = randomDraw(block, 6, entries, { random: seeded(seed) });
      expect(Object.keys(out)).toHaveLength(22);
      expect(new Set(Object.values(out)).size).toBe(22);
      const heats = new Map<number, { cls: string; lane: number }[]>();
      for (const [id, code] of Object.entries(out)) {
        const [h, l] = code.split('-').map(Number);
        heats.set(h, [...(heats.get(h) ?? []), { cls: id.slice(0, 3), lane: l }]);
      }
      expect([...heats.keys()].sort()).toEqual([1, 2, 3, 4]);
      expect([...heats.values()].map((m) => m.length)).toEqual(expect.arrayContaining([6, 6, 5, 5]));
      for (const m of heats.values()) {
        expect(new Set(m.map((x) => x.cls)).size).toBe(m.length); // 同一組沒有同班
        expect(m.map((x) => x.lane).sort()).toEqual(lanesForSize(m.length, 6));
      }
      expect(checkDraws([block], out, 6, entries).issues).toEqual({});
    }
  });

  it('混在一起輪：名額 1 的人不會都在前兩組', () => {
    const entries = CLASSES.flatMap((c) => [entry(c, '60M', '男', 1), entry(c, '60M', '男', 2)]);
    const [block] = drawBlocks(6, CLASSES, entries, []);
    const out = randomDraw(block, 6, entries, { random: seeded(7) });
    const firstSlotHeats = new Set(CLASSES.map((c) => out[drawId(c, '60M', '男', 1)].split('-')[0]));
    expect(firstSlotHeats.size).toBeGreaterThan(2);
  });

  it('4 人一組用 2～5 道；設定可以改成 1～4 道', () => {
    const cls = ['601', '602', '603', '604'];
    const entries = cls.map((c) => entry(c, '60M', '女', 1));
    const block = drawBlocks(6, cls, entries, []).find((b) => b.gender === '女')!;
    const lanes = (usage?: Record<string, number[]>) =>
      Object.values(randomDraw(block, 6, entries, { usage, random: seeded(3) }))
        .map((c) => Number(c.split('-')[1]))
        .sort();
    expect(lanes()).toEqual([2, 3, 4, 5]);
    expect(lanes({ '4': [1, 2, 3, 4] })).toEqual([1, 2, 3, 4]);
  });

  it('只抽有報名（或名單還沒交）的；接力一班一隊', () => {
    const classes = ['601', '602', '603', '604', '605', '606', '607'];
    const entries = classes.map((c) => entry(c, '60M', '男', 1));
    const [block] = drawBlocks(6, classes, entries, []);
    const out = randomDraw(block, 5, entries, { random: seeded(1) });
    expect(Object.keys(out)).toHaveLength(7);
    expect(Object.keys(out).every((id) => id.endsWith('-1'))).toBe(true);
    expect(heatSizes(7, 5)).toEqual([4, 3]);
    expect(checkDraws([block], out, 5, entries).errors).toBe(0);
  });

  it('同一班的人比組數多時，還是全部有位子', () => {
    const out = assignHeats(
      [
        { id: 'a', classCode: '601' },
        { id: 'b', classCode: '601' },
        { id: 'c', classCode: '601' },
      ],
      2,
      {},
      seeded(5),
    );
    expect(Object.keys(out)).toHaveLength(3);
    expect(new Set(Object.values(out).map((c) => `${c.heat}-${c.lane}`)).size).toBe(3);
  });

  it('固定組別：六年級 11 班大隊接力，604、605、610 一定在第 2 組，第 2 組另外 2 班用抽的', () => {
    const classes = Array.from({ length: 11 }, (_, i) => String(601 + i));
    const block = drawBlocks(6, classes, [], [ev('六年級 大隊接力')]).find((b) => b.item === '大隊接力')!;
    const pins = heatPinsOf({ drawHeatPins: { '604-大隊接力-全-1': 2, '605-大隊接力-全-1': 2, '610-大隊接力-全-1': 2, bad: 0 } });
    expect(Object.keys(pins)).toHaveLength(3);
    const others = new Set<string>();
    for (let seed = 1; seed <= 50; seed++) {
      const out = randomDraw(block, 6, [], { pins, random: seeded(seed) });
      const heat = (c: string) => out[`${c}-大隊接力-全-1`].split('-')[0];
      expect(['604', '605', '610'].map(heat)).toEqual(['2', '2', '2']);
      const second = classes.filter((c) => heat(c) === '2');
      expect(second).toHaveLength(5);
      second.filter((c) => !['604', '605', '610'].includes(c)).forEach((c) => others.add(c));
      expect(checkDraws([block], out, 6, [], {}, pins).errors).toBe(0);
      expect(checkDraws([block], out, 6, [], {}, pins).issues).toEqual({});
    }
    // 剩下 2 個位子真的是抽的：50 次裡各班都有機會
    expect(others.size).toBeGreaterThan(5);
  });

  it('固定組別：自己輸入不在指定組會提醒；指定的組太小時多的照常抽', () => {
    const classes = ['601', '602', '603', '604', '605', '606', '607'];
    const block = drawBlocks(6, classes, [], [ev('六年級 大隊接力')]).find((b) => b.item === '大隊接力')!;
    const pins = { '601-大隊接力-全-1': 2 };
    const codes = { '601-大隊接力-全-1': '1-1' };
    expect(checkDraws([block], codes, 6, [], {}, pins).issues['601-大隊接力-全-1'].message).toBe('設定固定第 2 組');
    // 7 班 6 道 → 4、3；第 2 組只有 3 位，固定 5 班時有 2 班照常抽
    const many = Object.fromEntries(classes.slice(0, 5).map((c) => [`${c}-大隊接力-全-1`, 2]));
    const out = randomDraw(block, 6, [], { pins: many, random: seeded(2) });
    expect(Object.keys(out)).toHaveLength(7);
    expect(Object.values(out).filter((c) => c.startsWith('2-'))).toHaveLength(3);
    expect(checkDraws([block], out, 6, []).errors).toBe(0);
  });

  it('每組道數設定', () => {
    expect(lanesOf({ drawLanes: 8 })).toBe(8);
    expect(lanesOf({ drawLanes: 99 })).toBe(5);
    expect(lanesOf(undefined)).toBe(5);
  });
});

describe('fieldOrderNo（田賽依班級編號）', () => {
  it('一班兩人：604 是 7、8 號，610 是 19、20 號；跳高一班一人 = 班號；徑賽沒有', () => {
    expect(fieldOrderNo({ item: '跳遠', classCode: '604', slot: 1 })).toBe(7);
    expect(fieldOrderNo({ item: '壘球擲遠', classCode: '604', slot: 2 })).toBe(8);
    expect(fieldOrderNo({ item: '跳遠', classCode: '610', slot: 2 })).toBe(20);
    expect(fieldOrderNo({ item: '跳高', classCode: '610', slot: 1 })).toBe(10);
    expect(fieldOrderNo({ item: '60M', classCode: '604', slot: 1 })).toBeNull();
  });
});
