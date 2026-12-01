// 一鍵抽籤＋展示（P12）：一次替好幾塊（全部年級／一個年級／一個項目）用電腦抽預賽組道，
// 再依「年級」或「項目」的順序一塊一塊揭曉（畫面在 web/features/competition/HeatDrawShow.tsx）。
// 抽法和抽籤分組頁的「電腦抽」完全一樣（randomDraw：平均分組、同班分開、人少的組照設定用道）。
import { DRAW_ITEMS, parseDrawCode, randomDraw, type DrawBlock, type HeatPins, type LaneUsage } from './draw';
import type { RosterEntry } from './roster';

/** 揭曉順序：依年級（三年級全部項目 → 四年級…）或依項目（各年級 60M → 各年級 100M…） */
export type RevealOrder = 'grade' | 'item';

const GENDER_ORDER = ['男', '女', '全'];

/** 照揭曉順序排好的塊 */
export function orderBlocks(blocks: DrawBlock[], order: RevealOrder): DrawBlock[] {
  const item = (b: DrawBlock) => DRAW_ITEMS.indexOf(b.item);
  const gender = (b: DrawBlock) => GENDER_ORDER.indexOf(b.gender);
  return [...blocks].sort((a, b) =>
    order === 'grade'
      ? a.grade - b.grade || item(a) - item(b) || gender(a) - gender(b)
      : item(a) - item(b) || a.grade - b.grade || gender(a) - gender(b),
  );
}

/** 抽到的一格（一位選手或一隊） */
export interface HeatDrawCell {
  /** drawId */
  id: string;
  classCode: string;
  heat: number | null;
  lane: number;
}

/** 揭曉的一塊（例：六男 60M） */
export interface HeatDrawSection {
  block: DrawBlock;
  /** 依組、道排好 */
  cells: HeatDrawCell[];
}

export interface HeatDrawResult {
  sections: HeatDrawSection[];
  /** 每個年級抽到的組道（drawId → 「組-道」），存檔時和這個年級其他塊的結果合併 */
  codesByGrade: Record<number, Record<string, string>>;
}

/** 替每一塊抽籤，照揭曉順序回傳（結果在動畫開始前就決定好） */
export function heatDrawShow(
  blocks: DrawBlock[],
  lanes: number,
  entries: RosterEntry[],
  opts: { order?: RevealOrder; usage?: LaneUsage; random?: () => number; pins?: HeatPins } = {},
): HeatDrawResult {
  const sections: HeatDrawSection[] = [];
  const codesByGrade: Record<number, Record<string, string>> = {};
  for (const block of orderBlocks(blocks, opts.order ?? 'grade')) {
    const drawn = randomDraw(block, lanes, entries, { usage: opts.usage, random: opts.random, pins: opts.pins });
    const byId = new Map(block.rows.map((r) => [r.id, r]));
    const cells: HeatDrawCell[] = [];
    for (const [id, code] of Object.entries(drawn)) {
      const c = parseDrawCode(code);
      const row = byId.get(id);
      if (!c || c === 'invalid' || !row) continue;
      cells.push({ id, classCode: row.classCode, heat: c.heat, lane: c.lane });
    }
    cells.sort((a, b) => (a.heat ?? 0) - (b.heat ?? 0) || a.lane - b.lane);
    if (!cells.length) continue;
    sections.push({ block, cells });
    codesByGrade[block.grade] = { ...codesByGrade[block.grade], ...drawn };
  }
  return { sections, codesByGrade };
}

/**
 * 這個年級要存的完整結果：雲端原本的（別塊的照舊）＋這次抽的塊整塊換掉。
 * replacedIds：這次抽的塊的所有格子（沒抽到位子的格子也要清掉舊的組道）。
 */
export function mergeGradeCodes(
  saved: Record<string, string>,
  grade: number,
  replacedIds: Iterable<string>,
  drawn: Record<string, string>,
): Record<string, string> {
  const out: Record<string, string> = {};
  for (const [id, code] of Object.entries(saved)) if (id.startsWith(String(grade))) out[id] = code;
  for (const id of replacedIds) delete out[id];
  return { ...out, ...drawn };
}
