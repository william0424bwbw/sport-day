// 最小的 .xlsx 產生器（獎狀套印用）：多個工作表、合併儲存格、欄寬列高、字型／底色／框線／置中、
// 名稱範圍（Word 合併列印可以選這個範圍，略過第 1 列標題）。不壓縮的 zip（Excel、Word、LibreOffice 都能開）。
// 不用套件：只需要這幾樣，自己寫比載入整個 Excel 函式庫小很多。

export interface XStyle {
  font?: string;
  size?: number;
  bold?: boolean;
  /** 字的顏色，例 FF0000 */
  color?: string;
  /** 底色，例 FFF2CC */
  fill?: string;
  border?: boolean;
  wrap?: boolean;
  align?: 'center' | 'left';
}

export interface XCell {
  v: string;
  style?: XStyle;
}

export interface XSheet {
  name: string;
  /** 欄寬（Excel 的字元數） */
  cols: number[];
  rows: { cells: XCell[]; height?: number }[];
  /** 合併儲存格，例 A1:H1 */
  merges?: string[];
  /** 名稱範圍：{ name: '名單_立定跳遠', ref: 'A2:H30' } */
  definedName?: { name: string; ref: string };
}

// ---- zip（不壓縮） ----

const CRC_TABLE = (() => {
  const t = new Uint32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    t[n] = c >>> 0;
  }
  return t;
})();

export function crc32(data: Uint8Array): number {
  let c = 0xffffffff;
  for (let i = 0; i < data.length; i++) c = CRC_TABLE[(c ^ data[i]) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}

export function zipStore(files: { name: string; data: Uint8Array }[]): Uint8Array {
  const enc = new TextEncoder();
  const chunks: Uint8Array[] = [];
  const central: Uint8Array[] = [];
  let offset = 0;
  for (const f of files) {
    const name = enc.encode(f.name);
    const crc = crc32(f.data);
    const local = new DataView(new ArrayBuffer(30));
    local.setUint32(0, 0x04034b50, true);
    local.setUint16(4, 20, true);
    local.setUint16(6, 0x0800, true); // 檔名是 UTF-8
    local.setUint16(8, 0, true); // 不壓縮
    local.setUint32(14, crc, true);
    local.setUint32(18, f.data.length, true);
    local.setUint32(22, f.data.length, true);
    local.setUint16(26, name.length, true);
    chunks.push(new Uint8Array(local.buffer), name, f.data);

    const cd = new DataView(new ArrayBuffer(46));
    cd.setUint32(0, 0x02014b50, true);
    cd.setUint16(4, 20, true);
    cd.setUint16(6, 20, true);
    cd.setUint16(8, 0x0800, true);
    cd.setUint32(16, crc, true);
    cd.setUint32(20, f.data.length, true);
    cd.setUint32(24, f.data.length, true);
    cd.setUint16(28, name.length, true);
    cd.setUint32(42, offset, true);
    central.push(new Uint8Array(cd.buffer), name);
    offset += 30 + name.length + f.data.length;
  }
  const cdSize = central.reduce((n, c) => n + c.length, 0);
  const end = new DataView(new ArrayBuffer(22));
  end.setUint32(0, 0x06054b50, true);
  end.setUint16(8, files.length, true);
  end.setUint16(10, files.length, true);
  end.setUint32(12, cdSize, true);
  end.setUint32(16, offset, true);
  const all = [...chunks, ...central, new Uint8Array(end.buffer)];
  const out = new Uint8Array(all.reduce((n, c) => n + c.length, 0));
  let p = 0;
  for (const c of all) {
    out.set(c, p);
    p += c.length;
  }
  return out;
}

// ---- xlsx ----

const esc = (s: string) =>
  s
    // XML 不允許的控制字元拿掉（換行、tab 保留）
    // eslint-disable-next-line no-control-regex
    .replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/g, '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');

/** 0 → A、26 → AA */
export function colName(i: number): string {
  let s = '';
  for (let n = i + 1; n > 0; n = Math.floor((n - 1) / 26)) s = String.fromCharCode(65 + ((n - 1) % 26)) + s;
  return s;
}

/** 工作表名稱：Excel 不允許 \ / ? * [ ] :，最多 31 字 */
export const safeSheetName = (s: string) => s.replace(/[\\/?*[\]:]/g, '').slice(0, 31) || 'Sheet';

class StyleTable {
  fonts: string[] = [];
  fills: string[] = ['<fill><patternFill patternType="none"/></fill>', '<fill><patternFill patternType="gray125"/></fill>'];
  xfs: string[] = [];
  private fontIdx = new Map<string, number>();
  private fillIdx = new Map<string, number>();
  private xfIdx = new Map<string, number>();

  constructor() {
    this.id({});
  }

  id(s: XStyle): number {
    const key = JSON.stringify([s.font, s.size, s.bold, s.color, s.fill, s.border, s.wrap, s.align]);
    const hit = this.xfIdx.get(key);
    if (hit !== undefined) return hit;
    const fontXml = `<font>${s.bold ? '<b/>' : ''}<sz val="${s.size ?? 12}"/>${s.color ? `<color rgb="FF${s.color}"/>` : ''}<name val="${esc(s.font ?? '微軟正黑體')}"/><charset val="136"/></font>`;
    let font = this.fontIdx.get(fontXml);
    if (font === undefined) {
      font = this.fonts.push(fontXml) - 1;
      this.fontIdx.set(fontXml, font);
    }
    let fill = 0;
    if (s.fill) {
      const fillXml = `<fill><patternFill patternType="solid"><fgColor rgb="FF${s.fill}"/><bgColor indexed="64"/></patternFill></fill>`;
      const f = this.fillIdx.get(fillXml);
      fill = f ?? this.fills.push(fillXml) - 1;
      this.fillIdx.set(fillXml, fill);
    }
    const align = `<alignment horizontal="${s.align ?? 'center'}" vertical="center"${s.wrap ? ' wrapText="1"' : ''}/>`;
    const xf = `<xf numFmtId="49" fontId="${font}" fillId="${fill}" borderId="${s.border ? 1 : 0}" xfId="0" applyNumberFormat="1" applyFont="1" applyFill="1" applyBorder="1" applyAlignment="1">${align}</xf>`;
    const idx = this.xfs.push(xf) - 1;
    this.xfIdx.set(key, idx);
    return idx;
  }

  xml(): string {
    const thin = '<left style="thin"><color auto="1"/></left><right style="thin"><color auto="1"/></right><top style="thin"><color auto="1"/></top><bottom style="thin"><color auto="1"/></bottom><diagonal/>';
    return (
      '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' +
      '<styleSheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">' +
      `<fonts count="${this.fonts.length}">${this.fonts.join('')}</fonts>` +
      `<fills count="${this.fills.length}">${this.fills.join('')}</fills>` +
      `<borders count="2"><border><left/><right/><top/><bottom/><diagonal/></border><border>${thin}</border></borders>` +
      '<cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs>' +
      `<cellXfs count="${this.xfs.length}">${this.xfs.join('')}</cellXfs>` +
      '<cellStyles count="1"><cellStyle name="Normal" xfId="0" builtinId="0"/></cellStyles>' +
      '</styleSheet>'
    );
  }
}

function sheetXml(sheet: XSheet, styles: StyleTable): string {
  const cols = sheet.cols.map((w, i) => `<col min="${i + 1}" max="${i + 1}" width="${w}" customWidth="1"/>`).join('');
  const rows = sheet.rows
    .map((r, ri) => {
      const cells = r.cells
        .map((c, ci) => {
          const s = styles.id(c.style ?? {});
          const ref = `${colName(ci)}${ri + 1}`;
          // 一律存成文字（成績、班級號碼不要被 Excel 改成數字，例 1.50 → 1.5）
          return c.v === '' ? `<c r="${ref}" s="${s}"/>` : `<c r="${ref}" s="${s}" t="inlineStr"><is><t xml:space="preserve">${esc(c.v)}</t></is></c>`;
        })
        .join('');
      return `<row r="${ri + 1}"${r.height ? ` ht="${r.height}" customHeight="1"` : ''}>${cells}</row>`;
    })
    .join('');
  const merges = sheet.merges?.length ? `<mergeCells count="${sheet.merges.length}">${sheet.merges.map((m) => `<mergeCell ref="${m}"/>`).join('')}</mergeCells>` : '';
  return (
    '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' +
    '<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships">' +
    (cols ? `<cols>${cols}</cols>` : '') +
    `<sheetData>${rows}</sheetData>${merges}` +
    '<pageMargins left="0.5" right="0.5" top="0.6" bottom="0.6" header="0.3" footer="0.3"/>' +
    '</worksheet>'
  );
}

/** 產生 .xlsx 檔案內容 */
export function buildXlsx(sheets: XSheet[]): Uint8Array {
  const enc = new TextEncoder();
  const styles = new StyleTable();
  const names = new Set<string>();
  const sheetNames = sheets.map((s) => {
    let n = safeSheetName(s.name);
    for (let i = 2; names.has(n); i++) n = `${safeSheetName(s.name).slice(0, 28)}(${i})`;
    names.add(n);
    return n;
  });
  const sheetFiles = sheets.map((s, i) => ({ name: `xl/worksheets/sheet${i + 1}.xml`, data: enc.encode(sheetXml(s, styles)) }));
  const quote = (n: string) => `'${n.replace(/'/g, "''")}'`;
  const absRef = (ref: string) => ref.replace(/([A-Z]+)(\d+)/g, '$$$1$$$2');
  const defined = sheets
    .map((s, i) => (s.definedName ? `<definedName name="${esc(s.definedName.name)}">${esc(`${quote(sheetNames[i])}!${absRef(s.definedName.ref)}`)}</definedName>` : ''))
    .join('');
  const workbook =
    '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' +
    '<workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships">' +
    `<sheets>${sheetNames.map((n, i) => `<sheet name="${esc(n)}" sheetId="${i + 1}" r:id="rId${i + 1}"/>`).join('')}</sheets>` +
    (defined ? `<definedNames>${defined}</definedNames>` : '') +
    '</workbook>';
  const workbookRels =
    '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' +
    '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">' +
    sheets.map((_, i) => `<Relationship Id="rId${i + 1}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet${i + 1}.xml"/>`).join('') +
    `<Relationship Id="rId${sheets.length + 1}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/>` +
    '</Relationships>';
  const contentTypes =
    '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' +
    '<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">' +
    '<Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>' +
    '<Default Extension="xml" ContentType="application/xml"/>' +
    '<Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/>' +
    '<Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/>' +
    sheets.map((_, i) => `<Override PartName="/xl/worksheets/sheet${i + 1}.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>`).join('') +
    '</Types>';
  const rootRels =
    '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' +
    '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">' +
    '<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/>' +
    '</Relationships>';
  // styles 要在所有工作表產生完（樣式都登記了）之後才寫
  return zipStore([
    { name: '[Content_Types].xml', data: enc.encode(contentTypes) },
    { name: '_rels/.rels', data: enc.encode(rootRels) },
    { name: 'xl/workbook.xml', data: enc.encode(workbook) },
    { name: 'xl/_rels/workbook.xml.rels', data: enc.encode(workbookRels) },
    { name: 'xl/styles.xml', data: enc.encode(styles.xml()) },
    ...sheetFiles,
  ]);
}
