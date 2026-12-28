// 獎狀套印（Excel）：學校用 Word 合併列印印獎狀，資料來源是一份 Excel（使用者 12/15 提供舊檔的截圖）。
// 一個項目一個工作表（第 1 列標題「○○運動會立定跳遠決賽獲獎名單」、第 2 列欄名、之後一位得獎者一列；
// 接力一位隊員一列），後面接 400 公尺接力的冠亞季殿表、大隊接力與精神總錦標（一班一列），最後是破大會紀錄表。
// 純函式：只整理內容與分塊（底色），Excel 檔案格式在 web/features/awardMerge/。
// 規則（使用者 12/15）：班級寫「一年06班」；成績照系統寫法加單位（markWithUnit，沒有例外）；
// 分數：獎狀「核發體育榮譽分數」（學校規定，使用者 12/15：個人 10-8-5-3-2-1、團體 5-4-3-2-1，見 HONOR_POINTS）；備註只寫「破大會紀錄」；排序 年級 → 男 → 女 → 名次（照學校舊檔，和其他表的「女先男後」不同）。
import { GRADES } from './competition';
import { BIG_RELAY, CLASS_RELAY } from './draw';
import { compareToRecord, markWithUnit, meetRecordKey, type MeetRecord } from './meetRecords';
import { awardBatches, championUnitId, peopleOf, type AwardRow, type SheetInput } from './sheets';
import { parseUnitId } from './resultTypes';
import { ITEM_NAMES, RELAY_ITEM } from './roster';
import { isTeamItem, type UnitDef } from './results';

/** 名單表的欄（Word 合併列印的欄位名稱；不要隨便改，學校的範本靠這些名字） */
export const AWARD_MERGE_HEADER = ['參賽項目', '班級', '姓名', 'sex', '年級', '成績', '名次', '分數', '備註'] as const;
export const RECORD_BREAK_HEADER = ['參賽項目', '班級', '姓名', 'sex', '成績', '原紀錄', '備註'] as const;
/** 以班級為單位的獎狀（大隊接力、總錦標）：一班一列（欄名照學校舊檔） */
export const CLASS_MERGE_HEADER = ['比賽項目', '班級', '成績', '名次'] as const;
/** 獎狀上總錦標的名稱 */
export const SPIRIT_CHAMPION = '精神總錦標';
export const PODIUM_HEADER = ['年級/班', '冠軍', '亞軍', '季軍', '殿軍'] as const;

/** 體育榮譽分數（第一名起）：個人賽、團體賽（接力每位隊員都拿）；之後改成設定（多校） */
export const HONOR_POINTS = { individual: [10, 8, 5, 3, 2, 1], team: [5, 4, 3, 2, 1] } as const;

/** 這個名次的榮譽分數；超過的名次空白 */
export function honorPoints(item: string, place: number): string {
  const list = isTeamItem(item) ? HONOR_POINTS.team : HONOR_POINTS.individual;
  const p = list[place - 1];
  return p === undefined ? '' : String(p);
}

/** 備註寫的字 */
export const BREAK_NOTE = '破大會紀錄';

export interface AwardMergeRow {
  cells: string[];
  /** 底色分塊：同一個年級＋性別同一塊（0、1、2…，畫面輪流換色） */
  band: number;
  /** 備註是破大會紀錄（紅字） */
  record?: boolean;
}

export interface AwardMergeSheet {
  /** plain = 沒有標題列，第 1 列就是欄名 */
  kind: 'list' | 'podium' | 'plain' | 'records';
  /** 工作表名稱 */
  name: string;
  /** 第 1 列的標題（plain 沒有，空字串） */
  title: string;
  header: readonly string[];
  rows: AwardMergeRow[];
}

const DIGITS = '一二三四五六';
const gradeChar = (g: number) => DIGITS[g - 1] ?? String(g);
/** 106 → 一年06班 */
export const classLabel = (code: string) => (/^\d{3}$/.test(code) ? `${gradeChar(Number(code[0]))}年${code.slice(1)}班` : code);
const PLACE_WORDS = ['一', '二', '三', '四', '五', '六', '七', '八', '九', '十'];
/** 3 → 第三名 */
export const placeLabel = (n: number) => `第${PLACE_WORDS[n - 1] ?? n}名`;

const ITEM_LABEL: Record<string, string> = { '60M': '60公尺', '100M': '100公尺', [RELAY_ITEM]: '400接力' };
/** 獎狀上的項目名稱（照學校舊檔：60公尺、400接力） */
export const mergeItemLabel = (item: string) => ITEM_LABEL[item] ?? item;

/** 一筆破紀錄 */
interface RecordBreak {
  def: UnitDef;
  rowKey: string;
  classCode: string;
  people: string;
  mark: string;
  /** 被打破的紀錄（預賽破了之後，決賽要比預賽的新紀錄） */
  old: MeetRecord;
  /** 有預賽的項目寫「預賽」「決賽」 */
  round: '' | '預賽' | '決賽';
}

/**
 * 已公布的成績裡破大會紀錄的列：預賽先比設定的大會紀錄；決賽比「大會紀錄與預賽破的新紀錄」較好的那個
 * （預賽破了紀錄，決賽要再更好才算決賽破）。平紀錄不列（使用者 12/15：只要破大會）。
 */
export function recordBreaks(input: SheetInput): RecordBreak[] {
  const out: RecordBreak[] = [];
  const finals = input.defs.filter((d) => d.round === 'final');
  for (const fin of finals) {
    const base = input.meetRecords?.[meetRecordKey(fin)];
    if (!base) continue;
    const people = peopleOf(fin, input.entries);
    const who = (key: string, classCode: string) => {
      const p = people({ key, classCode });
      return p.name ?? p.members.join('、');
    };
    const heat = input.defs.find((d) => d.round === 'heat' && d.grade === fin.grade && d.item === fin.item && d.gender === fin.gender);
    let best = base;
    for (const def of heat ? [heat, fin] : [fin]) {
      const unit = input.units[def.id];
      if (unit?.status !== 'published') continue;
      const before = best;
      const hits = unit.rows.filter((r) => !r.status && compareToRecord(def.item, r.mark, before) === 'break');
      for (const r of hits) {
        out.push({ def, rowKey: r.key, classCode: r.classCode, people: who(r.key, r.classCode), mark: r.mark, old: before, round: heat ? (def.round === 'heat' ? '預賽' : '決賽') : '' });
        if (compareToRecord(def.item, r.mark, best) === 'break') best = { mark: r.mark, holder: `${classLabel(r.classCode)} ${who(r.key, r.classCode)}，本屆${def.round === 'heat' ? '預賽' : ''}` };
      }
    }
  }
  return out;
}

const listRow = (def: { grade: number; item: string; gender: string }, r: AwardRow, name: string, record: boolean, band: number): AwardMergeRow => ({
  cells: [mergeItemLabel(def.item), classLabel(r.classCode), name, def.gender, `${gradeChar(def.grade)}年`, markWithUnit(def.item, r.mark), placeLabel(r.place), honorPoints(def.item, r.place), record ? BREAK_NOTE : ''],
  band,
  ...(record ? { record: true } : {}),
});

const GENDER_ORDER: Record<string, number> = { 男: 0, 女: 1, 全: 2 };

/** 整本獎狀套印的工作表（只用已公布的決賽；名次只到頒獎名單取的名次，同頒獎名單） */
export function awardMergeBook(input: SheetInput): AwardMergeSheet[] {
  const meet = input.meetName ?? '';
  const units = awardBatches(input).flatMap((b) => b.units);
  const breaks = recordBreaks(input);
  const breakKeys = new Set(breaks.filter((b) => b.def.round === 'final').map((b) => `${b.def.id}|${b.rowKey}`));
  const sheets: AwardMergeSheet[] = [];

  // 一、各項目名單
  const parsed = units.map((u) => ({ u, def: parseUnitId(u.unitId) })).filter((x): x is { u: (typeof units)[number]; def: NonNullable<ReturnType<typeof parseUnitId>> } => x.def !== null);
  for (const item of ITEM_NAMES) {
    const mine = parsed
      .filter((x) => x.def.item === item)
      .sort((a, b) => a.def.grade - b.def.grade || GENDER_ORDER[a.def.gender] - GENDER_ORDER[b.def.gender]);
    if (!mine.length) continue;
    const rows: AwardMergeRow[] = [];
    let band = -1;
    for (const { u, def } of mine) {
      if (!u.published || !u.rows.length) continue;
      band++;
      for (const r of u.rows) {
        const record = breakKeys.has(`${u.unitId}|${r.key ?? ''}`);
        const names = r.name !== null ? [r.name] : r.members.length ? r.members : [''];
        for (const n of names) rows.push(listRow(def, r, n, record, band));
      }
    }
    const label = mergeItemLabel(item);
    sheets.push({ kind: 'list', name: label, title: `${meet}${label}決賽獲獎名單`, header: AWARD_MERGE_HEADER, rows });
  }

  // 二、以班級為單位的表
  // 400 公尺接力冠亞季殿：每一格是那個名次的班級（同名次用「、」接）
  const podium = (rowsOf: { label: string; classesAt: (place: number) => string[] }[], band = true): AwardMergeRow[] =>
    rowsOf.map((x, i) => ({ cells: [x.label, ...[1, 2, 3, 4].map((p) => x.classesAt(p).join('、'))], band: band ? i : 0 }));
  const placesOf = (unitId: string) => (place: number) => {
    const u = parsed.find((x) => x.u.unitId === unitId)?.u;
    return u?.published ? [...new Set(u.rows.filter((r) => r.place === place).map((r) => r.classCode))] : [];
  };

  const relayRows = GRADES.flatMap((g) =>
    (['女', '男'] as const)
      .map((gender) => ({ id: `${g.n}-${RELAY_ITEM}-${gender}-final`, label: `${g.label}${gender}生` }))
      .filter((x) => input.defs.some((d) => d.id === x.id))
      .map((x) => ({ label: x.label, classesAt: placesOf(x.id) })),
  );
  if (relayRows.length) sheets.push({ kind: 'podium', name: '400公尺接力', title: '400公尺接力', header: PODIUM_HEADER, rows: podium(relayRows) });

  // 大隊接力（一、二年級是對列接力）、精神總錦標：一班一列，第 1 列就是欄名（使用者 12/28：照學校舊檔，
  // 橫的冠亞季殿表不能給 Word 合併列印用）
  const bigUnits = parsed.filter((x) => x.def.item === BIG_RELAY || x.def.item === CLASS_RELAY).sort((x, y) => x.def.grade - y.def.grade);
  if (bigUnits.length) {
    const rows = bigUnits.flatMap(({ u, def }) =>
      u.published ? u.rows.map((r) => ({ cells: [def.item, classLabel(r.classCode), markWithUnit(def.item, r.mark), placeLabel(r.place)], band: def.grade - 1 })) : [],
    );
    sheets.push({ kind: 'plain', name: '大隊接力', title: '', header: CLASS_MERGE_HEADER, rows });
  }

  // 精神總錦標 = 田徑總錦標（使用者 12/28）：同頒獎名單的「○年級 田徑總錦標」，該年級決賽全部公布才列；成績寫總積分
  const champUnits = GRADES.flatMap((g) => units.filter((u) => u.unitId === championUnitId(g.n)).map((u) => ({ u, grade: g.n })));
  if (champUnits.length) {
    const rows = champUnits.flatMap(({ u, grade }) =>
      u.published ? u.rows.map((r) => ({ cells: [SPIRIT_CHAMPION, classLabel(r.classCode), r.mark.replace(' ', ''), r.name ?? ''], band: grade - 1 })) : [],
    );
    sheets.push({ kind: 'plain', name: '總錦標', title: '', header: CLASS_MERGE_HEADER, rows });
  }

  // 三、破大會紀錄
  sheets.push({
    kind: 'records',
    name: '破大會紀錄',
    title: `${meet}破大會紀錄`,
    header: RECORD_BREAK_HEADER,
    rows: [...breaks]
      .sort((a, b) => a.def.grade - b.def.grade || ITEM_NAMES.indexOf(a.def.item as never) - ITEM_NAMES.indexOf(b.def.item as never) || GENDER_ORDER[a.def.gender] - GENDER_ORDER[b.def.gender])
      .map((b, i) => ({
        cells: [
          `${GRADES[b.def.grade - 1]?.label ?? ''}\n${mergeItemLabel(b.def.item)}`,
          classLabel(b.classCode),
          b.people,
          b.def.gender === '全' ? '' : b.def.gender,
          markWithUnit(b.def.item, b.mark),
          `${markWithUnit(b.def.item, b.old.mark)}${b.old.holder ? `\n（${b.old.holder}）` : ''}`,
          `${b.round}${BREAK_NOTE}`,
        ],
        band: i,
        record: true,
      })),
  });
  return sheets;
}
