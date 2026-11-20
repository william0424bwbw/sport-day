import { describe, expect, it } from 'vitest';
import {
  applyNameMode,
  maskName,
  mergeRoster,
  parseFormResponses,
  parseName,
  parseTable,
  type RosterEntry,
} from './roster';

// 欄名照 2026 年的 Google 表單；姓名都是假的
const HEADER = [
  '時間戳記', '年級', '班級',
  '網球擲遠-男生-1', '網球擲遠-男生-2', '立定跳遠-女生-1',
  '班級 2',
  '立定跳遠 -- 男生-1', '網球(壘球)擲遠 -- 女生-1', '60M -- 男生-2',
  '班級 3',
  '60M -- 男生-1 2', '60M -- 男生-2 2', '100M -- 女生-1 2', '跳高 -- 男生', '跳遠 -- 女生',
  '男生組 - 選手1', '男生組 - 選手2', '男生組 - 候補1  (若無可不填) ', '女生組 - 選手1',
  '電子郵件地址',
];
const row = (cells: Record<string, string>) => HEADER.map((h) => cells[h] ?? '');

describe('parseTable', () => {
  it('CSV：引號、逗號、換行', () => {
    expect(parseTable('a,"b,1","c ""x"""\n1,2,3\n')).toEqual([
      ['a', 'b,1', 'c "x"'],
      ['1', '2', '3'],
    ]);
  });
  it('從試算表複製的 TSV', () => {
    expect(parseTable('班級\t60M -- 男生-1\r\n601\t王小明\r\n')).toEqual([
      ['班級', '60M -- 男生-1'],
      ['601', '王小明'],
    ]);
  });
});

describe('parseName', () => {
  it('各種寫法拆成座號、姓名', () => {
    expect(parseName('50601 王小明', '506')).toEqual({ seat: '1', name: '王小明' });
    expect(parseName('60203李大華', '602')).toEqual({ seat: '3', name: '李大華' });
    expect(parseName('1號陳一', '507')).toEqual({ seat: '1', name: '陳一' });
    expect(parseName('3林二', '508')).toEqual({ seat: '3', name: '林二' });
    expect(parseName('04張三', '306')).toEqual({ seat: '4', name: '張三' });
    expect(parseName('2 劉四', '508')).toEqual({ seat: '2', name: '劉四' });
    expect(parseName('黃五(12)', '601')).toEqual({ seat: '12', name: '黃五' });
    expect(parseName('趙六', '601')).toEqual({ seat: null, name: '趙六' });
    expect(parseName('  ', '601')).toBeNull();
    expect(parseName('無', '601')).toBeNull();
  });
});

describe('parseFormResponses', () => {
  const rows = [
    HEADER,
    row({ 年級: '高年級', '班級 3': '601.0', '60M -- 男生-1 2': '王小明', '60M -- 男生-2 2': '60103李大華', '100M -- 女生-1 2': '陳美美', '跳高 -- 男生': '林高高', '跳遠 -- 女生': '吳遠遠', '男生組 - 選手1': '王小明', '男生組 - 選手2': '張接力', '男生組 - 候補1  (若無可不填) ': '黃候補', '電子郵件地址': 'teacher@example.com' }),
    row({ 年級: '中年級', '班級 2': '302', '立定跳遠 -- 男生-1': '周跳跳', '網球(壘球)擲遠 -- 女生-1': '鄭網網' }),
    row({ 年級: '中年級', '班級 2': '401', '網球(壘球)擲遠 -- 女生-1': '許壘壘', '60M -- 男生-2': '蔡跑跑' }),
    row({ 年級: '低年級', 班級: '101', '網球擲遠-男生-1': '1號簡一', '網球擲遠-男生-2': '無', '立定跳遠-女生-1': '江二' }),
    // 302 又交了一次：用最後一次
    row({ 年級: '中年級', '班級 2': '302', '立定跳遠 -- 男生-1': '周改改', '網球(壘球)擲遠 -- 女生-1': '鄭網網' }),
    row({ 年級: '高年級', '班級 3': '七年一班', '60M -- 男生-1 2': '錯錯' }),
  ];
  const r = parseFormResponses(rows);
  const find = (id: string) => r.entries.find((e) => e.id === id);

  it('讀出每班的選手、項目、性別、名額', () => {
    expect(r.classes).toEqual(['101', '302', '401', '601']);
    expect(find('601-60M-男-1')).toMatchObject({ grade: 6, name: '王小明', seat: null, reserve: false });
    expect(find('601-60M-男-2')).toMatchObject({ name: '李大華', seat: '3' });
    expect(find('601-100M-女-1')?.name).toBe('陳美美');
    expect(find('601-跳高-男-1')?.name).toBe('林高高');
    expect(find('601-跳遠-女-1')?.name).toBe('吳遠遠');
    expect(find('101-網球擲遠-男-1')).toMatchObject({ seat: '1', name: '簡一' });
    expect(find('101-網球擲遠-男-2')).toBeUndefined(); // 「無」不算
    expect(find('101-立定跳遠-女-1')?.name).toBe('江二');
  });

  it('網球(壘球)擲遠：三年級網球、四年級壘球', () => {
    expect(find('302-網球擲遠-女-1')?.name).toBe('鄭網網');
    expect(find('401-壘球擲遠-女-1')?.name).toBe('許壘壘');
  });

  it('接力：選手 1～4、候補 5～6', () => {
    expect(find('601-4×100接力-男-1')?.name).toBe('王小明');
    expect(find('601-4×100接力-男-2')?.name).toBe('張接力');
    expect(find('601-4×100接力-男-5')).toMatchObject({ name: '黃候補', reserve: true });
  });

  it('同一班交兩次用最後一次；看不懂的班級提醒；不存電子郵件', () => {
    expect(find('302-立定跳遠-男-1')?.name).toBe('周改改');
    expect(r.warnings.some((w) => w.includes('302') && w.includes('不只一次'))).toBe(true);
    expect(r.warnings.some((w) => w.includes('七年一班'))).toBe(true);
    expect(JSON.stringify(r.entries)).not.toContain('example.com');
  });

  it('沒有班級欄時提示', () => {
    expect(parseFormResponses([['a', 'b'], ['1', '2']]).warnings[0]).toContain('班級');
  });
});

describe('mergeRoster', () => {
  const e = (classCode: string, name: string): RosterEntry => ({
    id: `${classCode}-60M-男-1`, classCode, grade: Number(classCode[0]), item: '60M', gender: '男', slot: 1, reserve: false, seat: null, name,
  });
  it('這次有出現的班級整份取代，其他班不動', () => {
    const merged = mergeRoster([e('601', '舊一'), e('602', '舊二')], { entries: [e('601', '新一')], classes: ['601'], warnings: [] });
    expect(merged.map((x) => x.name)).toEqual(['新一', '舊二']);
  });
});

describe('姓名顯示方式', () => {
  it('遮名', () => {
    expect(maskName('王小明')).toBe('王○明');
    expect(maskName('陳林鈺淇')).toBe('陳○○淇');
    expect(maskName('林丹')).toBe('林○');
  });
  it('不顯示只留座號', () => {
    const list = applyNameMode(
      [{ id: 'x', classCode: '601', grade: 6, item: '60M', gender: '男', slot: 1, reserve: false, seat: '3', name: '王小明' }],
      'hidden',
    );
    expect(list[0]).toMatchObject({ name: '', seat: '3' });
  });
});
