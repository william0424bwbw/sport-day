import { describe, expect, it } from 'vitest';
import { buildXlsx, colName, crc32, safeSheetName } from './xlsx';

/** 讀回不壓縮的 zip：檔名 → 內容 */
function unzip(bytes: Uint8Array): Record<string, string> {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const dec = new TextDecoder();
  const out: Record<string, string> = {};
  let p = 0;
  while (view.getUint32(p, true) === 0x04034b50) {
    const size = view.getUint32(p + 18, true);
    const nameLen = view.getUint16(p + 26, true);
    const name = dec.decode(bytes.subarray(p + 30, p + 30 + nameLen));
    const data = bytes.subarray(p + 30 + nameLen, p + 30 + nameLen + size);
    expect(view.getUint32(p + 14, true)).toBe(crc32(data));
    out[name] = dec.decode(data);
    p += 30 + nameLen + size;
  }
  return out;
}

describe('xlsx 產生器', () => {
  it('crc32、欄名、工作表名稱', () => {
    expect(crc32(new TextEncoder().encode('123456789'))).toBe(0xcbf43926);
    expect([colName(0), colName(7), colName(25), colName(26)]).toEqual(['A', 'H', 'Z', 'AA']);
    expect(safeSheetName('a/b:c')).toBe('abc');
  });

  it('工作表、合併儲存格、名稱範圍、文字跳脫', () => {
    const files = unzip(
      buildXlsx([
        {
          name: '立定跳遠',
          cols: [10, 10],
          rows: [{ cells: [{ v: '標題 <A&B>' }, { v: '' }] }, { cells: [{ v: '班級' }, { v: '1.50', style: { color: 'FF0000', fill: 'F2DCDB' } }] }],
          merges: ['A1:B1'],
          definedName: { name: '名單_立定跳遠', ref: 'A2:B2' },
        },
      ]),
    );
    expect(Object.keys(files)).toEqual(['[Content_Types].xml', '_rels/.rels', 'xl/workbook.xml', 'xl/_rels/workbook.xml.rels', 'xl/styles.xml', 'xl/worksheets/sheet1.xml']);
    expect(files['xl/workbook.xml']).toContain('<sheet name="立定跳遠" sheetId="1" r:id="rId1"/>');
    expect(files['xl/workbook.xml']).toContain(`<definedName name="名單_立定跳遠">'立定跳遠'!$A$2:$B$2</definedName>`);
    const sheet = files['xl/worksheets/sheet1.xml'];
    expect(sheet).toContain('標題 &lt;A&amp;B&gt;');
    // 成績存成文字，不會變成 1.5
    expect(sheet).toContain('t="inlineStr"><is><t xml:space="preserve">1.50</t>');
    expect(sheet).toContain('<mergeCell ref="A1:B1"/>');
    expect(files['xl/styles.xml']).toContain('<color rgb="FFFF0000"/>');
    expect(files['xl/styles.xml']).toContain('<fgColor rgb="FFF2DCDB"/>');
  });
});
