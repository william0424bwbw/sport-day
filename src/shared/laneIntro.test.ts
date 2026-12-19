import { describe, expect, it } from 'vitest';
import { introHeats, introLineText, liveIntroEvent } from './laneIntro';
import type { RecordSheet, TrackBlock, TrackLane } from './sheets';

const lane = (n: number | null, classCode: string, name: string | null = null, color?: string): TrackLane => ({
  lane: n, key: `${classCode}-${n}`, classCode, name, members: [], heatMark: '', mark: '', place: '', note: '', ...(color !== undefined && { color }),
});
const block = (unitId: string, title: string, heat: number | null, lanes: TrackLane[]): TrackBlock => ({
  unitId, title, heading: title, gender: '女', heat, withHeatMark: false, lanes, event: null, note: null,
});
const sheet = (over: Partial<RecordSheet>): RecordSheet => ({
  unitId: 'u', title: '', label: '', grade: 3, item: '100M', kind: 'track', team: false, event: null, rules: '', count: 0,
  note: null, groups: [], blocks: [], blocked: null, meetRecord: null, ...over,
});

describe('司令台道次介紹', () => {
  it('一組一張，空的道不念；個人念姓名', () => {
    const s = sheet({
      blocks: [
        block('3-100M-女-final', '三年級女生組100公尺 決賽 第1組', 1, [lane(1, '', null), lane(2, '301', '王小明'), lane(3, '305', '李小華')]),
        block('3-100M-女-final', '三年級女生組100公尺 決賽 第2組', 2, [lane(2, '302', '陳小美')]),
      ],
    });
    const h = introHeats([s]);
    expect(h.map((x) => x.title)).toEqual(['三年級女生組100公尺 決賽 第1組', '三年級女生組100公尺 決賽 第2組']);
    expect(h[0].lines.map(introLineText)).toEqual(['第 2 道　301　王小明', '第 3 道　305　李小華']);
  });

  it('大隊接力念棒子、號碼衣顏色；對列接力念班級顏色、不念道次；田賽不列', () => {
    const big = sheet({ grade: 6, item: '大隊接力', blocks: [block('6-大隊接力-全-final', '六年級大隊接力 第1組', 1, [lane(1, '601'), lane(2, '602'), lane(null, '603')])] });
    const dui = sheet({ grade: 1, item: '對列接力', blocks: [block('1-對列接力-全-final', '一年級對列接力', null, [lane(1, '101', null, '水綠'), lane(2, '102', null, '')])] });
    const field = sheet({ kind: 'field', item: '跳遠' });
    const h = introHeats([big, dui, field], { 6: { count: null, colors: { '601': { baton: '紅', bib: '黃' } } } });
    expect(h.flatMap((x) => x.lines.map(introLineText))).toEqual(['第 1 道　601　紅棒・黃衣', '第 2 道　602', '（還沒抽道次）　603', '101　水綠', '102']);
  });

  it('4×100 接力念背心顏色（抽籤分組填的；已經寫「背心」不重複），沒填只念班級（12/7 使用者）', () => {
    const relay = sheet({
      grade: 6,
      item: '4×100接力',
      blocks: [block('6-4×100接力-女-final', '六年級女生組4×100公尺接力 第1組', 1, [lane(1, '601', null, '紅'), lane(2, '602', null, '藍背心'), lane(3, '603')])],
    });
    expect(introHeats([relay])[0].lines.map(introLineText)).toEqual(['第 1 道　601　紅背心', '第 2 道　602　藍背心', '第 3 道　603']);
  });

  it('還不能印的決賽：寫原因', () => {
    const s = sheet({ blocked: { title: '三年級女生組100公尺 決賽', reason: '決賽道次還沒排' } });
    expect(introHeats([s])).toEqual([{ key: 'u-blocked', title: '三年級女生組100公尺 決賽', lines: [], note: '決賽道次還沒排' }]);
  });

  it('現在進行：開始前 10 分鐘到結束；都沒有就是今天下一項；不是比賽日 = null', () => {
    const days = [{ id: 'd1', label: '12/14 (一)', date: '2026-12-14' }];
    const evs = [
      { id: 'a', dateId: 'd1', startMin: 480, endMin: 510 },
      { id: 'b', dateId: 'd1', startMin: 540, endMin: 570 },
    ];
    const on = new Date(2026, 11, 14, 8, 0);
    expect(liveIntroEvent(evs, days, 475, on)?.id).toBe('a');
    expect(liveIntroEvent(evs, days, 520, on)?.id).toBe('b');
    expect(liveIntroEvent(evs, days, 600, on)).toBeNull();
    expect(liveIntroEvent(evs, days, 475, new Date(2026, 11, 7, 8, 0))).toBeNull();
  });
});

describe('司令台道次介紹：決賽附預賽成績（12/19 使用者）', () => {
  it('有預賽成績才帶，加單位；念的那一句不變', () => {
    const s = sheet({
      blocks: [block('3-100M-女-final', '三年級女生組100公尺 決賽', null, [{ ...lane(3, '301', '王小明'), heatMark: '15.32' }, lane(4, '302', '陳小美')])],
    });
    const lines = introHeats([s])[0].lines;
    expect(lines.map((l) => l.heatMark)).toEqual(['15.32 秒', undefined]);
    expect(introLineText(lines[0])).toBe('第 3 道　301　王小明');
  });
});

describe('司令台道次介紹：大會紀錄、預賽破紀錄（12/19 使用者）', () => {
  it('每組帶大會紀錄一行；預賽破／平紀錄的選手標出來', () => {
    const b = { ...block('3-60M-男-final', '三年級男生組60公尺 決賽', null, [
      { ...lane(3, '301', '王小明'), heatMark: '8.85', heatRecord: 'break' as const },
      { ...lane(4, '302', '陳大同'), heatMark: '8.90', heatRecord: 'equal' as const },
      { ...lane(5, '303', '李小華'), heatMark: '9.10' },
    ]), meetRecord: '大會紀錄：8.90 秒（王同學）' };
    const h = introHeats([sheet({ item: '60M', blocks: [b] })])[0];
    expect(h.meetRecord).toBe('大會紀錄：8.90 秒（王同學）');
    expect(h.lines.map((l) => l.heatRecord)).toEqual(['break', 'equal', undefined]);
  });
  it('沒有大會紀錄就不放', () => {
    const h = introHeats([sheet({ blocks: [block('3-100M-女-final', 't', null, [lane(1, '301', '王小明')])] })])[0];
    expect('meetRecord' in h).toBe(false);
  });
});
