import { describe, expect, it } from 'vitest';
import { entriesForEvent, eventRosterMatch, itemsInTitle } from './eventRoster';
import type { RosterEntry } from './roster';
import type { ScheduleEvent } from './types';

const ev = (id: string, title: string, audienceIds?: string[]) => ({ id, title, ...(audienceIds ? { audienceIds } : {}) }) as ScheduleEvent;

describe('itemsInTitle', () => {
  it('依標題判斷項目（正式賽程的標題）', () => {
    expect(itemsInTitle('二、三年級 立定跳遠 (全體)')).toEqual(['立定跳遠']);
    expect(itemsInTitle('五年級 壘球擲遠 (女＋男)')).toEqual(['壘球擲遠']);
    expect(itemsInTitle('二年級 網球擲遠 (男+女)')).toEqual(['網球擲遠']);
    expect(itemsInTitle('五、六年級女子組 跳高決賽')).toEqual(['跳高']);
    expect(itemsInTitle('五、六年級男子組 跳遠決賽')).toEqual(['跳遠']);
    expect(itemsInTitle('100M + 60M 徑賽決賽')).toEqual(['60M', '100M']);
    expect(itemsInTitle('五、六年級 400M 接力決賽')).toEqual(['4×100接力']);
    expect(itemsInTitle('六年級 4x100 接力')).toEqual(['4×100接力']);
  });
});

describe('eventRosterMatch', () => {
  const all = [ev('p1', '100M 徑賽預賽'), ev('p2', '60M 徑賽預賽'), ev('f', '100M + 60M 徑賽決賽', [])];

  it('受眾決定年級；標題決定性別', () => {
    expect(eventRosterMatch(ev('a', '五、六年級女子組 跳高決賽', ['五年級', '六年級']), all)).toEqual({
      items: ['跳高'],
      grades: [5, 6],
      gender: '女',
      waitsForHeats: false,
    });
    expect(eventRosterMatch(ev('b', '五年級 壘球擲遠 (女＋男)', ['五年級']))).toMatchObject({ grades: [5], gender: null });
  });

  it('沒勾受眾時從標題猜年級；猜不到 = 有報名的年級都算', () => {
    expect(eventRosterMatch(ev('c', '五、六年級男子組 跳遠決賽', []))).toMatchObject({ grades: [5, 6], gender: '男' });
    expect(eventRosterMatch(ev('d', '100M 徑賽預賽', []), all)).toMatchObject({ items: ['100M'], grades: null, waitsForHeats: false });
  });

  it('決賽前面有預賽：名單要等預賽成績', () => {
    expect(eventRosterMatch(all[2], all)?.waitsForHeats).toBe(true);
  });

  it('全班、全校的活動不列名單', () => {
    for (const t of ['二年級 對列接力', '三年級 大隊接力決賽 (12:50檢錄)', '一年級 全員賽跑(E1/E2)', '第二梯次頒獎：100/60M 徑賽決賽 (約36人)', '運動會閉幕典禮與總錦標頒獎', '特教班 趣味競賽']) {
      expect(eventRosterMatch(ev('x', t)), t).toBeNull();
    }
  });
});

describe('entriesForEvent', () => {
  const e = (classCode: string, item: string, gender: '男' | '女', slot = 1): RosterEntry => ({
    id: `${classCode}-${item}-${gender}-${slot}`, classCode, grade: Number(classCode[0]), item, gender, slot, reserve: false, seat: null, name: classCode + item + gender + slot,
  });
  const entries = [e('501', '壘球擲遠', '男'), e('501', '壘球擲遠', '女'), e('601', '壘球擲遠', '男'), e('501', '跳高', '女'), e('502', '跳高', '女')];

  it('依項目、年級、性別、班級篩選', () => {
    const softball5 = eventRosterMatch(ev('a', '五年級 壘球擲遠 (女＋男)', ['五年級']))!;
    expect(entriesForEvent(entries, softball5).map((x) => x.classCode)).toEqual(['501', '501']);
    const highJumpGirls = eventRosterMatch(ev('b', '五、六年級女子組 跳高決賽', ['五年級', '六年級']))!;
    expect(entriesForEvent(entries, highJumpGirls, '502').map((x) => x.id)).toEqual(['502-跳高-女-1']);
  });
});
