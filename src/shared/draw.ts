// 抽籤分組：現場依「班級」抽組別和道次，寫成「組-道」（例 1-5）；系統印空白抽籤表、照紙本輸入、自動檢查。
// 紙本格式（2026 年）：每年級一張，每個項目＋性別一塊：
//   六男 60M（1、2組）｜六男 60M（3、4組）｜六女 4×100接力｜六年級 大隊接力
// 個人徑賽一班兩個名額：表單的「-1」對（1、2組），「-2」對（3、4組）；接力、大隊接力一班一個位置。
// 抽籤結果另存 draw_codes 表（見 migrations/0008_draws.sql），重新匯入名單不會洗掉。
import { guessAudienceIds, hasAudience } from './blocks';
import { GRADES } from './competition';
import { RELAY_ITEM, type RosterEntry } from './roster';
import type { ScheduleEvent } from './types';

export const BIG_RELAY = '大隊接力';
/** 要抽組別道次的項目（田賽不分道，用不到） */
export const DRAW_ITEMS = ['60M', '100M', RELAY_ITEM, BIG_RELAY] as const;
export type DrawItem = (typeof DRAW_ITEMS)[number];
/** 大隊接力男女一起：性別寫「全」 */
export type DrawGender = '男' | '女' | '全';

/** 每組幾道（沒設定時） */
export const DEFAULT_LANES = 5;
export const MAX_LANES = 12;
export const MAX_HEATS = 20;

/** 抽籤表上的一塊 */
export interface DrawBlock {
  /** 例：6-60M-男-1 */
  key: string;
  grade: number;
  item: DrawItem;
  gender: DrawGender;
  /** 名額（個人徑賽 1、2；接力 1） */
  slot: number;
  /** 例：六男 60M（1、2組） */
  label: string;
  /** 這一塊應該落在哪幾組（個人徑賽 1、2 或 3、4；接力 null = 不限） */
  heats: number[] | null;
  classes: string[];
}

export interface DrawCode {
  heat: number | null;
  lane: number;
}

/** 一格的 id：班級-項目-性別-名額（和選手名單的 id 一樣，接力固定名額 1） */
export const drawId = (classCode: string, item: string, gender: DrawGender, slot: number) => `${classCode}-${item}-${gender}-${slot}`;

/** 選手對到抽籤表的哪一格；不用抽籤的項目（田賽）回傳 null */
export function drawIdOfEntry(e: RosterEntry): string | null {
  if (e.item === RELAY_ITEM) return drawId(e.classCode, e.item, e.gender, 1);
  if (e.item === '60M' || e.item === '100M') return drawId(e.classCode, e.item, e.gender, e.slot);
  return null;
}

/**
 * 田賽（跳高、跳遠、擲遠、立定跳遠）不抽籤，依班級順序編號：一班 N 個名額時，第 c 班第 s 位 = (c-1)×N + s。
 * 例：六年級每班男生 2 人 → 604 是 7、8 號，610 是 19、20 號。跳高一班 1 人 → 編號 = 班號。
 * 不是田賽回傳 null。
 */
export const FIELD_SLOTS: Record<string, number> = { 立定跳遠: 2, 網球擲遠: 2, 壘球擲遠: 2, 跳遠: 2, 跳高: 1 };
export function fieldOrderNo(e: Pick<RosterEntry, 'item' | 'classCode' | 'slot'>): number | null {
  const per = FIELD_SLOTS[e.item];
  if (!per || e.slot < 1 || e.slot > per) return null;
  return (Number(e.classCode.slice(-2)) - 1) * per + e.slot;
}

const ID_RE =/^([1-6]\d{2})-(60M|100M|4×100接力|大隊接力)-(男|女|全)-([12])$/;
export const isDrawId = (id: string) => ID_RE.test(id);
export const gradeOfDrawId = (id: string) => Number(id[0]);

/**
 * 輸入 → 組、道。接受 1-5、1－5、1 5、1/5、1.5，也可以直接打 15（組 1 道 5）；單一數字當作「第幾道」（不分組）。
 * 空白回傳 null；看不懂回傳 'invalid'。
 */
export function parseDrawCode(raw: string): DrawCode | null | 'invalid' {
  const s = String(raw ?? '')
    .trim()
    .replace(/[０-９]/g, (d) => String.fromCharCode(d.charCodeAt(0) - 0xfee0));
  if (!s) return null;
  let m = s.match(/^(\d{1,2})\s*[-－–—_/.,，、\s]\s*(\d{1,2})$/);
  if (m) return { heat: Number(m[1]), lane: Number(m[2]) };
  m = s.match(/^(\d)(\d)$/);
  if (m) return { heat: Number(m[1]), lane: Number(m[2]) };
  m = s.match(/^\d$/);
  if (m) return { heat: null, lane: Number(s) };
  return 'invalid';
}

/** 存檔格式：1-5 或 5 */
export const formatDrawCode = (c: DrawCode) => (c.heat === null ? `${c.lane}` : `${c.heat}-${c.lane}`);

/** 存檔格式的檢查（伺服器也用） */
export const DRAW_CODE_RE = /^(\d{1,2}-)?\d{1,2}$/;

/** 給老師看的寫法：第1組第5道 */
export function drawText(code: string | undefined | null): string | null {
  if (!code) return null;
  const c = parseDrawCode(code);
  if (!c || c === 'invalid') return null;
  return c.heat === null ? `第${c.lane}道` : `第${c.heat}組第${c.lane}道`;
}

const gradeChar = (grade: number) => GRADES.find((g) => g.n === grade)?.label[0] ?? String(grade);

/** 有大隊接力的年級（看賽程標題；親師、趣味不算） */
export function bigRelayGrades(events: ScheduleEvent[]): number[] {
  const out = new Set<number>();
  for (const ev of events) {
    const t = ev.title || '';
    if (!t.includes(BIG_RELAY) || /親師|趣味/.test(t)) continue;
    const ids = hasAudience(ev) && ev.audienceIds.length ? ev.audienceIds : guessAudienceIds(t);
    for (const id of ids) {
      const g = GRADES.find((x) => x.label === id);
      if (g) out.add(g.n);
    }
  }
  return [...out].sort();
}

/** 名單還沒匯入時，各年級預設要抽籤的項目（照 2026 年報名表） */
const DEFAULT_ITEMS: Record<number, DrawItem[]> = {
  1: [],
  2: [],
  3: ['60M', '100M'],
  4: ['60M', '100M'],
  5: ['60M', '100M', RELAY_ITEM],
  6: ['60M', '100M', RELAY_ITEM],
};

/** 一個年級的抽籤表：依名單有報的項目（沒名單時用預設）＋賽程裡有的大隊接力 */
export function drawBlocks(grade: number, classes: string[], entries: RosterEntry[], events: ScheduleEvent[]): DrawBlock[] {
  const gradeEntries = entries.filter((e) => e.grade === grade);
  const fromRoster = DRAW_ITEMS.filter((it) => gradeEntries.some((e) => e.item === it));
  const items: DrawItem[] = gradeEntries.length ? fromRoster : DEFAULT_ITEMS[grade] ?? [];
  const c = gradeChar(grade);
  const blocks: DrawBlock[] = [];
  for (const item of items) {
    for (const gender of ['男', '女'] as const) {
      if (item === RELAY_ITEM) {
        blocks.push({ key: `${grade}-${item}-${gender}-1`, grade, item, gender, slot: 1, label: `${c}${gender} ${item}`, heats: null, classes });
        continue;
      }
      for (const slot of [1, 2]) {
        const heats = [slot * 2 - 1, slot * 2];
        blocks.push({
          key: `${grade}-${item}-${gender}-${slot}`,
          grade,
          item,
          gender,
          slot,
          label: `${c}${gender} ${item}（${heats.join('、')}組）`,
          heats,
          classes,
        });
      }
    }
  }
  if (bigRelayGrades(events).includes(grade)) {
    blocks.push({ key: `${grade}-${BIG_RELAY}-全-1`, grade, item: BIG_RELAY, gender: '全', slot: 1, label: `${c}年級 ${BIG_RELAY}`, heats: null, classes });
  }
  return blocks;
}

/** 這一格有沒有人報名：名單裡這班有交、但這個名額沒人 → false；這班還沒交名單 → null（不知道） */
export function cellHasEntrant(block: DrawBlock, classCode: string, entries: RosterEntry[]): boolean | null {
  if (block.item === BIG_RELAY) return true;
  const own = entries.filter((e) => e.classCode === classCode);
  if (own.length === 0) return null;
  return own.some((e) => e.item === block.item && e.gender === block.gender && (block.item === RELAY_ITEM || e.slot === block.slot));
}

export interface DrawIssue {
  level: 'error' | 'warn';
  message: string;
}

/**
 * 檢查一個年級的抽籤結果：
 *   錯誤（紅）：看不懂、道次超過範圍、同一項目同性別的同一組同一道有兩班
 *   提醒（黃）：組別不在這塊的範圍（例：（1、2組）填了第 3 組）、有報名卻沒填
 */
export function checkDraws(blocks: DrawBlock[], codes: Record<string, string>, lanes: number, entries: RosterEntry[]) {
  const issues: Record<string, DrawIssue> = {};
  let missing = 0;
  // 同一個項目＋性別（兩個名額合起來）的同一組同一道：記下是哪幾格
  const used = new Map<string, { id: string; cls: string }[]>();
  for (const b of blocks) {
    for (const cls of b.classes) {
      const id = drawId(cls, b.item, b.gender, b.slot);
      const code = parseDrawCode(codes[id] ?? '');
      if (code === null) {
        if (cellHasEntrant(b, cls, entries)) {
          missing++;
          issues[id] = { level: 'warn', message: '有報名，還沒填' };
        }
        continue;
      }
      if (code === 'invalid') {
        issues[id] = { level: 'error', message: '看不懂，請寫成「組-道」，例如 1-5' };
        continue;
      }
      if (code.lane < 1 || code.lane > lanes) {
        issues[id] = { level: 'error', message: `道次只有 1～${lanes}` };
        continue;
      }
      if (code.heat !== null && (code.heat < 1 || code.heat > MAX_HEATS)) {
        issues[id] = { level: 'error', message: '組別不對' };
        continue;
      }
      const key = `${b.grade}-${b.item}-${b.gender}-${formatDrawCode(code)}`;
      used.set(key, [...(used.get(key) ?? []), { id, cls }]);
      if (b.heats && code.heat !== null && !b.heats.includes(code.heat)) {
        issues[id] = { level: 'warn', message: `這一塊是第 ${b.heats.join('、')} 組` };
      } else if (cellHasEntrant(b, cls, entries) === false) {
        issues[id] = { level: 'warn', message: '名單上這班沒有報這一格' };
      }
    }
  }
  for (const cells of used.values()) {
    if (cells.length < 2) continue;
    for (const c of cells) {
      const others = cells.filter((o) => o !== c).map((o) => o.cls);
      issues[c.id] = { level: 'error', message: `和 ${[...new Set(others)].join('、')} 同一組同一道` };
    }
  }
  const errors = Object.values(issues).filter((i) => i.level === 'error').length;
  return { issues, errors, missing };
}

/**
 * 電腦抽籤（備用：來不及現場抽時）：把這一塊有報名的班級隨機分到各組、各道。
 * 個人徑賽分到這塊的兩組；接力依班數決定組數。只填有報名（或名單還沒交）的班。
 */
export function randomDraw(block: DrawBlock, lanes: number, entries: RosterEntry[], random: () => number = Math.random): Record<string, string> {
  const classes = block.classes.filter((c) => cellHasEntrant(block, c, entries) !== false);
  const shuffled = shuffle(classes, random);
  const out: Record<string, string> = {};
  heatLaneSlots(shuffled.length, lanes, random, block.heats).forEach((slot, k) => {
    const cls = shuffled[k];
    if (cls) out[drawId(cls, block.item, block.gender, block.slot)] = `${slot.heat}-${slot.lane}`;
  });
  return out;
}

/**
 * 隨機組道：count 個（已經洗亂順序的）人或隊依序分到各組、各道。
 * 組數 = heats 的數量（沒給 = 人數 ÷ 道數，無條件進位）；平均分組，前面的組多一人；每組在 1～lanes 道中隨機挑。
 * 一組的人數超過道數時，超出的人沒有位子（回傳的格數比 count 少）。
 * 電腦抽籤（randomDraw）、決賽抽籤（shared/finalDraw.ts）共用。
 */
export function heatLaneSlots(
  count: number,
  lanes: number,
  random: () => number = Math.random,
  heats?: number[] | null,
): { heat: number; lane: number }[] {
  const heatCount = heats ? heats.length : Math.max(1, Math.ceil(count / lanes));
  const heatNos = heats ?? Array.from({ length: heatCount }, (_, i) => i + 1);
  // 平均分組：前面的組多一人
  const sizes = heatNos.map((_, i) => Math.floor(count / heatCount) + (i < count % heatCount ? 1 : 0));
  const out: { heat: number; lane: number }[] = [];
  heatNos.forEach((heat, i) => {
    const size = Math.min(sizes[i], lanes);
    const laneNos = shuffle(Array.from({ length: lanes }, (_, j) => j + 1), random).slice(0, size);
    for (const lane of laneNos) out.push({ heat, lane });
  });
  return out;
}

/** 洗亂順序（random 可換成固定的亂數，測試用） */
export function shuffle<T>(list: T[], random: () => number = Math.random): T[] {
  const a = [...list];
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(random() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}

/** 設定裡的每組道數 */
export function lanesOf(settings: { [key: string]: unknown } | undefined): number {
  const v = settings?.drawLanes;
  return typeof v === 'number' && Number.isInteger(v) && v >= 1 && v <= MAX_LANES ? v : DEFAULT_LANES;
}
