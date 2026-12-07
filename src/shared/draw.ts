// 抽籤分組：現場依「班級」抽組別和道次，寫成「組-道」（例 1-5）；系統印空白抽籤表、照紙本輸入、自動檢查。
// 紙本格式：每年級一張，每個項目＋性別一塊：
//   六男 60M｜六女 60M｜六女 4×100接力｜六年級 大隊接力
// 個人徑賽一班兩個名額，兩位都列在同一塊（601 王○○、601 許○○），全部的人一起分組：
//   組數 = 人數 ÷ 每組道數（無條件進位），各組人數盡量平均（22 人 6 道 → 6、6、5、5），
//   同一班的兩位盡量不同組；人少的組用哪幾道看設定 drawLaneUsage（預設 5 人用 1～5 道、4 人用 2～5 道）。
// 接力、大隊接力一班一個位置。
// （2026 年以前的紙本是「-1」名額抽 1、2 組、「-2」名額抽 3、4 組，存的格式一樣，舊資料照常可用。）
// 抽籤結果另存 draw_codes 表（見 migrations/0008_draws.sql），重新匯入名單不會洗掉。
import { guessAudienceIds, hasAudience } from './blocks';
import { GRADES } from './competition';
import { RELAY_ITEM, type RosterEntry } from './roster';
import type { ScheduleEvent } from './types';

export const BIG_RELAY = '大隊接力';
/** 對列接力（一、二年級）：全班參加、一班一欄、不抽籤（依班級排），比時間；積分和大隊接力一樣（團體） */
export const CLASS_RELAY = '對列接力';
/** 全班參加的接力（一班一隊、性別「全」） */
export const isWholeClassRelay = (item: string) => item === BIG_RELAY || item === CLASS_RELAY;
/** 分隊的接力（例 4×100 接力：一班男女各一隊、要抽組道）：每一隊可以填號碼背心顏色（settings.relayBibs） */
export const isTeamRelay = (item: string) => item.includes('接力') && !isWholeClassRelay(item);
/** 要抽組別道次的項目（田賽不分道，用不到） */
export const DRAW_ITEMS = ['60M', '100M', RELAY_ITEM, BIG_RELAY] as const;
export type DrawItem = (typeof DRAW_ITEMS)[number];
/** 大隊接力男女一起：性別寫「全」 */
export type DrawGender = '男' | '女' | '全';

/** 每組幾道（沒設定時） */
export const DEFAULT_LANES = 5;
export const MAX_LANES = 12;
export const MAX_HEATS = 20;

/** 抽籤表上的一格（一位選手或一隊） */
export interface DrawRow {
  /** drawId：班級-項目-性別-名額 */
  id: string;
  classCode: string;
  /** 名額（個人徑賽 1、2；接力、大隊接力 1） */
  slot: number;
}

/** 抽籤表上的一塊 */
export interface DrawBlock {
  /** 例：6-60M-男 */
  key: string;
  grade: number;
  item: DrawItem;
  gender: DrawGender;
  /** 例：六男 60M */
  label: string;
  classes: string[];
  /** 依班級排列：個人徑賽一班兩格（名額 1、2），接力一班一格 */
  rows: DrawRow[];
}

/** 一個項目一班幾個名額 */
const slotsOf = (item: DrawItem) => (item === '60M' || item === '100M' ? [1, 2] : [1]);

/** 個人徑賽這一格的選手姓名（接力、大隊接力、沒有名單 null） */
export function drawRowName(block: Pick<DrawBlock, 'item'>, row: DrawRow, byId: Map<string, Pick<RosterEntry, 'name'>>): string | null {
  if (block.item !== '60M' && block.item !== '100M') return null;
  return byId.get(row.id)?.name || null;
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
export function bigRelayGrades(events: ScheduleEvent[], item: string = BIG_RELAY): number[] {
  const out = new Set<number>();
  for (const ev of events) {
    const t = ev.title || '';
    if (!t.includes(item) || /親師|趣味/.test(t)) continue;
    const ids = hasAudience(ev) && ev.audienceIds.length ? ev.audienceIds : guessAudienceIds(t);
    for (const id of ids) {
      const g = GRADES.find((x) => x.label === id);
      if (g) out.add(g.n);
    }
  }
  return [...out].sort();
}

/** 有對列接力的年級（看賽程標題） */
export const classRelayGrades = (events: ScheduleEvent[]) => bigRelayGrades(events, CLASS_RELAY);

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
  const block = (item: DrawItem, gender: DrawGender, label: string): DrawBlock => ({
    key: `${grade}-${item}-${gender}`,
    grade,
    item,
    gender,
    label,
    classes,
    rows: classes.flatMap((cls) => slotsOf(item).map((slot) => ({ id: drawId(cls, item, gender, slot), classCode: cls, slot }))),
  });
  const blocks: DrawBlock[] = [];
  for (const item of items) {
    for (const gender of ['男', '女'] as const) blocks.push(block(item, gender, `${c}${gender} ${item}`));
  }
  if (bigRelayGrades(events).includes(grade)) blocks.push(block(BIG_RELAY, '全', `${c}年級 ${BIG_RELAY}`));
  return blocks;
}

/** 這一格有沒有人報名：名單裡這班有交、但這個名額沒人 → false；這班還沒交名單 → null（不知道） */
export function cellHasEntrant(block: Pick<DrawBlock, 'item' | 'gender'>, row: Pick<DrawRow, 'classCode' | 'slot'>, entries: RosterEntry[]): boolean | null {
  if (block.item === BIG_RELAY) return true;
  const own = entries.filter((e) => e.classCode === row.classCode);
  if (own.length === 0) return null;
  return own.some((e) => e.item === block.item && e.gender === block.gender && (block.item === RELAY_ITEM || e.slot === row.slot));
}

export interface DrawIssue {
  level: 'error' | 'warn';
  message: string;
}

// ---- 各組人數用哪幾道 ----

/**
 * 固定組別（settings.drawHeatPins）：drawId → 第幾組。例：六年級大隊接力化妝組 604、605、610 固定第 2 組。
 * 電腦抽籤、一鍵抽籤先把這幾格放進指定的組（道次照樣抽），其他格再照原本規則平均分組；自己輸入時不在指定組會提醒。
 */
export type HeatPins = Record<string, number>;

/** 設定裡的固定組別（不合法的值略過） */
export function heatPinsOf(settings: { [key: string]: unknown } | undefined): HeatPins {
  const v = settings?.drawHeatPins;
  const out: HeatPins = {};
  if (!v || typeof v !== 'object' || Array.isArray(v)) return out;
  for (const [id, heat] of Object.entries(v as Record<string, unknown>)) {
    if (typeof heat === 'number' && Number.isInteger(heat) && heat >= 1 && heat <= MAX_HEATS) out[id] = heat;
  }
  return out;
}

/** 各組人數 → 用哪幾道（settings.drawLaneUsage；key 是人數 '1'～'12'），沒設定的人數用預設 */
export type LaneUsage = Record<string, number[]>;

/**
 * 預設：靠中間，多出來的空道放後面。每組 6 道時：
 *   6 人 1～6 道、5 人 1～5 道（第 6 道空）、4 人 2～5 道、3 人 2～4 道、2 人 3～4 道、1 人第 3 道
 */
export function defaultLaneUsage(size: number, lanes: number): number[] {
  const n = Math.max(0, Math.min(size, lanes));
  const start = Math.floor((lanes - n) / 2) + 1;
  return Array.from({ length: n }, (_, i) => start + i);
}

/** 設定的值能不能用：剛好 size 道、不重複、都在 1～lanes */
function validUsage(v: unknown, size: number, lanes: number): v is number[] {
  return (
    Array.isArray(v) &&
    v.length === size &&
    v.every((x) => Number.isInteger(x) && x >= 1 && x <= lanes) &&
    new Set(v).size === v.length
  );
}

/** 這一組 size 人用哪幾道（由小到大） */
export function lanesForSize(size: number, lanes: number, usage: LaneUsage = {}): number[] {
  const v = usage[String(size)];
  return validUsage(v, size, lanes) ? [...v].sort((a, b) => a - b) : defaultLaneUsage(size, lanes);
}

/** 設定裡的各組人數用哪幾道（只留看得懂的） */
export function laneUsageOf(settings: { [key: string]: unknown } | undefined): LaneUsage {
  const v = settings?.drawLaneUsage;
  if (!v || typeof v !== 'object') return {};
  const out: LaneUsage = {};
  for (const [k, lanes] of Object.entries(v as Record<string, unknown>)) {
    const size = Number(k);
    if (Number.isInteger(size) && size >= 1 && size <= MAX_LANES && validUsage(lanes, size, MAX_LANES)) out[k] = lanes;
  }
  return out;
}

/** 道次寫法：[3] → 第 3 道；[2,3,4,5] → 第 2～5 道；不連續 → 第 1、3、5 道 */
export function laneListText(list: number[]): string {
  if (list.length === 0) return '';
  const contiguous = list.every((x, i) => i === 0 || x === list[i - 1] + 1);
  if (list.length === 1) return `第 ${list[0]} 道`;
  return contiguous ? `第 ${list[0]}～${list[list.length - 1]} 道` : `第 ${list.join('、')} 道`;
}

// ---- 檢查 ----

/**
 * 檢查一個年級的抽籤結果：
 *   錯誤（紅）：看不懂、道次超過範圍、同一項目同性別的同一組同一道有兩班
 *   提醒（黃）：有報名卻沒填、名單上沒報這一格；
 *     這一塊全部填好後才看：同一班兩位在同一組、人少的組用了平常不用的道（例：5 人的組用了第 6 道）
 */
export function checkDraws(
  blocks: DrawBlock[],
  codes: Record<string, string>,
  lanes: number,
  entries: RosterEntry[],
  usage: LaneUsage = {},
  pins: HeatPins = {},
) {
  const issues: Record<string, DrawIssue> = {};
  let missing = 0;
  // 同一個項目＋性別的同一組同一道：記下是哪幾格
  const used = new Map<string, { id: string; cls: string }[]>();
  for (const b of blocks) {
    // 這一塊每一組有誰（全部填好才檢查人數、同班）
    const heats = new Map<number | null, { id: string; cls: string; lane: number }[]>();
    let blockMissing = 0;
    for (const row of b.rows) {
      const { id, classCode: cls } = row;
      const code = parseDrawCode(codes[id] ?? '');
      if (code === null) {
        if (cellHasEntrant(b, row, entries)) {
          missing++;
          blockMissing++;
          issues[id] = { level: 'warn', message: '有報名，還沒填' };
        }
        continue;
      }
      if (code === 'invalid') {
        issues[id] = { level: 'error', message: '看不懂，請寫成「組-道」，例如 1-5' };
        blockMissing++;
        continue;
      }
      if (code.lane < 1 || code.lane > lanes) {
        issues[id] = { level: 'error', message: `道次只有 1～${lanes}` };
        blockMissing++;
        continue;
      }
      if (code.heat !== null && (code.heat < 1 || code.heat > MAX_HEATS)) {
        issues[id] = { level: 'error', message: '組別不對' };
        blockMissing++;
        continue;
      }
      const key = `${b.grade}-${b.item}-${b.gender}-${formatDrawCode(code)}`;
      used.set(key, [...(used.get(key) ?? []), { id, cls }]);
      heats.set(code.heat, [...(heats.get(code.heat) ?? []), { id, cls, lane: code.lane }]);
      if (cellHasEntrant(b, row, entries) === false) issues[id] = { level: 'warn', message: '名單上這班沒有報這一格' };
      else if (pins[id] && code.heat !== null && code.heat !== pins[id]) issues[id] = { level: 'warn', message: `設定固定第 ${pins[id]} 組` };
    }
    if (blockMissing) continue;
    const manyHeats = heats.size > 1;
    for (const [heat, cells] of heats) {
      const normal = lanesForSize(cells.length, lanes, usage);
      for (const c of cells) {
        if (issues[c.id]) continue;
        const twin = cells.find((o) => o !== c && o.cls === c.cls);
        if (twin && manyHeats && heat !== null) issues[c.id] = { level: 'warn', message: `${c.cls} 兩位都在第 ${heat} 組，盡量分開` };
        else if (!normal.includes(c.lane)) issues[c.id] = { level: 'warn', message: `這一組只有 ${cells.length} 人，通常不用第 ${c.lane} 道` };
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

// ---- 電腦抽籤 ----

/** 各組人數：組數 = 人數 ÷ 每組道數（無條件進位），盡量平均，前面的組多一人。例：22 人、6 道 → [6, 6, 5, 5] */
export function heatSizes(count: number, lanes: number): number[] {
  if (count <= 0) return [];
  const heatCount = Math.ceil(count / Math.max(1, lanes));
  return Array.from({ length: heatCount }, (_, i) => Math.floor(count / heatCount) + (i < count % heatCount ? 1 : 0));
}

/** 要分組的一位選手（或一隊） */
export interface DrawEntrant {
  id: string;
  classCode: string;
}

/**
 * 把選手分到各組、各道：
 *   1. 各組人數用 heatSizes（22 人 6 道 → 6、6、5、5）。
 *   2. 一班一班放（人多的班先放，同樣多的班順序隨機）：同一班的人放到「還沒有這班、空位最多」的組
 *      （空位一樣多時隨機挑），所以同一班的兩位一定分開（除非組數比這班的人數少），各班會輪流散到每一組。
 *   3. 每組在「這組人數用哪幾道」（lanesForSize）裡隨機排道次。
 * 有固定組別（pins）的格子在第 2 步之前先放進指定的組；指定的組不存在或已滿時照一般規則抽。
 * 回傳 id → 組、道。
 */
export function assignHeats(
  entrants: DrawEntrant[],
  lanes: number,
  usage: LaneUsage = {},
  random: () => number = Math.random,
  pins: HeatPins = {},
): Record<string, DrawCode & { heat: number }> {
  const sizes = heatSizes(entrants.length, lanes);
  const left = [...sizes];
  const members: string[][] = sizes.map(() => []);
  const classesIn: Set<string>[] = sizes.map(() => new Set());
  const byClass = new Map<string, string[]>();
  for (const e of entrants) {
    const h = (pins[e.id] ?? 0) - 1;
    if (h >= 0 && h < sizes.length && left[h] > 0) {
      members[h].push(e.id);
      classesIn[h].add(e.classCode);
      left[h]--;
    } else byClass.set(e.classCode, [...(byClass.get(e.classCode) ?? []), e.id]);
  }
  const classOrder = shuffle([...byClass.keys()], random).sort((a, b) => byClass.get(b)!.length - byClass.get(a)!.length);
  for (const cls of classOrder) {
    for (const id of shuffle(byClass.get(cls)!, random)) {
      const open = sizes.map((_, h) => h).filter((h) => left[h] > 0);
      const apart = open.filter((h) => !classesIn[h].has(cls));
      const pool = apart.length ? apart : open;
      const most = Math.max(...pool.map((h) => left[h]));
      const best = pool.filter((h) => left[h] === most);
      const h = best[Math.floor(random() * best.length)];
      members[h].push(id);
      classesIn[h].add(cls);
      left[h]--;
    }
  }
  const out: Record<string, DrawCode & { heat: number }> = {};
  members.forEach((ids, h) => {
    const laneNos = lanesForSize(ids.length, lanes, usage);
    shuffle(ids, random).forEach((id, k) => (out[id] = { heat: h + 1, lane: laneNos[k] }));
  });
  return out;
}

/**
 * 電腦抽籤（備用：來不及現場抽時）：把這一塊有報名（或名單還沒交）的選手／隊一起分組、排道（見 assignHeats）。
 */
export function randomDraw(
  block: DrawBlock,
  lanes: number,
  entries: RosterEntry[],
  opts: { usage?: LaneUsage; random?: () => number; pins?: HeatPins } = {},
): Record<string, string> {
  const rows = block.rows.filter((r) => cellHasEntrant(block, r, entries) !== false);
  const drawn = assignHeats(rows, lanes, opts.usage, opts.random, opts.pins);
  return Object.fromEntries(Object.entries(drawn).map(([id, c]) => [id, formatDrawCode(c)]));
}

/**
 * 隨機組道：count 個（已經洗亂順序的）人或隊依序分到各組、各道。
 * 組數 = heats 的數量（沒給 = 人數 ÷ 道數，無條件進位）；平均分組，前面的組多一人；每組在 1～lanes 道中隨機挑。
 * 一組的人數超過道數時，超出的人沒有位子（回傳的格數比 count 少）。
 * 決賽抽籤（shared/finalDraw.ts）用；預賽的電腦抽籤改用 assignHeats（同班分開、人少的組照設定用道）。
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
