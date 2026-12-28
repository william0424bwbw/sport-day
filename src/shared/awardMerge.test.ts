import { describe, expect, it } from 'vitest';
import { awardMergeBook, classLabel, placeLabel } from './awardMerge';
import { DEFAULT_SCORING_RULES } from './competition';
import { resultUnits } from './results';
import type { ResultRow, ResultUnit } from './resultTypes';
import type { RosterEntry } from './roster';
import type { SheetInput } from './sheets';
import type { ScheduleEvent } from './types';

// 姓名都是假的
const entry = (classCode: string, item: string, gender: '男' | '女', slot: number, name: string): RosterEntry => ({
  id: `${classCode}-${item}-${gender}-${slot}`,
  classCode,
  grade: Number(classCode[0]),
  item,
  gender,
  slot,
  reserve: false,
  seat: null,
  name,
});
const row = (key: string, mark: string, heat: number | null = null): ResultRow => ({ key, classCode: key.slice(0, 3), heat, lane: null, mark, status: '', place: null });
const unit = (id: string, rows: ResultRow[], status: 'draft' | 'published' = 'published'): ResultUnit => ({
  id,
  status,
  ruleId: null,
  qualifyN: null,
  rows,
  photos: [],
  updatedAt: 1,
  updatedBy: 'admin',
  publishedAt: 1,
  lanesPublishedAt: null,
});
const ev = (id: string, title: string): ScheduleEvent => ({
  id,
  dateId: 'd1',
  venueIds: [],
  startMin: 480,
  endMin: 500,
  title,
  color: 'blue',
  checkInOffsetMin: 15,
  checkInPlace: '',
  linkPrev: false,
  referees: [],
  equipment: [],
  attachments: [],
  laneNote: '',
  actualStartMin: null,
  actualEndMin: null,
});

const entries: RosterEntry[] = [
  entry('106', '立定跳遠', '男', 1, '王一男'),
  entry('107', '立定跳遠', '男', 1, '李二男'),
  entry('101', '立定跳遠', '女', 1, '陳一女'),
  entry('102', '立定跳遠', '女', 1, '林二女'),
  entry('302', '100M', '男', 1, '張三男'),
  entry('303', '100M', '男', 1, '黃四男'),
  ...['甲', '乙', '丙', '丁'].map((n, i) => entry('501', '4×100接力', '男', i + 1, `${n}五一`)),
  ...['戊', '己', '庚', '辛'].map((n, i) => entry('502', '4×100接力', '男', i + 1, `${n}五二`)),
];
const events = [ev('e1', '三年級100M預賽'), ev('e2', '三年級100M決賽'), ev('e3', '一年級對列接力')];

const input = (units: ResultUnit[], meetRecords: SheetInput['meetRecords'] = {}): SheetInput => ({
  defs: resultUnits(entries, events, { 1: ['101', '102', '106', '107'], 3: ['302', '303'], 5: ['501', '502'] }),
  units: Object.fromEntries(units.map((u) => [u.id, u])),
  entries,
  drawCodes: {},
  classesByGrade: { 1: ['101', '102', '106', '107'], 3: ['302', '303'], 5: ['501', '502'] },
  events,
  days: [],
  venues: [],
  rules: DEFAULT_SCORING_RULES,
  meetName: '大灣國小108周年校慶運動會',
  meetRecords,
});

describe('獎狀套印（awardMergeBook）', () => {
  it('寫法：一年06班、第三名', () => {
    expect(classLabel('106')).toBe('一年06班');
    expect(classLabel('510')).toBe('五年10班');
    expect(placeLabel(3)).toBe('第三名');
  });

  it('一個項目一個工作表；男生在前；成績加單位；標題用大會名稱', () => {
    const book = awardMergeBook(
      input([
        unit('1-立定跳遠-女-final', [row('101-立定跳遠-女-1', '1.44'), row('102-立定跳遠-女-1', '1.37')]),
        unit('1-立定跳遠-男-final', [row('106-立定跳遠-男-1', '1.55'), row('107-立定跳遠-男-1', '1.49')]),
      ]),
    );
    const sheet = book.find((s) => s.name === '立定跳遠')!;
    expect(sheet.title).toBe('大灣國小108周年校慶運動會立定跳遠決賽獲獎名單');
    expect(sheet.header).toEqual(['參賽項目', '班級', '姓名', 'sex', '年級', '成績', '名次', '分數', '備註']);
    expect(sheet.rows.map((r) => r.cells)).toEqual([
      ['立定跳遠', '一年06班', '王一男', '男', '一年', '1.55 公尺', '第一名', '7', ''],
      ['立定跳遠', '一年07班', '李二男', '男', '一年', '1.49 公尺', '第二名', '5', ''],
      ['立定跳遠', '一年01班', '陳一女', '女', '一年', '1.44 公尺', '第一名', '7', ''],
      ['立定跳遠', '一年02班', '林二女', '女', '一年', '1.37 公尺', '第二名', '5', ''],
    ]);
    expect(sheet.rows.map((r) => r.band)).toEqual([0, 0, 1, 1]);
  });

  it('分數用總錦標積分，同名次平均分攤', () => {
    const jump = ['501', '502', '503', '504'].map((c) => entry(c, '跳高', '男', 1, `${c}男`));
    const all = [...entries, ...jump];
    const base = input([]);
    const unitOf = unit('5-跳高-男-final', [
      ...['501', '502', '503'].map((c) => ({ ...row(`${c}-跳高-男-1`, '1.00'), place: 1 })),
      { ...row('504-跳高-男-1', '1.00'), place: 4 },
    ]);
    const book = awardMergeBook({ ...base, entries: all, defs: resultUnits(all, events, base.classesByGrade), units: { [unitOf.id]: unitOf } });
    // 三人並列第 1：(5+3+2)/3 ≈ 3.33；第 4 名 1 分
    expect(book.find((s) => s.name === '跳高')!.rows.map((r) => [r.cells[6], r.cells[7]])).toEqual([
      ['第一名', '3.33'], ['第一名', '3.33'], ['第一名', '3.33'], ['第四名', '1'],
    ]);
  });

  it('還沒公布的決賽不列', () => {
    const book = awardMergeBook(input([unit('1-立定跳遠-男-final', [row('106-立定跳遠-男-1', '1.55')], 'draft')]));
    expect(book.find((s) => s.name === '立定跳遠')!.rows).toEqual([]);
  });

  it('接力一位隊員一列，同一隊名次、成績一樣；工作表名稱照舊檔、沒有冠亞季殿表', () => {
    const book = awardMergeBook(
      input([unit('5-4×100接力-男-final', [row('501-4×100接力-男', '63.78'), row('502-4×100接力-男', '63.82')])]),
    );
    const relay = book.find((s) => s.name === '400公尺接力')!;
    expect(relay.rows).toHaveLength(8);
    expect(relay.rows[0].cells).toEqual(['400接力', '五年01班', '甲五一', '男', '五年', '1分03秒78', '第一名', '10', '']);
    expect(relay.rows[7].cells.slice(1, 3)).toEqual(['五年02班', '辛五二']);
    expect(relay.rows[7].cells.slice(6, 8)).toEqual(['第二名', '6']);
    expect(book.filter((s) => s.name.includes('400'))).toHaveLength(1);
  });

  it('大隊接力、精神總錦標：一班一列，照學校舊檔的欄位；該年級決賽全部公布才列總錦標', () => {
    const jump = [
      unit('1-立定跳遠-男-final', [row('106-立定跳遠-男-1', '1.55'), row('107-立定跳遠-男-1', '1.49')]),
      unit('1-立定跳遠-女-final', [row('101-立定跳遠-女-1', '1.44')]),
    ];
    const relay = unit('1-對列接力-全-final', [row('107', '289.82'), row('101', '293.37')]);
    const partial = awardMergeBook(input(jump));
    expect(partial.find((s) => s.name === '總錦標')!.rows).toEqual([]);

    const book = awardMergeBook(input([...jump, relay]));
    const big = book.find((s) => s.name === '大隊接力')!;
    expect(big).toMatchObject({ kind: 'plain', title: '', header: ['比賽項目', '班級', '成績', '名次'] });
    expect(big.rows.map((r) => r.cells)).toEqual([
      ['對列接力', '一年07班', '4分49秒82', '第一名'],
      ['對列接力', '一年01班', '4分53秒37', '第二名'],
    ]);
    // 107：接力 10＋跳遠第二 5；101：接力 6＋跳遠第一 7；106：跳遠第一 7
    expect(book.find((s) => s.name === '總錦標')!.rows.map((r) => r.cells)).toEqual([
      ['精神總錦標', '一年07班', '15分', '冠軍'],
      ['精神總錦標', '一年01班', '13分', '亞軍'],
      ['精神總錦標', '一年06班', '7分', '季軍'],
    ]);
  });

  it('破大會紀錄：預賽破了，決賽要比預賽的新紀錄更好才算決賽破；名單備註紅字', () => {
    const book = awardMergeBook(
      input(
        [
          unit('3-100M-男-heat', [row('302-100M-男-1', '15.09', 1), row('303-100M-男-1', '16.00', 1)]),
          unit('3-100M-男-final', [row('302-100M-男-1', '14.63'), row('303-100M-男-1', '15.50')]),
        ],
        { '3-100M-男': { mark: '15.76', holder: '某某，94 年' } },
      ),
    );
    const rec = book.find((s) => s.name === '破大會紀錄')!;
    expect(rec.rows.map((r) => r.cells)).toEqual([
      ['三年級\n100公尺', '三年02班', '張三男', '男', '15.09 秒', '15.76 秒\n（某某，94 年）', '預賽破大會紀錄'],
      ['三年級\n100公尺', '三年02班', '張三男', '男', '14.63 秒', '15.09 秒\n（三年02班 張三男，本屆預賽）', '決賽破大會紀錄'],
    ]);
    // 303 決賽 15.50 比原紀錄好，但沒有比預賽的 15.09 好：不算破
    const list = book.find((s) => s.name === '100公尺')!;
    expect(list.rows.map((r) => [r.cells[2], r.cells[8], r.record ?? false])).toEqual([
      ['張三男', '破大會紀錄', true],
      ['黃四男', '', false],
    ]);
  });
});
