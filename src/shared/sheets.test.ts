import { describe, expect, it } from 'vitest';
import { DEFAULT_SCORING_RULES } from './competition';
import { resultUnits } from './results';
import type { ResultRow, ResultUnit } from './resultTypes';
import type { RosterEntry } from './roster';
import {
  awardBatches,
  awardCeremonies,
  awardSlotResolver,
  awardTable,
  checkInGridColumns,
  checkInSheets,
  checkInTable,
  classRosters,
  classRosterTable,
  eventOfUnit,
  recordColumns,
  recordSheet,
  recordTable,
  type SheetInput,
} from './sheets';
import type { Day, ScheduleEvent, Venue } from './types';

// 姓名都是假的
const entry = (classCode: string, item: string, gender: '男' | '女', slot: number, name: string, seat: string | null = null): RosterEntry => ({
  id: `${classCode}-${item}-${gender}-${slot}`,
  classCode,
  grade: Number(classCode[0]),
  item,
  gender,
  slot,
  reserve: item === '4×100接力' && slot > 4,
  seat,
  name,
});

const ev = (id: string, title: string, dateId: string, startMin: number, extra: Partial<ScheduleEvent> = {}): ScheduleEvent =>
  ({ id, dateId, venueIds: ['A'], startMin, endMin: startMin + 30, checkInOffsetMin: 0, title, audienceIds: ['六年級'], ...extra }) as unknown as ScheduleEvent;

const row = (key: string, classCode: string, mark = '', extra: Partial<ResultRow> = {}): ResultRow => ({
  key, classCode, heat: null, lane: null, mark, status: '', place: null, ...extra,
});

const unit = (id: string, rows: ResultRow[], status: 'draft' | 'published' = 'draft'): ResultUnit => ({
  id, status, ruleId: null, qualifyN: null, rows, photos: [], updatedAt: 1, updatedBy: 'record', publishedAt: null,
});

const days: Day[] = [
  { id: 'd1', label: '12/14 (一) 會前賽' },
  { id: 'd2', label: '12/19 (六) 運動會' },
];
const venues: Venue[] = [
  { id: 'A', name: 'A 跑道區' },
  { id: 'B', name: 'B 沙坑' },
];

const entries: RosterEntry[] = [
  entry('601', '60M', '男', 1, '王小明', '3'),
  entry('602', '60M', '男', 1, '李大同', '5'),
  entry('601', '60M', '男', 2, '陳志強'),
  entry('602', '60M', '男', 2, '林家豪'),
  entry('601', '跳遠', '女', 1, '張美玲'),
  entry('602', '跳遠', '女', 2, '黃雅婷'),
  entry('601', '跳高', '男', 1, '吳俊傑'),
  ...[1, 2, 3, 4, 5].map((n) => entry('601', '4×100接力', '女', n, `周接力${n}`)),
  ...[1, 2, 3, 4].map((n) => entry('602', '4×100接力', '女', n, `鄭接力${n}`)),
];

const events: ScheduleEvent[] = [
  ev('e-60h', '六年級 60M 預賽', 'd1', 480, { checkInOffsetMin: 20 }),
  ev('e-jump', '六年級女子組 跳遠', 'd1', 540, { venueIds: ['B'] }),
  ev('e-60f', '六年級 60M 決賽', 'd2', 600),
  ev('e-relay', '六年級 4×100接力', 'd2', 630),
  ev('e-big', '六年級 大隊接力', 'd2', 660),
  ev('e-award1', '頒獎：六年級 60M', 'd2', 700),
  ev('e-award2', '六年級頒獎', 'd2', 720),
];

const drawCodes: Record<string, string> = {
  '601-60M-男-1': '1-3',
  '602-60M-男-1': '1-1',
  '601-60M-男-2': '3-2',
  '602-60M-男-2': '3-4',
  '601-4×100接力-女-1': '1-2',
};

const classesByGrade = { 6: ['601', '602'] };
const defs = resultUnits(entries, events, classesByGrade);
const input = (units: Record<string, ResultUnit> = {}): SheetInput => ({
  defs, units, entries, drawCodes, classesByGrade, events, days, venues, rules: DEFAULT_SCORING_RULES,
});
const def = (id: string) => defs.find((d) => d.id === id)!;

describe('成績記錄表', () => {
  it('徑賽依組分段、組內依道次，帶出賽程時間、場地', () => {
    const s = recordSheet(def('6-60M-男-heat'), input());
    expect(s.title).toBe('六男 60M 預賽 成績記錄表');
    expect(s.event).toMatchObject({ eventId: 'e-60h', day: '12/14 (一) 會前賽', time: '08:00–08:30', venue: 'A 跑道區', checkIn: '07:40' });
    expect(s.count).toBe(4);
    expect(s.groups.map((g) => g.heat)).toEqual([1, 3]);
    expect(s.groups[0].rows.map((r) => [r.no, r.classCode, r.name])).toEqual([
      ['1', '602', '李大同'],
      ['3', '601', '王小明'],
    ]);
    expect(recordColumns(s)).toEqual(['道次', '班級', '姓名', '成績', '名次', '備註']);
    // 空白表：成績、名次都不填
    expect(s.groups[0].rows.every((r) => r.mark === '' && r.place === '')).toBe(true);
  });

  it('選「填入成績」時帶成績、名次、狀態', () => {
    const u = unit('6-60M-男-heat', [
      row('601-60M-男-1', '601', '8.5', { heat: 1, lane: 3 }),
      row('602-60M-男-1', '602', '8"20', { heat: 1, lane: 1 }),
      row('601-60M-男-2', '601', '', { heat: 3, lane: 2, status: 'DNS' }),
    ]);
    const s = recordSheet(def('6-60M-男-heat'), input({ [u.id]: u }), true);
    expect(s.groups[0].rows.map((r) => [r.name, r.mark, r.place])).toEqual([
      ['李大同', '8.20', '1'],
      ['王小明', '8.50', '2'],
    ]);
    expect(s.groups[1].rows[0]).toMatchObject({ name: '陳志強', mark: '', note: '棄權' });
  });

  it('決賽：預賽還沒登錄時印空白列；有預賽成績時依晉級者', () => {
    const blank = recordSheet(def('6-60M-男-final'), input());
    expect(blank.event?.eventId).toBe('e-60f');
    expect(blank.groups[0].rows).toHaveLength(6);
    expect(blank.count).toBe(0);
    expect(blank.note).toContain('現場填寫');

    const heat = { ...unit('6-60M-男-heat', [row('601-60M-男-1', '601', '8.5'), row('602-60M-男-1', '602', '8.2'), row('601-60M-男-2', '601', '9.1')]), qualifyN: 2 };
    const s = recordSheet(def('6-60M-男-final'), input({ [heat.id]: heat }));
    expect(s.groups[0].rows.map((r) => [r.no, r.name])).toEqual([
      ['', '李大同'],
      ['', '王小明'],
    ]);
    expect(s.note).toContain('決賽道次');

    // 存過決賽（手填道次）：依道次
    const fin = unit('6-60M-男-final', [row('601-60M-男-1', '601', '', { lane: 2 }), row('602-60M-男-1', '602', '', { lane: 1 })]);
    const s2 = recordSheet(def('6-60M-男-final'), input({ [heat.id]: heat, [fin.id]: fin }));
    expect(s2.groups[0].rows.map((r) => [r.no, r.classCode])).toEqual([
      ['1', '602'],
      ['2', '601'],
    ]);
  });

  it('田賽依編號、三次試跳欄；跳高只寫最高高度', () => {
    const s = recordSheet(def('6-跳遠-女-final'), input());
    expect(s.kind).toBe('field');
    expect(s.title).toBe('六女 跳遠 成績記錄表');
    expect(s.event?.venue).toBe('B 沙坑');
    expect(s.groups[0].rows.map((r) => [r.no, r.name])).toEqual([
      ['1', '張美玲'],
      ['4', '黃雅婷'],
    ]);
    expect(recordColumns(s)).toContain('第3次');
    const high = recordSheet(def('6-跳高-男-final'), input());
    expect(recordColumns(high)).toEqual(['編號', '班級', '姓名', '成績（最高高度）', '名次', '備註']);
  });

  it('接力列隊員（不含候補）；大隊接力每班一列', () => {
    const s = recordSheet(def('6-4×100接力-女-final'), input());
    expect(s.team).toBe(true);
    expect(s.groups[0].rows[0]).toMatchObject({ classCode: '601', no: '2', members: ['周接力1', '周接力2', '周接力3', '周接力4'] });
    const big = recordSheet(def('6-大隊接力-全-final'), input());
    expect(big.groups.flatMap((g) => g.rows.map((r) => r.classCode))).toEqual(['601', '602']);
    expect(recordColumns(big)).toEqual(['道次', '班級', '成績', '名次', '備註']);
    expect(recordTable([s]).rows[0]).toEqual(['六女 4×100接力', '第1組', '2', '601', '周接力1、周接力2、周接力3、周接力4', '', '', '']);
  });

  it('找不到賽程時 event 是 null；有寫年級的賽程優先', () => {
    expect(eventOfUnit(def('6-跳高-男-final'), input())).toBeNull();
    const general = ev('e-all', '100M + 60M 徑賽決賽', 'd1', 420, { audienceIds: [] });
    expect(eventOfUnit(def('6-60M-男-final'), { ...input(), events: [general, ...events] })?.eventId).toBe('e-60f');
    expect(eventOfUnit(def('6-60M-男-final'), { ...input(), events: [general] })?.eventId).toBe('e-all');
  });
});

describe('檢錄名單', () => {
  it('每筆有名單的賽程一份，組-道、編號', () => {
    const sheets = checkInSheets(input());
    expect(sheets.map((s) => s.eventId)).toEqual(['e-60h', 'e-jump', 'e-60f', 'e-relay', 'e-big']);
    const heat = sheets[0];
    expect(heat.checkIn).toBe('07:40');
    expect(heat.groups.map((g) => g.label)).toEqual(['六男 60M 預賽 第1組', '六男 60M 預賽 第3組']);
    expect(heat.groups[0].rows.map((r) => [r.code, r.name])).toEqual([
      ['1-1', '李大同'],
      ['1-3', '王小明'],
    ]);
    expect(sheets[1].groups[0]).toMatchObject({ codeLabel: '編號', label: '六女 跳遠' });
    // 決賽還沒有名單
    expect(sheets[2].groups[0].note).toContain('預賽成績公布後');
    expect(sheets[2].count).toBe(0);
  });

  it('4×100 接力一位隊員一列（含候補），組道、班級只在每隊第一列；大隊接力每班一列', () => {
    const both = { ...input(), drawCodes: { ...drawCodes, '602-4×100接力-女-1': '1-4' } };
    const [relay, big] = checkInSheets(both, { dayIds: ['d2'] }).filter((s) => s.eventId === 'e-relay' || s.eventId === 'e-big');
    const g = relay.groups[0];
    expect(g.relay).toBe(true);
    expect(g.count).toBe(2);
    expect(relay.count).toBe(2);
    expect(g.rows.map((r) => [r.code, r.classCode, r.slot, r.name, r.span])).toEqual([
      ['1-2', '601', '1', '周接力1', 5],
      ['1-2', '601', '2', '周接力2', 0],
      ['1-2', '601', '3', '周接力3', 0],
      ['1-2', '601', '4', '周接力4', 0],
      ['1-2', '601', '候補1', '周接力5', 0],
      ['1-4', '602', '1', '鄭接力1', 4],
      ['1-4', '602', '2', '鄭接力2', 0],
      ['1-4', '602', '3', '鄭接力3', 0],
      ['1-4', '602', '4', '鄭接力4', 0],
    ]);
    expect(big.groups[0].relay).toBe(false);
    expect(big.groups[0].rows.map((r) => [r.classCode, r.name, r.slot, r.span])).toEqual([
      ['601', null, null, 1],
      ['602', null, null, 1],
    ]);
    // CSV：一位隊員一列，每列都有組道、班級
    const t = checkInTable([relay]);
    expect(t.rows).toHaveLength(9);
    expect(t.rows[4].slice(6)).toEqual(['1-2', '601', '候補1', '周接力5', '', '', '', '', '']);
  });

  it('紙本：一個年級＋性別一個區塊，一班一格（沒人報名的班也列）', () => {
    const more = { ...input(), classesByGrade: { 6: ['601', '602', '603'] } };
    const [heat, jump, final] = checkInSheets(more, { dayIds: ['d1', 'd2'] });
    expect(heat.blocks).toHaveLength(1);
    const b = heat.blocks[0];
    expect(b).toMatchObject({ label: '六年級 男', codeLabel: '組-道', relay: false, bigRelay: false, note: null, count: 4 });
    expect(b.cells.map((c) => [c.classCode, c.lines.map((l) => `${l.code} ${l.name}`)])).toEqual([
      ['601', ['1-3 王小明', '3-2 陳志強']],
      ['602', ['1-1 李大同', '3-4 林家豪']],
      ['603', []],
    ]);
    expect(jump.blocks[0]).toMatchObject({ label: '六年級 女', codeLabel: '編號' });
    // 決賽還沒有名單：只有提醒，沒有班級格
    expect(final.blocks[0]).toMatchObject({ note: '預賽成績公布後才有決賽名單。', cells: [] });

    const both = { ...input(), drawCodes: { ...drawCodes, '602-4×100接力-女-1': '1-4' } };
    const relay = checkInSheets(both).find((s) => s.eventId === 'e-relay')!.blocks[0];
    expect(relay).toMatchObject({ relay: true, count: 2 });
    expect(relay.cells[0].lines.map((l) => [l.code, l.slot, l.name])).toEqual([
      ['1-2', '1', '周接力1'],
      ['1-2', '2', '周接力2'],
      ['1-2', '3', '周接力3'],
      ['1-2', '4', '周接力4'],
      ['1-2', '候補1', '周接力5'],
    ]);
    const big = checkInSheets(both).find((s) => s.eventId === 'e-big')!.blocks[0];
    expect(big).toMatchObject({ label: '六年級', bigRelay: true, count: 2 });
    expect(big.cells.map((c) => c.lines.length)).toEqual([1, 1]);
  });

  it('大隊接力：沒有姓名，每班組-道、棒子／號碼衣顏色、應到人數；CSV 一班一列', () => {
    const withRelay = {
      ...input(),
      drawCodes: { ...drawCodes, '601-大隊接力-全-1': '1-3' },
      bigRelay: { 6: { count: 16, colors: { '601': { baton: '紅', bib: '黃' } } } },
    };
    const big = checkInSheets(withRelay).find((s) => s.eventId === 'e-big')!;
    expect(big.blocks[0]).toMatchObject({ bigRelay: true, expected: 16 });
    expect(big.blocks[0].cells.map((c) => [c.classCode, c.lines.map((l) => l.code), c.colors])).toEqual([
      ['601', ['1-3'], { baton: '紅', bib: '黃' }],
      ['602', [''], { baton: '', bib: '' }],
    ]);
    const t = checkInTable([big]);
    expect(t.header.slice(10)).toEqual(['棒子顏色', '號碼衣顏色', '應到', '實到', '報到']);
    expect(t.rows.map((r) => r.slice(6))).toEqual([
      ['1-3', '601', '', '', '紅', '黃', '16', '', ''],
      ['', '602', '', '', '', '', '16', '', ''],
    ]);
    // 沒填人數、顏色
    const plain = checkInSheets(input()).find((s) => s.eventId === 'e-big')!;
    expect(plain.blocks[0].expected).toBeNull();
  });

  it('班級格排法：2 排，超過 12 班 3 排', () => {
    expect([0, 1, 2, 5, 10, 11, 12, 13, 15].map(checkInGridColumns)).toEqual([1, 1, 1, 3, 5, 6, 6, 5, 5]);
  });

  it('限定比賽日、年級；CSV 平面表', () => {
    expect(checkInSheets(input(), { dayIds: ['d2'] }).map((s) => s.eventId)).toEqual(['e-60f', 'e-relay', 'e-big']);
    expect(checkInSheets(input(), { grade: 5 })).toEqual([]);
    const t = checkInTable(checkInSheets(input(), { dayIds: ['d1'] }));
    expect(t.header).toContain('報到');
    expect(t.rows[0]).toEqual(['12/14 (一) 會前賽', '08:00–08:30', '07:40', '六年級 60M 預賽', 'A 跑道區', '六男 60M 預賽 第1組', '1-1', '602', '', '李大同', '', '', '', '', '']);
  });
});

describe('頒獎名單', () => {
  const heat = unit('6-60M-男-heat', [row('601-60M-男-1', '601', '8.5'), row('602-60M-男-1', '602', '8.2')]);
  const fin = unit('6-60M-男-final', [row('601-60M-男-1', '601', '8.4'), row('602-60M-男-1', '602', '8.1')], 'published');
  const relay = unit('6-4×100接力-女-final', [row('601-4×100接力-女', '601', '1:05.3'), row('602-4×100接力-女', '602', '1:04.0')], 'published');

  it('依頒獎梯次分組：寫了項目的梯次優先，沒公布的列出提醒', () => {
    const batches = awardBatches(input({ [heat.id]: heat, [fin.id]: fin, [relay.id]: relay }));
    expect(batches.map((b) => b.title)).toEqual(['頒獎：六年級 60M', '六年級頒獎']);
    const first = batches[0].units;
    expect(first.map((u) => u.unitId)).toEqual(['6-60M-男-final']);
    expect(first[0].rows.map((r) => [r.place, r.classCode, r.name, r.mark, r.points])).toEqual([
      [1, '602', '李大同', '8.10', 7],
      [2, '601', '王小明', '8.40', 5],
    ]);
    const second = batches[1].units;
    expect(second.map((u) => u.unitId)).toEqual(['6-跳高-男-final', '6-跳遠-女-final', '6-4×100接力-女-final', '6-大隊接力-全-final']);
    expect(second[0].published).toBe(false);
    const r = second[2];
    expect(r.rows[0]).toMatchObject({ place: 1, classCode: '602', members: ['鄭接力1', '鄭接力2', '鄭接力3', '鄭接力4'], points: 10 });
  });

  it('手動指定頒獎梯次優先；指定「其他」；指定的賽程刪掉了改回自動', () => {
    const units = { [heat.id]: heat, [fin.id]: fin, [relay.id]: relay };
    const slots = { '6-60M-男-final': 'e-award2', '6-跳遠-女-final': 'other', '6-跳高-男-final': 'e-gone' };
    const batches = awardBatches({ ...input(units), awardSlots: slots });
    // 60M 決賽改到「六年級頒獎」後，「頒獎：六年級 60M」沒有項目就不列
    expect(batches.map((b) => b.title)).toEqual(['六年級頒獎', '其他']);
    expect(batches[0].units.map((u) => u.unitId)).toEqual(['6-60M-男-final', '6-跳高-男-final', '6-4×100接力-女-final', '6-大隊接力-全-final']);
    expect(batches[1].units.map((u) => u.unitId)).toEqual(['6-跳遠-女-final']);

    const slotOf = awardSlotResolver({ events, days, awardSlots: slots });
    expect(slotOf(def('6-60M-男-final'))).toEqual({ eventId: 'e-award2', autoId: 'e-award1', manual: true });
    expect(slotOf(def('6-跳遠-女-final'))).toEqual({ eventId: null, autoId: 'e-award2', manual: true });
    expect(slotOf(def('6-跳高-男-final'))).toEqual({ eventId: 'e-award2', autoId: 'e-award2', manual: false });
    expect(awardCeremonies({ events, days, venues }).map((c) => c.eventId)).toEqual(['e-award1', 'e-award2']);
  });

  it('沒有頒獎梯次時放在「其他」；CSV 平面表', () => {
    const batches = awardBatches({ ...input({ [fin.id]: fin }), events: events.filter((e) => !e.title.includes('頒獎')) });
    expect(batches).toHaveLength(1);
    expect(batches[0]).toMatchObject({ title: '其他', event: null });
    const t = awardTable(batches);
    expect(t.rows).toContainEqual(['其他', '', '六男 60M 決賽', '1', '602', '李大同', '8.10', '7']);
    expect(t.rows).toContainEqual(['其他', '', '六女 跳遠', '', '', '成績還沒公布', '', '']);
  });
});

describe('各班參賽名單', () => {
  it('依班級、項目排列，帶座號、組道、田賽編號、候補', () => {
    const list = classRosters({ entries, drawCodes });
    expect(list.map((c) => c.classCode)).toEqual(['601', '602']);
    const rows = list[0].rows;
    expect(rows[0]).toEqual({ classCode: '601', item: '60M', gender: '男', slot: '1', seat: '3', name: '王小明', code: '1-3' });
    expect(rows.find((r) => r.item === '跳遠')).toMatchObject({ code: '編號 1' });
    expect(rows.find((r) => r.slot === '候補1')).toMatchObject({ name: '周接力5', code: '' });
    expect(classRosters({ entries, drawCodes }, 5)).toEqual([]);
    const t = classRosterTable(list);
    expect(t.header).toEqual(['班級', '項目', '性別', '名額', '座號', '姓名', '組道／編號']);
    expect(t.rows).toHaveLength(entries.length);
  });
});
