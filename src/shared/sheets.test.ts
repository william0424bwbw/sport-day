import { describe, expect, it } from 'vitest';
import { DEFAULT_SCORING_RULES } from './competition';
import { resultUnits } from './results';
import type { ResultRow, ResultUnit } from './resultTypes';
import type { RosterEntry } from './roster';
import {
  awardCardPages,
  awardCards,
  awardCardTable,
  awardBatches,
  awardCeremonies,
  awardSlotResolver,
  awardTable,
  blockedNotice,
  checkInGridColumns,
  checkInSheets,
  checkInTable,
  classRosters,
  classRosterTable,
  eventOfUnit,
  recordColumns,
  recordPages,
  recordSheet,
  recordSheetsBySchedule,
  recordTable,
  trackRowLabels,
  type RecordSheet,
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
    expect(s.title).toBe('60公尺預賽記錄表');
    expect(s.event).toMatchObject({ eventId: 'e-60h', day: '12/14 (一) 會前賽', time: '08:00–08:30', venue: 'A 跑道區', checkIn: '07:40' });
    expect(s.count).toBe(4);
    expect(s.groups.map((g) => g.heat)).toEqual([1, 3]);
    expect(s.groups[0].rows.map((r) => [r.no, r.classCode, r.name])).toEqual([
      ['1', '602', '李大同'],
      ['3', '601', '王小明'],
    ]);
    // 空白表：成績、名次都不填
    expect(s.groups[0].rows.every((r) => r.mark === '' && r.place === '')).toBe(true);
  });

  it('徑賽區塊：欄 = 第 1 道～每組道數（沒人的道空白），預賽沒有預賽成績列', () => {
    const s = recordSheet(def('6-60M-男-heat'), { ...input(), meetName: '107週年校慶運動會', lanes: 6 });
    expect(s.title).toBe('107週年校慶運動會60公尺預賽記錄表');
    expect(s.blocks.map((b) => b.title)).toEqual(['六年級男生組60公尺 預賽 第1組', '六年級男生組60公尺 預賽 第3組']);
    const b = s.blocks[0];
    expect(b.lanes.map((l) => [l.lane, l.classCode, l.name])).toEqual([
      [1, '602', '李大同'],
      [2, '', null],
      [3, '601', '王小明'],
      [4, '', null],
      [5, '', null],
      [6, '', null],
    ]);
    expect(trackRowLabels(b)).toEqual(['姓名', '成績', '名次', '備註']);
    // 道次超過每組道數時欄跟著加
    const wide = recordSheet(def('6-60M-男-heat'), { ...input(), lanes: 3 });
    expect(wide.blocks[1].lanes.map((l) => l.lane)).toEqual([1, 2, 3, 4]);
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
    expect(s.blocks[0].lanes[2]).toMatchObject({ lane: 3, name: '王小明', mark: '8.50', place: '2' });
  });

  it('決賽：預賽公布、決賽排好道次才能印；能印時帶出預賽成績', () => {
    // 預賽沒有成績：不能印，也沒有空白道
    const none = recordSheet(def('6-60M-男-final'), input());
    expect(none.title).toBe('60公尺決賽記錄表');
    expect(none.event?.eventId).toBe('e-60f');
    expect(none.blocked).toEqual({ title: '六年級男生組60公尺 決賽', reason: '預賽成績還沒公布' });
    expect(none.blocks).toEqual([]);
    expect(none.groups).toEqual([]);
    expect(none.count).toBe(0);

    // 預賽有成績但還沒公布：不能印（groups 仍有晉級名單給檢錄名單用）
    const heat = { ...unit('6-60M-男-heat', [row('601-60M-男-1', '601', '8.5'), row('602-60M-男-1', '602', '8.2'), row('601-60M-男-2', '601', '9.1')]), qualifyN: 2 };
    const draft = recordSheet(def('6-60M-男-final'), input({ [heat.id]: heat }));
    expect(draft.blocked?.reason).toBe('預賽成績還沒公布');
    expect(draft.blocks).toEqual([]);
    expect(draft.groups[0].rows.map((r) => r.name)).toEqual(['李大同', '王小明']);
    expect(draft.note).toBeNull();

    // 預賽公布、決賽還沒排道次：不能印
    const pub = { ...heat, status: 'published' as const };
    expect(recordSheet(def('6-60M-男-final'), input({ [pub.id]: pub })).blocked?.reason).toBe('決賽道次還沒排');
    const half = unit('6-60M-男-final', [row('601-60M-男-1', '601', '', { lane: 2 }), row('602-60M-男-1', '602', '')]);
    expect(recordSheet(def('6-60M-男-final'), input({ [pub.id]: pub, [half.id]: half })).blocked?.reason).toBe('決賽道次還沒排');

    // 預賽公布＋決賽存好道次：依道次，預賽成績照樣帶出，決賽成績空白
    const fin = unit('6-60M-男-final', [row('601-60M-男-1', '601', '8.0', { lane: 2 }), row('602-60M-男-1', '602', '', { lane: 1 })]);
    const s2 = recordSheet(def('6-60M-男-final'), input({ [pub.id]: pub, [fin.id]: fin }));
    expect(s2.blocked).toBeNull();
    expect(s2.groups[0].rows.map((r) => [r.no, r.classCode])).toEqual([
      ['1', '602'],
      ['2', '601'],
    ]);
    expect(s2.blocks[0]).toMatchObject({ title: '六年級男生組60公尺 決賽', withHeatMark: true });
    expect(trackRowLabels(s2.blocks[0])).toEqual(['姓名', '預賽成績', '決賽成績', '名次', '備註']);
    expect(s2.blocks[0].lanes.slice(0, 2).map((l) => [l.lane, l.classCode, l.heatMark, l.mark])).toEqual([
      [1, '602', '8.20', ''],
      [2, '601', '8.50', ''],
    ]);
    // 填入成績：決賽成績、名次
    const s3 = recordSheet(def('6-60M-男-final'), input({ [pub.id]: pub, [fin.id]: fin }), true);
    expect(s3.blocks[0].lanes[1]).toMatchObject({ heatMark: '8.50', mark: '8.00', place: '1' });

    // 大會紀錄 8.2 秒：預賽 8.2 平紀錄、8.5 不是（司令台、組別道次標出來；12/19 使用者）
    const withRecord = { ...input({ [pub.id]: pub, [fin.id]: fin }), meetRecords: { '6-60M-男': { mark: '8.2', holder: '' } } };
    expect(recordSheet(def('6-60M-男-final'), withRecord).blocks[0].lanes.slice(0, 2).map((l) => l.heatRecord)).toEqual(['equal', undefined]);
    const ci = checkInSheets(withRecord).flatMap((s) => s.groups).flatMap((g) => g.rows).filter((r) => r.heatMark);
    expect(ci.map((r) => [r.classCode, r.heatMark, r.heatRecord])).toEqual([['602', '8.20 秒', 'equal'], ['601', '8.50 秒', undefined]]);

    // 還不能印的跳過：列印頁沒有、CSV 沒有、提醒列出來
    expect(recordPages([none, s2]).map((p) => p.key)).toHaveLength(1);
    expect(recordTable([none]).rows).toEqual([]);
    expect(blockedNotice([none, s2])).toBe('還不能印：六年級男生組60公尺 決賽（預賽成績還沒公布）');
    expect(blockedNotice([s2])).toBeNull();
  });

  it('田賽：標題含大會名稱＋女童年級組，規則行（預設或自訂、{N}）＋場地；跳遠三次距離，其他 ○成 ×敗 三欄', () => {
    const s = recordSheet(def('6-跳遠-女-final'), input());
    expect(s.kind).toBe('field');
    expect(s.title).toBe('跳遠項目競賽記錄表＿女童六年級組');
    expect(s.rules).toBe('熱身試跳1次，正式比賽跳3次，取4名。　B 沙坑');
    expect(s.event?.venue).toBe('B 沙坑');
    expect(s.blocks).toEqual([]);
    expect(s.groups[0].rows.map((r) => [r.no, r.name])).toEqual([
      ['1', '張美玲'],
      ['4', '黃雅婷'],
    ]);
    // 跳遠照學校紙本：三次都寫距離＋最佳成績
    expect(recordColumns(s)).toEqual(['參賽項目', '班級', '姓名', '編號', '第1次成績', '第2次成績', '第3次成績', '最佳成績', '名次', '備註']);
    // 其他田賽（立定跳遠、擲遠）仍是 ○成 ×敗
    expect(recordColumns({ kind: 'field', item: '壘球擲遠' })).toEqual(['編號', '班級', '參賽者姓名', '○成 ×敗', '○成 ×敗', '○成 ×敗', '成績', '名次', '備註']);

    const named = recordSheet(def('6-跳遠-女-final'), { ...input(), meetName: '107週年校慶運動會', fieldRuleTexts: { 跳遠: '試跳3次，取{N}名，不得助跑。' } });
    expect(named.title).toBe('107週年校慶運動會跳遠項目競賽記錄表＿女童六年級組');
    expect(named.rules).toBe('試跳3次，取4名，不得助跑。　B 沙坑');
    // 取幾名看單位的計分規則（跳遠預設前四名；單位另選前六名就取 6 名）
    const four = { ...unit('6-跳遠-女-final', []), ruleId: 'individual6' };
    expect(recordSheet(def('6-跳遠-女-final'), input({ [four.id]: four })).rules).toContain('取6名。');

    // 跳高：一個高度一欄（表頭空白，裁判現場寫高度），同樣有標題、規則（沒有賽程 = 沒有場地）
    const high = recordSheet(def('6-跳高-男-final'), input());
    expect(high.title).toBe('跳高項目競賽記錄表＿男童六年級組');
    expect(high.rules).toBe('取4名。');
    expect(high.kind).toBe('high');
    expect(recordColumns(high)).toEqual([
      '參賽項目', '班級', '姓名', '編號',
      ...Array<string>(14).fill(''),
      '最佳成績', '名次',
    ]);
  });

  it('田賽「填入成績」只填成績和名次', () => {
    const u = unit('6-跳遠-女-final', [row('601-跳遠-女-1', '601', '3.2', { lane: 1 }), row('602-跳遠-女-2', '602', '3.45', { lane: 4 })]);
    const s = recordSheet(def('6-跳遠-女-final'), input({ [u.id]: u }), true);
    expect(s.groups[0].rows.map((r) => [r.no, r.mark, r.place, r.note])).toEqual([
      ['1', '3.20', '2', ''],
      ['4', '3.45', '1', ''],
    ]);
  });

  it('接力列隊員（不含候補）；大隊接力每班一欄', () => {
    const s = recordSheet(def('6-4×100接力-女-final'), input());
    expect(s.team).toBe(true);
    expect(s.title).toBe('4×100公尺接力競賽記錄表');
    expect(s.groups[0].rows[0]).toMatchObject({ classCode: '601', no: '2', members: ['周接力1', '周接力2', '周接力3', '周接力4'] });
    expect(s.blocks[0].title).toBe('六年級女生組4×100公尺接力 第1組');
    expect(s.blocks[0].lanes[1]).toMatchObject({ lane: 2, classCode: '601', name: null, members: ['周接力1', '周接力2', '周接力3', '周接力4'] });
    const big = recordSheet(def('6-大隊接力-全-final'), input());
    expect(big.groups.flatMap((g) => g.rows.map((r) => r.classCode))).toEqual(['601', '602']);
    expect(big.blocks[0].title).toBe('六年級大隊接力');
    expect(big.blocks[0].lanes.slice(0, 2).map((l) => [l.lane, l.classCode, l.name, l.members])).toEqual([
      [null, '601', null, []],
      [null, '602', null, []],
    ]);
    expect(recordTable([s]).rows[0]).toEqual(['六女 4×100接力', '第1組', '2', '601', '周接力1、周接力2、周接力3、周接力4', '', '', '']);
    // 大隊接力：每班印號碼背心顏色（使用者 12/4：記錄表沒跟上抽籤頁填的顏色）；沒填背心才用棒子顏色
    const colored = recordSheet(def('6-大隊接力-全-final'), {
      ...input(),
      bigRelay: { 6: { count: 18, colors: { '601': { baton: '', bib: '棕' }, '602': { baton: '紅', bib: '' } } } },
    });
    expect(colored.blocks[0].lanes.slice(0, 2).map((l) => [l.classCode, l.color])).toEqual([
      ['601', '棕'],
      ['602', '紅'],
    ]);
    expect(s.blocks[0].lanes[1].color).toBeUndefined();
    // 4×100 接力：每一隊自己的背心顏色（settings.relayBibs，使用者 12/7：和大隊接力的背心不同），不沿用大隊接力
    const bibbed = recordSheet(def('6-4×100接力-女-final'), {
      ...input(),
      bigRelay: { 6: { count: 18, colors: { '601': { baton: '', bib: '棕' } } } },
      relayBibs: { '601-4×100接力-女-1': '螢光綠' },
    });
    expect(bibbed.blocks[0].lanes[1]).toMatchObject({ classCode: '601', color: '螢光綠' });
  });

  it('對列接力：一個年級一張，一班一欄（欄頭班級＋顏色），列只有成績、名次、備註；檢錄單一班一格、一個顏色', () => {
    const evs = [...events, ev('e-dui', '一年級 對列接力', 'd2', 500, { audienceIds: ['一年級'], checkInCopies: ['檢錄', '終點'] })];
    const cbg = { ...classesByGrade, 1: ['101', '102', '103'] };
    const d2 = resultUnits(entries, evs, cbg);
    const inp: SheetInput = {
      ...input(),
      defs: d2,
      events: evs,
      classesByGrade: cbg,
      bigRelay: { 1: { count: 26, colors: { '101': { baton: '水綠', bib: '' }, '103': { baton: '紅', bib: '' } } } },
    };
    const d = d2.find((x) => x.id === '1-對列接力-全-final')!;
    const s = recordSheet(d, inp);
    expect(s.team).toBe(true);
    expect(s.event?.eventId).toBe('e-dui');
    expect(s.blocks).toHaveLength(1);
    expect(s.blocks[0].byClass).toBe(true);
    expect(trackRowLabels(s.blocks[0])).toEqual(['成績', '名次', '備註']);
    expect(s.blocks[0].lanes.map((l) => [l.classCode, l.color])).toEqual([
      ['101', '水綠'],
      ['102', ''],
      ['103', '紅'],
    ]);
    const pages = recordPages([s]);
    expect(pages).toHaveLength(1);
    const c = checkInSheets(inp).find((x) => x.eventId === 'e-dui')!;
    expect(c.copies).toEqual(['檢錄', '終點']);
    expect(c.unitIds).toEqual(['1-對列接力-全-final']);
    expect(c.blocks[0]).toMatchObject({ bigRelay: true, oneColor: true, expected: 26, count: 3 });
    expect(c.blocks[0].cells.map((x) => [x.classCode, x.colors?.baton, x.lines[0]?.code])).toEqual([
      ['101', '水綠', ''],
      ['102', '', ''],
      ['103', '紅', ''],
    ]);
  });

  it('列印頁：徑賽同一輪女生一張、男生一張（不混在同一張）；田賽一個項目一張', () => {
    const more: RosterEntry[] = [...entries, entry('601', '60M', '女', 1, '許小花'), entry('602', '60M', '女', 1, '蔡小芳')];
    const d2 = resultUnits(more, events, classesByGrade);
    const inp: SheetInput = { ...input(), defs: d2, entries: more, drawCodes: { ...drawCodes, '601-60M-女-1': '1-2', '602-60M-女-1': '2-1' } };
    const brief = (pages: ReturnType<typeof recordPages>) =>
      pages.map((p) => (p.kind === 'track' ? `${p.title}: ${p.blocks.map((b) => b.title).join(' / ')}` : p.sheet.title));
    const track = [
      '60公尺預賽記錄表: 六年級女生組60公尺 預賽 第1組 / 六年級女生組60公尺 預賽 第2組',
      '60公尺預賽記錄表: 六年級男生組60公尺 預賽 第1組 / 六年級男生組60公尺 預賽 第3組',
    ];
    const rest = [
      '跳高項目競賽記錄表＿男童六年級組',
      '跳遠項目競賽記錄表＿女童六年級組',
      '4×100公尺接力競賽記錄表: 六年級女生組4×100公尺接力 第1組 / 六年級女生組4×100公尺接力',
      '大隊接力競賽記錄表: 六年級大隊接力',
    ];
    // 預賽還沒公布：決賽跳過
    expect(brief(recordPages(d2.map((d) => recordSheet(d, inp))))).toEqual([...track, ...rest]);

    // 預賽公布、決賽排好道次：女生組、男生組的決賽各一張
    const units: Record<string, ResultUnit> = {};
    for (const g of ['男', '女'] as const) {
      const keys = more.filter((e) => e.item === '60M' && e.gender === g).map((e) => e.id);
      const h = { ...unit(`6-60M-${g}-heat`, keys.map((k, i) => row(k, k.slice(0, 3), `${8 + i / 10}`))), status: 'published' as const };
      units[h.id] = h;
      const f = unit(`6-60M-${g}-final`, keys.map((k, i) => row(k, k.slice(0, 3), '', { lane: i + 1 })));
      units[f.id] = f;
    }
    const finals = brief(recordPages(d2.map((d) => recordSheet(d, { ...inp, units }))));
    expect(finals).toContain('60公尺決賽記錄表: 六年級女生組60公尺 決賽');
    expect(finals).toContain('60公尺決賽記錄表: 六年級男生組60公尺 決賽');
  });

  it('列印頁：同一性別一張最多四組，超過接下一張', () => {
    const block = (heat: number, gender: '男' | '女') => ({
      unitId: `6-60M-${gender}-heat`, title: `六年級${gender}生組60公尺 預賽 第${heat}組`, heading: `六年級${gender}生組60公尺 預賽`,
      gender, heat, withHeatMark: false, lanes: [], event: null, note: null,
    });
    const sheet = (gender: '男' | '女', n: number) => ({
      unitId: `6-60M-${gender}-heat`, title: '60公尺預賽記錄表', label: '', grade: 6, item: '60M', kind: 'track' as const,
      team: false, event: null, rules: '', count: 0, note: null, groups: [], blocked: null, meetRecord: null,
      blocks: Array.from({ length: n }, (_, i) => block(i + 1, gender)),
    });
    const pages = recordPages([sheet('男', 6), sheet('女', 3)]);
    expect(pages.map((p) => (p.kind === 'track' ? `${p.heading}: ${p.blocks.map((b) => b.heat).join(',')}` : ''))).toEqual([
      '六年級女生組60公尺 預賽: 1,2,3',
      '六年級男生組60公尺 預賽: 1,2,3,4',
      '六年級男生組60公尺 預賽: 5,6',
    ]);
  });

  it('大隊接力抽成兩組：兩個區塊在同一張橫式', () => {
    const classes = Array.from({ length: 11 }, (_, i) => `6${String(i + 1).padStart(2, '0')}`);
    const codes = Object.fromEntries(classes.map((c, i) => [`${c}-大隊接力-全-1`, i < 6 ? `1-${i + 1}` : `2-${i - 5}`]));
    const byGrade = { 6: classes };
    const d3 = resultUnits(entries, events, byGrade);
    const big = recordSheet(d3.find((d) => d.item === '大隊接力')!, { ...input(), defs: d3, classesByGrade: byGrade, drawCodes: codes, lanes: 6 });
    expect(big.blocks.map((b) => [b.title, b.lanes.filter((l) => l.classCode).length])).toEqual([
      ['六年級大隊接力 第1組', 6],
      ['六年級大隊接力 第2組', 5],
    ]);
    const pages = recordPages([big]);
    expect(pages).toHaveLength(1);
    expect(pages[0].kind === 'track' && pages[0].blocks.map((b) => b.title)).toEqual(['六年級大隊接力 第1組', '六年級大隊接力 第2組']);
  });

  it('找不到賽程時 event 是 null；有寫年級的賽程優先', () => {
    expect(eventOfUnit(def('6-跳高-男-final'), input())).toBeNull();
    const general = ev('e-all', '100M + 60M 徑賽決賽', 'd1', 420, { audienceIds: [] });
    expect(eventOfUnit(def('6-60M-男-final'), { ...input(), events: [general, ...events] })?.eventId).toBe('e-60f');
    expect(eventOfUnit(def('6-60M-男-final'), { ...input(), events: [general] })?.eventId).toBe('e-all');
  });
});

describe('檢錄名單', () => {
  it('檢錄地點：場地的預設值，賽程可以另外指定', () => {
    const withPlace = { ...input(), venues: [{ id: 'A', name: 'A 跑道區', checkInPlace: '司令台左側' }, venues[1]] };
    expect(checkInSheets(withPlace)[0].checkInPlace).toBe('司令台左側');
    const overridden = { ...withPlace, events: events.map((e) => (e.id === 'e-60h' ? { ...e, checkInPlace: '穿堂前' } : e)) };
    expect(checkInSheets(overridden)[0].checkInPlace).toBe('穿堂前');
  });

  it('每筆有名單的賽程一份，組-道、編號', () => {
    const sheets = checkInSheets(input());
    expect(sheets.map((s) => s.eventId)).toEqual(['e-60h', 'e-jump', 'e-60f', 'e-relay', 'e-big']);
    const heat = sheets[0];
    expect(heat.checkIn).toBe('07:40');
    expect(heat.checkInPlace).toBe('');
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
    // 抽好組道：可以依組道印（一組一張表，依道次，每列有號碼衣顏色）；沒抽籤只有班級格
    expect(big.blocks[0].byHeat).toBe(true);
    expect(big.blocks[0].groups.flatMap((g) => g.rows.map((r) => [r.code, r.classCode, r.colors?.bib]))).toContainEqual(['1-3', '601', '黃']);
    expect(plain.blocks[0].byHeat).toBe(false);
  });

  it('依組道或依班級排：個人徑賽可以印成一組一張小表；Excel 依班級時各組合併、依班級和名額排', () => {
    // 601 名額 1 抽到第 3 組、名額 2 抽到第 1 組：班級格裡仍是名額 1 在前
    const swapped = { ...input(), drawCodes: { ...drawCodes, '601-60M-男-1': '3-2', '601-60M-男-2': '1-3' } };
    const [heat] = checkInSheets(swapped);
    const b = heat.blocks[0];
    expect(b.byHeat).toBe(true);
    expect(b.groups.map((g) => [g.heat, g.rows.map((r) => `${r.code} ${r.classCode} ${r.name}`)])).toEqual([
      [1, ['1-1 602 李大同', '1-3 601 陳志強']],
      [3, ['3-2 601 王小明', '3-4 602 林家豪']],
    ]);
    expect(b.cells[0].lines.map((l) => `${l.code} ${l.name}`)).toEqual(['3-2 王小明', '1-3 陳志強']);
    // Excel
    const byHeat = checkInTable([heat]).rows.map((r) => [r[5], r[6], r[7], r[9]]);
    expect(byHeat).toEqual([
      ['六男 60M 預賽 第1組', '1-1', '602', '李大同'],
      ['六男 60M 預賽 第1組', '1-3', '601', '陳志強'],
      ['六男 60M 預賽 第3組', '3-2', '601', '王小明'],
      ['六男 60M 預賽 第3組', '3-4', '602', '林家豪'],
    ]);
    const byClass = checkInTable([heat], 'class').rows.map((r) => [r[5], r[6], r[7], r[9]]);
    expect(byClass).toEqual([
      ['六男 60M 預賽', '3-2', '601', '王小明'],
      ['六男 60M 預賽', '1-3', '601', '陳志強'],
      ['六男 60M 預賽', '1-1', '602', '李大同'],
      ['六男 60M 預賽', '3-4', '602', '林家豪'],
    ]);
    // 田賽、沒抽籤的大隊接力只有班級格
    const all = checkInSheets(input());
    expect(all.find((s) => s.eventId === 'e-jump')!.blocks[0].byHeat).toBe(false);
    // 4×100 接力抽好組道：可以依組道印；每一隊帶背心顏色（settings.relayBibs）
    const withBib = checkInSheets({ ...input(), relayBibs: { '601-4×100接力-女-1': '紅' } }).find((s) => s.eventId === 'e-relay')!;
    expect(withBib.blocks[0].byHeat).toBe(true);
    expect(withBib.blocks[0].cells.find((c) => c.classCode === '601')?.bib).toBe('紅');
    expect(withBib.blocks[0].groups.flatMap((g) => g.rows).filter((r) => r.classCode === '601').every((r) => r.bib === '紅')).toBe(true);
    expect(checkInTable([withBib]).rows.find((r) => r[7] === '601')?.[11]).toBe('紅');
    expect(all.find((s) => s.eventId === 'e-big')!.blocks[0].byHeat).toBe(false);
    // 接力依班級：同一隊的隊員維持棒次順序
    const both = { ...input(), drawCodes: { ...drawCodes, '602-4×100接力-女-1': '1-1' } };
    const relay = checkInSheets(both).find((s) => s.eventId === 'e-relay')!;
    const relayRows = checkInTable([relay], 'class').rows.map((r) => `${r[7]} ${r[8]}`);
    expect(relayRows).toEqual(['601 1', '601 2', '601 3', '601 4', '601 候補1', '602 1', '602 2', '602 3', '602 4']);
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
    expect(second.map((u) => u.unitId)).toEqual(['6-跳高-男-final', '6-跳遠-女-final', '6-4×100接力-女-final', '6-大隊接力-全-final', 'champion-6']);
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
    expect(batches[0].units.map((u) => u.unitId)).toEqual(['6-60M-男-final', '6-跳高-男-final', '6-4×100接力-女-final', '6-大隊接力-全-final', 'champion-6']);
    expect(batches[1].units.map((u) => u.unitId)).toEqual(['6-跳遠-女-final']);

    const slotOf = awardSlotResolver({ events, days, awardSlots: slots });
    expect(slotOf(def('6-60M-男-final'))).toEqual({ eventId: 'e-award2', autoId: 'e-award1', manual: true });
    expect(slotOf(def('6-跳遠-女-final'))).toEqual({ eventId: null, autoId: 'e-award2', manual: true });
    expect(slotOf(def('6-跳高-男-final'))).toEqual({ eventId: 'e-award2', autoId: 'e-award2', manual: false });
    expect(awardCeremonies({ events, days, venues }).map((c) => c.eventId)).toEqual(['e-award1', 'e-award2']);
  });

  it('田徑總錦標：每個年級一項，放在最後一個頒獎梯次的最後面；決賽全部公布才列名次', () => {
    const units = { [heat.id]: heat, [fin.id]: fin, [relay.id]: relay };
    const champ = (i: SheetInput) => awardBatches(i).flatMap((b) => b.units).find((u) => u.unitId === 'champion-6')!;
    // 跳高、跳遠、大隊接力還沒公布
    expect(champ(input(units))).toMatchObject({ label: '六年級 田徑總錦標', published: false, rows: [] });
    // 全部公布（沒成績的項目公布了也算）：602 60M 第一 7 分＋接力第一 10 分
    const all = Object.fromEntries(
      input(units).defs.filter((d) => d.round === 'final').map((d) => [d.id, units[d.id as keyof typeof units] ?? unit(d.id, [], 'published')]),
    );
    const c = champ(input({ ...all, [heat.id]: heat }));
    expect(c.published).toBe(true);
    expect(c.rows.map((r) => [r.place, r.classCode, r.name, r.mark])).toEqual([
      [1, '602', '冠軍', '17 分'],
      [2, '601', '亞軍', '11 分'],
    ]);
    // 手動指定到其他梯次
    const moved = awardBatches({ ...input(units), awardSlots: { 'champion-6': 'other' } });
    expect(moved.at(-1)).toMatchObject({ title: '其他' });
    expect(moved.at(-1)!.units.map((u) => u.unitId)).toEqual(['champion-6']);
  });

  it('沒有頒獎梯次時放在「其他」；CSV 平面表', () => {
    const batches = awardBatches({ ...input({ [fin.id]: fin }), events: events.filter((e) => !e.title.includes('頒獎')) });
    expect(batches).toHaveLength(1);
    expect(batches[0]).toMatchObject({ title: '其他', event: null });
    const t = awardTable(batches);
    expect(t.rows).toContainEqual(['其他', '', '六男 60M 決賽', '1', '602', '李大同', '8.10', '7']);
    expect(t.rows).toContainEqual(['其他', '', '六女 跳遠', '', '', '成績還沒公布', '', '']);
  });

  it('頒獎點名卡：只有已公布的決賽，一項一張；接力只寫班級；一張 A4 四張', () => {
    const cards = awardCards(input({ [heat.id]: heat, [fin.id]: fin, [relay.id]: relay }));
    expect(cards.map((c) => [c.gradeLabel, c.itemLabel, c.batch])).toEqual([
      ['六年級', '男生組 60公尺', '頒獎：六年級 60M'],
      ['六年級', '女生組 4×100接力', '六年級頒獎'],
    ]);
    expect(cards[0].rows).toEqual([
      { place: 1, classCode: '602', name: '李大同' },
      { place: 2, classCode: '601', name: '王小明' },
    ]);
    expect(cards[1].rows.map((r) => [r.classCode, r.name])).toEqual([
      ['602', null],
      ['601', null],
    ]);
    expect(awardCards(input({ [heat.id]: heat, [fin.id]: fin, [relay.id]: relay }), { grade: 5 })).toEqual([]);
    expect(awardCardPages([...cards, ...cards, cards[0]]).map((p) => p.length)).toEqual([4, 1]);
    expect(awardCardTable(cards).rows[0]).toEqual(['六年級', '男生組 60公尺', '1', '602', '李大同', '頒獎：六年級 60M', cards[0].when]);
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

describe('一筆賽程好幾個項目的順序', () => {
  it('「100M + 60M 徑賽決賽」：先全部年級的 100M（每個年級女再男），再換 60M（12/7 使用者：跟賽程一樣）', () => {
    const list: RosterEntry[] = [5, 6].flatMap((g) =>
      (['60M', '100M'] as const).flatMap((item) =>
        (['男', '女'] as const).map((gender) => ({ ...entry(`${g}01`, item, gender, 1, `${g}${item}${gender}`), grade: g })),
      ),
    );
    const evs = [ev('e-final', '100M + 60M 徑賽決賽', 'd2', 570, { audienceIds: ['五年級', '六年級'] })];
    const cbg = { 5: ['501'], 6: ['601'] };
    const sheetDefs = resultUnits(list, evs, cbg);
    const [sheet] = checkInSheets({ defs: sheetDefs, units: {}, entries: list, drawCodes: {}, classesByGrade: cbg, events: evs, days, venues, rules: DEFAULT_SCORING_RULES });
    expect(sheet.unitIds).toEqual([
      '5-100M-女-final', '5-100M-男-final', '6-100M-女-final', '6-100M-男-final',
      '5-60M-女-final', '5-60M-男-final', '6-60M-女-final', '6-60M-男-final',
    ]);
  });
});

describe('成績記錄表照比賽先後排', () => {
  it('比賽日 → 時間；同一筆賽程照標題的項目先後、年級；沒有賽程的排最後', () => {
    const evs = [
      ev('final', '100M + 60M 徑賽決賽', 'd2', 540),
      ev('jump', '六年級 跳遠', 'd2', 480),
      ev('heat', '100M + 60M 徑賽預賽', 'd1', 600),
    ];
    const s = (unitId: string, item: string, eventId: string | null) =>
      ({ unitId, item, event: eventId ? { eventId } : null }) as unknown as RecordSheet;
    const sheets = [
      s('五高', '跳高', null),
      s('五60決', '60M', 'final'),
      s('五100決', '100M', 'final'),
      s('六60預', '60M', 'heat'),
      s('六60決', '60M', 'final'),
      s('六100決', '100M', 'final'),
      s('六跳遠', '跳遠', 'jump'),
    ];
    expect(recordSheetsBySchedule(sheets, { events: evs, days }).map((x) => x.unitId)).toEqual([
      '六60預', '六跳遠', '五100決', '六100決', '五60決', '六60決', '五高',
    ]);
  });
});
