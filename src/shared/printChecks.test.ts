import { describe, expect, it } from 'vitest';
import { printChecks } from './printChecks';
import type { RecordSheet, RecordSheetRow } from './sheets';

const r = (classCode: string, no: string, name: string | null = null): RecordSheetRow => ({
  key: `${classCode}-${no}`, no, classCode, name, members: [], mark: '', place: '', note: '',
});

const sheet = (over: Partial<RecordSheet>): RecordSheet => ({
  unitId: 'u', title: '', label: '六男 60M 預賽', grade: 6, item: '60M', kind: 'track', team: false,
  event: { eventId: 'e' } as RecordSheet['event'], rules: '', count: 0, note: null, groups: [], blocks: [], blocked: null, meetRecord: null,
  ...over,
});

describe('列印前檢查', () => {
  it('都沒問題 = 算在 ok', () => {
    const s = sheet({ groups: [{ heat: 1, rows: [r('601', '3', '王小明')] }] });
    expect(printChecks([s], { classesByGrade: {} })).toEqual({ issues: [], ok: 1 });
  });

  it('還沒抽籤的選手、沒有賽程、沒有選手', () => {
    const a = sheet({ unitId: 'a', groups: [{ heat: null, rows: [r('601', '', '王小明'), r('602', '1', '李大同')] }] });
    const b = sheet({ unitId: 'b', label: '六女 跳遠', item: '跳遠', kind: 'field', event: null });
    const { issues, ok } = printChecks([a, b], { classesByGrade: {} });
    expect(ok).toBe(0);
    expect(issues.map((i) => [i.title, i.detail, i.fix])).toEqual([
      ['六男 60M 預賽：1 位還沒抽籤', '601 王小明：道次會空白', { to: 'draw', grade: 6 }],
      ['六女 跳遠：沒有對到賽程', expect.stringContaining('日期、時間、場地會空白'), null],
      ['六女 跳遠：沒有選手', '名單上沒有人報這個項目，印出來是空白表', null],
    ]);
  });

  it('還不能印的決賽：只提醒這一條', () => {
    const s = sheet({ blocked: { title: '六年級男生組60公尺 決賽', reason: '預賽成績還沒公布' }, event: null });
    expect(printChecks([s], { classesByGrade: {} }).issues.map((i) => [i.title, i.fix])).toEqual([
      ['六男 60M 預賽：決賽還不能印', { to: 'record', unitId: 'u' }],
    ]);
  });

  it('對列接力：顏色沒填的班（不抽籤，不提醒道次）；大隊接力棒子、號碼衣都有用到就都要填', () => {
    const dui = sheet({ label: '一年級 對列接力', grade: 1, item: '對列接力', team: true, groups: [{ heat: null, rows: [r('101', '1'), r('102', '2'), r('103', '3')] }] });
    const big = sheet({ label: '三年級 大隊接力', grade: 3, item: '大隊接力', team: true, groups: [{ heat: 1, rows: [r('301', '2'), r('302', '1')] }] });
    const input = {
      classesByGrade: { 1: ['101', '102', '103'], 3: ['301', '302'] },
      bigRelay: {
        1: { count: null, colors: { '101': { baton: '水綠', bib: '' } } },
        3: { count: null, colors: { '301': { baton: '紅', bib: '黃' }, '302': { baton: '藍', bib: '' } } },
      },
    };
    expect(printChecks([dui, big], input).issues.map((i) => [i.title, i.detail])).toEqual([
      ['一年級 對列接力：顏色還沒填', '2 班空白：102、103，印出來要現場寫'],
      ['三年級 大隊接力：顏色還沒填', '1 班空白：302，印出來要現場寫'],
    ]);
    expect(printChecks([dui], { classesByGrade: { 1: ['101', '102', '103'] } }).issues[0].detail).toBe('3 班都空白，印出來要現場寫');
  });

  it('大隊接力只用號碼衣顏色（棒子整個年級都沒填）：不提醒；兩種都沒填：全部空白', () => {
    const big = sheet({ label: '三年級 大隊接力', grade: 3, item: '大隊接力', team: true, groups: [{ heat: 1, rows: [r('301', '2'), r('302', '1')] }] });
    const classesByGrade = { 3: ['301', '302'] };
    const bibOnly = { 3: { count: null, colors: { '301': { baton: '', bib: '灰' }, '302': { baton: '', bib: '藍' } } } };
    expect(printChecks([big], { classesByGrade, bigRelay: bibOnly })).toEqual({ issues: [], ok: 1 });
    expect(printChecks([big], { classesByGrade }).issues[0].detail).toBe('2 班都空白，印出來要現場寫');
  });
});
