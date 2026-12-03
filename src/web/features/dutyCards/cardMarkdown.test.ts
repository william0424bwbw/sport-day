import { describe, expect, it } from 'vitest';
import { fitScales, inlineText, localizeBlocks, MIN_SCALE, localizeUrl, parseCardMarkdown, parseInline, type Block } from './cardMarkdown';
import { cardBlocks, cardUrl, DUTY_CARDS, isDutyCardChoice } from './cards';

describe('parseInline', () => {
  it('粗體、程式碼、底線空白', () => {
    expect(parseInline('按「**儲存**」看 `8.53` ＿＿＿')).toEqual([
      { t: 'text', v: '按「' },
      { t: 'bold', v: [{ t: 'text', v: '儲存' }] },
      { t: 'text', v: '」看 ' },
      { t: 'code', v: '8.53' },
      { t: 'text', v: ' ' },
      { t: 'blank', n: 3 },
    ]);
  });
  it('沒有成對的 ** 當一般文字', () => {
    expect(parseInline('a ** b')).toEqual([{ t: 'text', v: 'a ** b' }]);
  });
});

describe('parseCardMarkdown', () => {
  const md = [
    '# 當天操作卡：測試',
    '',
    '**用途**：說明。',
    '',
    '## 開始前',
    '',
    '- [ ] 確認網路',
    '- 一般項目',
    '',
    '## 操作步驟',
    '',
    '**賽前**',
    '',
    '1. 第一步',
    '2. 第二步',
    '   - 子項目一',
    '   - 子項目二',
    '',
    '**當天**',
    '',
    '3. 第三步',
    '',
    '## 聯絡窗口',
    '',
    '| 事項 | 老師 |',
    '| --- | --- |',
    '| 密碼 | ＿＿＿＿＿＿ |',
  ].join('\n');
  const blocks = parseCardMarkdown(md);

  it('標題、段落、小標', () => {
    expect(blocks.map((b) => b.t)).toEqual(['h1', 'p', 'h2', 'list', 'h2', 'sub', 'list', 'sub', 'list', 'h2', 'table']);
    expect(inlineText((blocks[0] as Extract<Block, { t: 'h1' }>).text)).toBe('當天操作卡：測試');
    expect(inlineText((blocks[5] as Extract<Block, { t: 'sub' }>).text)).toBe('賽前');
  });

  it('勾選框清單、一般清單', () => {
    const list = blocks[3] as Extract<Block, { t: 'list' }>;
    expect(list.ordered).toBe(false);
    expect(list.items.map((i) => [i.check, inlineText(i.text)])).toEqual([
      [true, '確認網路'],
      [false, '一般項目'],
    ]);
  });

  it('編號清單保留原本的號碼，縮排變子清單', () => {
    const first = blocks[6] as Extract<Block, { t: 'list' }>;
    expect(first.ordered).toBe(true);
    expect(first.items.map((i) => i.n)).toEqual([1, 2]);
    expect(first.items[1].children.map((c) => inlineText(c.text))).toEqual(['子項目一', '子項目二']);
    expect((blocks[8] as Extract<Block, { t: 'list' }>).items[0].n).toBe(3);
  });

  it('表格與空白格', () => {
    const table = blocks[10] as Extract<Block, { t: 'table' }>;
    expect(table.header.map(inlineText)).toEqual(['事項', '老師']);
    expect(table.rows[0][1]).toEqual([{ t: 'blank', n: 6 }]);
  });
});

describe('網址', () => {
  it('換成目前網站，後台網址帶 ?project=', () => {
    expect(localizeUrl('https://sport-day.teacherbear.workers.dev/admin/record', 'http://localhost:5173', 'p1')).toBe(
      'http://localhost:5173/admin/record?project=p1',
    );
    expect(localizeUrl('https://sport-day.teacherbear.workers.dev/?view=results', 'https://x.dev', 'p1')).toBe(
      'https://x.dev/?view=results',
    );
    expect(localizeUrl('8.53', 'https://x.dev', 'p1')).toBe('8.53');
  });

  it('localizeBlocks 只換程式碼裡的網址', () => {
    const blocks = localizeBlocks(parseCardMarkdown('1. 打開 `https://sport-day.teacherbear.workers.dev/admin`'), 'https://x.dev', 'p 1');
    const list = blocks[0] as Extract<Block, { t: 'list' }>;
    expect(inlineText(list.items[0].text)).toBe('打開 https://x.dev/admin?project=p+1');
  });

  it('卡片頂端的網址：記錄組帶 ?project=（同記錄組密碼的網址）', () => {
    expect(cardUrl('recorder', 'https://x.dev', 'school-1')).toBe('https://x.dev/admin/record?project=school-1');
    expect(cardUrl('command', 'https://x.dev', 'school-1')).toBe('https://x.dev');
    expect(isDutyCardChoice('all')).toBe(true);
    expect(isDutyCardChoice('nope')).toBe(false);
  });
});

describe('三張操作卡（docs/guide/card-*.md）', () => {
  for (const c of DUTY_CARDS) {
    it(`${c.label}：有標題、遇到狀況表格、聯絡窗口留空白`, () => {
      const blocks = cardBlocks(c.id);
      expect(blocks[0].t).toBe('h1');
      const tables = blocks.filter((b): b is Extract<Block, { t: 'table' }> => b.t === 'table');
      // 遇到狀況、聯絡窗口
      expect(tables.length).toBeGreaterThanOrEqual(2);
      const contact = tables[tables.length - 1];
      expect(contact.rows.every((r) => r.slice(1).every((cell) => cell.length === 1 && cell[0].t === 'blank'))).toBe(true);
      // 不會把 md 語法原樣印出來
      expect(JSON.stringify(blocks)).not.toMatch(/\*\*|\| ---|^#/);
    });
  }
});

describe('fitScales（一頁放不下時縮小字級）', () => {
  it('放得下不改；放不下縮小；最小 MIN_SCALE', () => {
    expect(fitScales({ a: 900 }, {}, 1000)).toBeNull();
    expect(fitScales({ a: 1200 }, {}, 1000)).toEqual({ a: 1000 / 1200 });
    // 只超過一點也至少縮 2%，避免一直差一點點
    expect(fitScales({ a: 1001 }, {}, 1000)).toEqual({ a: 0.98 });
    expect(fitScales({ a: 5000 }, {}, 1000)).toEqual({ a: MIN_SCALE });
    expect(fitScales({ a: 5000 }, { a: MIN_SCALE }, 1000)).toBeNull();
    expect(fitScales({ a: 900, b: 1100 }, { a: 0.9 }, 1000)).toEqual({ a: 0.9, b: 1000 / 1100 });
  });
});
