import { describe, expect, it } from 'vitest';
import { checkDraws, drawBlocks, drawId, drawIdOfEntry, drawText, fieldOrderNo, lanesOf, parseDrawCode, randomDraw } from './draw';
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
  it('依名單有報的項目，個人徑賽分兩塊、接力一塊，賽程有大隊接力就加上', () => {
    const entries = [entry('601', '60M', '男', 1), entry('601', '4×100接力', '女', 1), entry('601', '跳高', '男', 1)];
    const blocks = drawBlocks(6, ['601', '602'], entries, [ev('六年級 大隊接力')]);
    expect(blocks.map((b) => b.label)).toEqual([
      '六男 60M（1、2組）',
      '六男 60M（3、4組）',
      '六女 60M（1、2組）',
      '六女 60M（3、4組）',
      '六男 4×100接力',
      '六女 4×100接力',
      '六年級 大隊接力',
    ]);
    expect(blocks[1].heats).toEqual([3, 4]);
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

  it('有報名沒填、組別不在這一塊、名單上沒報都只是提醒', () => {
    const { issues, errors, missing } = checkDraws(blocks, { '601-60M-男-1': '3-1', '601-60M-男-2': '4-2' }, 5, entries);
    expect(errors).toBe(0);
    expect(issues['601-60M-男-1'].message).toContain('1、2');
    expect(issues['601-60M-男-2'].message).toContain('沒有報');
    expect(missing).toBe(2); // 602 名額 1、603 名額 2
  });
});

describe('randomDraw', () => {
  it('有報名的班都分到這一塊的組，不重複', () => {
    const classes = ['601', '602', '603', '604', '605', '606', '607'];
    const entries = classes.map((c) => entry(c, '60M', '男', 1));
    const [block] = drawBlocks(6, classes, entries, []);
    let seed = 1;
    const rand = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
    const out = randomDraw(block, 5, entries, rand);
    expect(Object.keys(out)).toHaveLength(7);
    expect(new Set(Object.values(out)).size).toBe(7);
    for (const v of Object.values(out)) expect(['1', '2']).toContain(v.split('-')[0]);
    expect(checkDraws([block], out, 5, entries).errors).toBe(0);
    expect(out[drawId('601', '60M', '男', 1)]).toMatch(/^[12]-[1-5]$/);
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
