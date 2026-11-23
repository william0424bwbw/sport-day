// 選手名單：從 Google 表單回覆（試算表，一班一列）讀出每位選手的「班級、項目、性別、名額、座號、姓名」。
// 表單欄位（2026 年版）：
//   低年級：網球擲遠-男生-1 …、立定跳遠-男生-1 …
//   中年級：立定跳遠 -- 男生-1、網球(壘球)擲遠 -- 男生-1（三年級網球、四年級壘球）、60M -- 男生-1、100M …
//   高年級：60M -- 男生-1 2（重複欄名，Google 會加「 2」）、100M、壘球擲遠、跳高 -- 男生（只有 1 人）、跳遠
//           男生組 - 選手1～4、候補1～2（4×100 公尺接力）
// 欄名最後的「-1」「-2」是名額（抽籤表上一班兩格：同一班的第 1、2 位）。
// 名單一律「依班級整份取代」：重新匯入時，有出現在這次匯入的班級，舊名單整份換掉；沒出現的班級不動。
import { gradeOfClass, normalizeClass } from './competition';

export type Gender = '男' | '女';

export interface RosterEntry {
  /** 班級 + 項目 + 性別 + 名額，例如 601-60M-男-1（同一個位置重新匯入會取代） */
  id: string;
  classCode: string;
  grade: number;
  /** 統一後的項目名稱，見 ITEM_NAMES */
  item: string;
  gender: Gender;
  /** 名額：個人項目 1、2；接力 1～4 是選手、5～6 是候補 */
  slot: number;
  /** 候補（接力） */
  reserve: boolean;
  /** 座號（表單有寫才有） */
  seat: string | null;
  name: string;
}

/** 項目名稱（統一寫法） */
export const ITEM_NAMES = ['立定跳遠', '網球擲遠', '壘球擲遠', '60M', '100M', '跳高', '跳遠', '4×100接力'] as const;

export const RELAY_ITEM = '4×100接力';

/** 一班一個項目、一個性別最多幾個名額 */
export const MAX_SLOTS = 6;

export interface ParsedRoster {
  entries: RosterEntry[];
  /** 這次匯入有出現的班級（匯入時整份取代這些班） */
  classes: string[];
  /** 看不懂、略過的地方（顯示在預覽） */
  warnings: string[];
}

// ---- CSV / TSV ----

/** 解析 CSV（逗號）或從試算表複製的 TSV（Tab）；支援引號、引號內換行 */
export function parseTable(text: string): string[][] {
  const src = text.replace(/^\uFEFF/, '');
  const firstLine = src.split(/\r?\n/, 1)[0] ?? '';
  const sep = firstLine.includes('\t') ? '\t' : ',';
  const rows: string[][] = [];
  let row: string[] = [];
  let cell = '';
  let quoted = false;
  for (let i = 0; i < src.length; i++) {
    const c = src[i];
    if (quoted) {
      if (c === '"') {
        if (src[i + 1] === '"') {
          cell += '"';
          i++;
        } else quoted = false;
      } else cell += c;
    } else if (c === '"' && cell === '') quoted = true;
    else if (c === sep) {
      row.push(cell);
      cell = '';
    } else if (c === '\n' || c === '\r') {
      if (c === '\r' && src[i + 1] === '\n') i++;
      row.push(cell);
      rows.push(row);
      row = [];
      cell = '';
    } else cell += c;
  }
  if (cell !== '' || row.length) {
    row.push(cell);
    rows.push(row);
  }
  return rows.filter((r) => r.some((c) => c.trim() !== ''));
}

// ---- 欄名 → 項目、性別、名額 ----

interface Column {
  item: string;
  gender: Gender;
  slot: number;
  reserve: boolean;
}

/** 表單上的項目寫法 → 統一名稱；網球(壘球)擲遠依年級決定 */
function normalizeItem(raw: string, grade: number): string | null {
  const s = raw.replace(/\s/g, '').toUpperCase();
  if (/網球\(壘球\)擲遠|網球（壘球）擲遠/.test(s)) return grade <= 3 ? '網球擲遠' : '壘球擲遠';
  if (s.includes('立定跳遠')) return '立定跳遠';
  if (s.includes('網球')) return '網球擲遠';
  if (s.includes('壘球')) return '壘球擲遠';
  if (/^(100M|100公尺)$/.test(s)) return '100M';
  if (/^(60M|60公尺)$/.test(s)) return '60M';
  if (s === '跳高') return '跳高';
  if (s === '跳遠') return '跳遠';
  return null;
}

/**
 * 解析欄名；不是選手欄（時間戳記、年級、班級、電子郵件…）回傳 null。
 * 項目先保留原字（網球(壘球)擲遠要等知道年級才能決定），由 resolveColumn 再統一。
 */
function parseHeader(header: string): { rawItem: string; gender: Gender; slot: number; reserve: boolean } | null {
  const h = header.replace(/\(若無可不填\)|（若無可不填）/g, '').trim();
  // 接力：男生組 - 選手1、女生組 - 候補2
  let m = h.match(/^(男|女)生組\s*-\s*(選手|候補)\s*(\d)/);
  if (m) {
    const n = Number(m[3]);
    const reserve = m[2] === '候補';
    return { rawItem: RELAY_ITEM, gender: m[1] as Gender, slot: reserve ? 4 + n : n, reserve };
  }
  // 個人：網球擲遠-男生-1、60M -- 女生-2 2、跳高 -- 男生
  m = h.match(/^(.+?)\s*-{1,2}\s*(男|女)生(?:\s*-\s*(\d))?(?:\s+\d+)?$/);
  if (m) return { rawItem: m[1].trim(), gender: m[2] as Gender, slot: m[3] ? Number(m[3]) : 1, reserve: false };
  return null;
}

function resolveColumn(h: NonNullable<ReturnType<typeof parseHeader>>, grade: number): Column | null {
  const item = h.rawItem === RELAY_ITEM ? RELAY_ITEM : normalizeItem(h.rawItem, grade);
  if (!item || h.slot < 1 || h.slot > MAX_SLOTS) return null;
  return { item, gender: h.gender, slot: h.slot, reserve: h.reserve };
}

// ---- 姓名 ----

const EMPTY_NAME = /^(無|沒有|空|x|X|-|－|—|\/|n\/?a|N\/?A)$/;

/**
 * 「50601 王小明」「60203李大華」「1號陳小美」「3林志明」「04張家豪」「2 黃美玲」→ 座號 + 姓名。
 * 五碼學號（班級 + 座號）只取座號；沒寫座號的 seat = null。
 */
export function parseName(raw: string, classCode: string): { seat: string | null; name: string } | null {
  const s = String(raw ?? '').replace(/\s+/g, ' ').trim();
  if (!s || EMPTY_NAME.test(s)) return null;
  let m = s.match(/^(\d{3})(\d{2})\s*(\D.*)$/);
  if (m && m[1] === classCode) return { seat: String(Number(m[2])), name: m[3].trim() };
  m = s.match(/^(\d{1,2})\s*號?\s*(\D.*)$/);
  if (m) return { seat: String(Number(m[1])), name: m[2].replace(/^號\s*/, '').trim() };
  // 姓名後面才寫座號：王小明 01、王小明(1)
  m = s.match(/^(\D+?)\s*[(（]?(\d{1,2})號?[)）]?$/);
  if (m) return { seat: String(Number(m[2])), name: m[1].trim() };
  return { seat: null, name: s };
}

// ---- 整份表單 ----

/** 班級欄的值：「501.0」「501」「6年1班」 */
function readClass(value: string): string | null {
  const v = value.trim().replace(/\.0+$/, '');
  return v ? normalizeClass(v) : null;
}

export const entryId = (e: Pick<RosterEntry, 'classCode' | 'item' | 'gender' | 'slot'>) => `${e.classCode}-${e.item}-${e.gender}-${e.slot}`;

/**
 * 解析 Google 表單回覆表（第一列是欄名，一班一列）。
 * 同一班交了好幾次時，用最後一列（表單回覆依時間排列）。
 */
export function parseFormResponses(rows: string[][]): ParsedRoster {
  const warnings: string[] = [];
  if (rows.length < 2) return { entries: [], classes: [], warnings: ['沒有資料（至少要有欄名列和一列回覆）'] };
  const header = rows[0].map((h) => h.trim());
  const classCols = header.flatMap((h, i) => (/^班級(\s*\d+)?$/.test(h) ? [i] : []));
  if (classCols.length === 0) return { entries: [], classes: [], warnings: ['找不到「班級」欄，請確認第一列是表單的欄名'] };
  const playerCols = header.map((h) => parseHeader(h));
  if (!playerCols.some(Boolean)) warnings.push('找不到選手欄（例如「60M -- 男生-1」）');

  // 同一班取最後一列
  const lastRowOfClass = new Map<string, string[]>();
  rows.slice(1).forEach((row, i) => {
    const raw = classCols.map((c) => row[c] ?? '').find((v) => v.trim());
    if (!raw) return;
    const code = readClass(raw);
    if (!code) {
      warnings.push(`第 ${i + 2} 列的班級「${raw.trim()}」看不懂，略過`);
      return;
    }
    if (lastRowOfClass.has(code)) warnings.push(`${code} 交了不只一次，使用最後一次的回覆`);
    lastRowOfClass.set(code, row);
  });

  const entries: RosterEntry[] = [];
  for (const [classCode, row] of lastRowOfClass) {
    const grade = gradeOfClass(classCode);
    playerCols.forEach((h, col) => {
      if (!h) return;
      const value = row[col] ?? '';
      const person = parseName(value, classCode);
      if (!person) return;
      const c = resolveColumn(h, grade);
      if (!c) {
        warnings.push(`欄位「${header[col]}」看不懂項目，略過`);
        return;
      }
      const e = { classCode, grade, ...c, ...person };
      entries.push({ id: entryId(e), ...e });
    });
  }
  // 同一個位置只留一筆（理論上不會重複）
  const unique = [...new Map(entries.map((e) => [e.id, e])).values()];
  return {
    entries: unique.sort(compareEntries),
    classes: [...lastRowOfClass.keys()].sort(),
    warnings: [...new Set(warnings)],
  };
}

const ITEM_ORDER = new Map<string, number>(ITEM_NAMES.map((n, i) => [n, i]));

export function compareEntries(a: RosterEntry, b: RosterEntry): number {
  return (
    a.classCode.localeCompare(b.classCode) ||
    (ITEM_ORDER.get(a.item) ?? 99) - (ITEM_ORDER.get(b.item) ?? 99) ||
    a.gender.localeCompare(b.gender) ||
    a.slot - b.slot
  );
}

/** 舊名單 + 這次匯入 → 匯入後的名單（這次有出現的班級整份取代） */
export function mergeRoster(current: RosterEntry[], incoming: ParsedRoster): RosterEntry[] {
  const replaced = new Set(incoming.classes);
  return [...current.filter((e) => !replaced.has(e.classCode)), ...incoming.entries].sort(compareEntries);
}

// ---- 姓名顯示方式（給導師、工作人員與沒登入的人） ----

export type NameMode = 'full' | 'mask' | 'hidden';

export const NAME_MODES: { id: NameMode; label: string; hint: string }[] = [
  { id: 'full', label: '全名', hint: '王小明' },
  { id: 'mask', label: '遮名', hint: '王○明' },
  { id: 'hidden', label: '不顯示', hint: '只顯示座號' },
];

export function nameModeOf(settings: { [key: string]: unknown } | undefined): NameMode {
  const m = settings?.rosterNameMode;
  // 沒設定時預設遮名（學生個資：名單 API 不用登入就讀得到）
  return m === 'full' || m === 'hidden' ? m : 'mask';
}

/** 王小明 → 王○明；陳林鈺淇 → 陳○○淇；兩個字 → 林○ */
export function maskName(name: string): string {
  const chars = [...name];
  if (chars.length <= 1) return name;
  if (chars.length === 2) return `${chars[0]}○`;
  return chars[0] + '○'.repeat(chars.length - 2) + chars[chars.length - 1];
}

export function applyNameMode(entries: RosterEntry[], mode: NameMode): RosterEntry[] {
  if (mode === 'full') return entries;
  return entries.map((e) => ({ ...e, name: mode === 'mask' ? maskName(e.name) : '' }));
}
