// 器材的「位置」：同一個項目在發令、起點、終點等不同地方需要的器材。
//
// 資料格式（不改資料表，賽程的 equipment 仍然是文字清單）：
//   - 「發令：發令槍」= 放在「發令」的發令槍（中間是全形冒號「：」）
//   - 「起跑架」      = 不分位置（舊資料都是這種，完全不變）
//
// 怎麼判斷有沒有位置：冒號前面的字「剛好是設定裡的位置積木」才算位置。
// 所以像「自訂：大聲公」這種名稱本來就有冒號的舊器材，因為「自訂」不是位置，會原樣當成器材名稱。
// （代價：位置積木被刪掉後，用到它的器材會變回一般文字；所以積木管理刪除位置時會先把這些器材改成不分位置。）
import type { ProjectSettings, ScheduleEvent } from './types';

/** 預設的位置積木 */
export const DEFAULT_EQUIPMENT_LOCATIONS: readonly string[] = ['發令', '起點', '終點'];

/** 位置與器材中間的符號（全形冒號） */
export const LOCATION_SEP = '：';

/** 不分位置（畫面上的文字） */
export const NO_LOCATION_LABEL = '不分位置';

/** 位置積木（依管理者設定的順序；沒設定過用預設） */
export function equipmentLocationsOf(settings: ProjectSettings | undefined): string[] {
  const list = settings?.equipmentLocations;
  return Array.isArray(list) && list.every((x) => typeof x === 'string') ? list : [...DEFAULT_EQUIPMENT_LOCATIONS];
}

/** 一筆器材：location 空字串 = 不分位置 */
export interface EquipmentItem {
  location: string;
  name: string;
}

/** 拆開一筆器材文字（冒號前面是位置積木才拆） */
export function parseEquipment(raw: string, locations: readonly string[]): EquipmentItem {
  const text = (raw ?? '').trim();
  const idx = text.indexOf(LOCATION_SEP);
  if (idx > 0) {
    const location = text.slice(0, idx).trim();
    const name = text.slice(idx + LOCATION_SEP.length).trim();
    if (name && locations.includes(location)) return { location, name };
  }
  return { location: '', name: text };
}

/** 組回一筆器材文字 */
export function formatEquipment(item: EquipmentItem): string {
  const name = item.name.trim();
  const location = item.location.trim();
  return location ? `${location}${LOCATION_SEP}${name}` : name;
}

export interface EquipmentEntry extends EquipmentItem {
  /** 原本的文字 */
  raw: string;
  /** 在賽程器材清單裡的位置（第幾筆，從 0 開始） */
  index: number;
}

export interface EquipmentGroup {
  /** 空字串 = 不分位置 */
  location: string;
  items: EquipmentEntry[];
}

/**
 * 依位置分組：先「不分位置」，再依位置積木的順序；組內維持原本順序。
 * 沒有器材的組不會出現。
 */
export function groupByLocation(list: readonly string[], locations: readonly string[]): EquipmentGroup[] {
  const map = new Map<string, EquipmentEntry[]>();
  list.forEach((raw, index) => {
    if (!(raw ?? '').trim()) return;
    const item = parseEquipment(raw, locations);
    const arr = map.get(item.location) ?? [];
    arr.push({ ...item, raw, index });
    map.set(item.location, arr);
  });
  return ['', ...locations].filter((loc) => map.has(loc)).map((location) => ({ location, items: map.get(location)! }));
}

/**
 * 一行文字：「起跑架、旗子／發令：發令槍／終點：碼錶×3」
 * （不分位置的器材不加前綴；沒有器材時是空字串）
 */
/** sep：位置之間的分隔（匯出表格用 '\n' 一個位置一行） */
export function equipmentText(list: readonly string[] | undefined, locations: readonly string[], sep = '／'): string {
  return groupByLocation(list ?? [], locations)
    .map((g) => {
      const names = g.items.map((i) => i.name).join('、');
      return g.location ? `${g.location}${LOCATION_SEP}${names}` : names;
    })
    .join(sep);
}

/** 這個位置是不是已經有這個器材 */
export function hasEquipment(list: readonly string[], locations: readonly string[], location: string, name: string): boolean {
  const target = normalize(locations, location, name);
  return list.some((raw) => {
    const it = parseEquipment(raw, locations);
    return it.location === target.location && it.name === target.name;
  });
}

/** 加一筆器材到某個位置（同位置已經有就不加；不同位置可以各加一次） */
export function addEquipment(list: readonly string[], locations: readonly string[], location: string, name: string): string[] {
  const it = normalize(locations, location, name);
  if (!it.name || hasEquipment(list, locations, it.location, it.name)) return [...list];
  return [...list, formatEquipment(it)];
}

/** 選「不分位置」時直接輸入「終點：碼錶」也當成終點的碼錶 */
function normalize(locations: readonly string[], location: string, name: string): EquipmentItem {
  return location ? { location, name: name.trim() } : parseEquipment(name, locations);
}

/** 點積木：這個位置有就拿掉、沒有就加上 */
export function toggleEquipment(list: readonly string[], locations: readonly string[], location: string, name: string): string[] {
  const target = normalize(locations, location, name);
  if (!hasEquipment(list, locations, target.location, target.name)) return addEquipment(list, locations, target.location, target.name);
  return list.filter((raw) => {
    const it = parseEquipment(raw, locations);
    return !(it.location === target.location && it.name === target.name);
  });
}

/** 依分組的順序重新排好整份清單（「不分位置」在前，再依位置積木順序） */
function flatten(groups: EquipmentGroup[]): string[] {
  return groups.flatMap((g) => g.items.map((i) => i.raw));
}

/** 某一組調整順序後，組回整份清單（orderedRaws 是這一組新的順序） */
export function reorderGroup(list: readonly string[], locations: readonly string[], location: string, orderedRaws: readonly string[]): string[] {
  const groups = groupByLocation(list, locations).map((g) =>
    g.location === location
      ? { ...g, items: orderedRaws.map((raw, i) => ({ ...parseEquipment(raw, locations), raw, index: i })) }
      : g,
  );
  return flatten(groups);
}

/** 移除清單中第 index 筆 */
export function removeEquipmentAt(list: readonly string[], index: number): string[] {
  return list.filter((_, i) => i !== index);
}

/**
 * 把第 index 筆改到另一個位置（空字串 = 不分位置）。
 * 目標位置已經有同名器材時，只拿掉原本這筆（合併成一筆）。
 */
export function moveEquipmentTo(list: readonly string[], locations: readonly string[], index: number, location: string): string[] {
  const raw = list[index];
  if (raw === undefined) return [...list];
  const item = parseEquipment(raw, locations);
  if (item.location === location) return [...list];
  if (hasEquipment(list, locations, location, item.name)) return removeEquipmentAt(list, index);
  return list.map((x, i) => (i === index ? formatEquipment({ location, name: item.name }) : x));
}

/** 位置積木改名：清單中用到舊位置的器材一起改（回傳新清單；沒用到時回傳原清單） */
export function renameLocationIn(list: readonly string[], locations: readonly string[], from: string, to: string): string[] {
  let changed = false;
  const next: string[] = [];
  const nextLocations = locations.map((l) => (l === from ? to : l));
  for (const raw of list) {
    const it = parseEquipment(raw, locations);
    if (it.location !== from) {
      next.push(raw);
      continue;
    }
    changed = true;
    // 新名稱若和既有位置相同（合併），同名器材只留一筆
    if (!hasEquipment(next, nextLocations, to, it.name)) next.push(formatEquipment({ location: to, name: it.name }));
  }
  return changed ? next : (list as string[]);
}

/** 刪除位置積木：清單中用到這個位置的器材改成不分位置（同名的不分位置器材已有時合併；沒用到時回傳原清單） */
export function removeLocationIn(list: readonly string[], locations: readonly string[], location: string): string[] {
  let changed = false;
  const rest = locations.filter((l) => l !== location);
  const next: string[] = [];
  for (const raw of list) {
    const it = parseEquipment(raw, locations);
    if (it.location !== location) {
      next.push(raw);
      continue;
    }
    changed = true;
    if (!hasEquipment(next, rest, '', it.name)) next.push(it.name);
  }
  return changed ? next : (list as string[]);
}

/** 有幾筆賽程用到這個位置 */
export function countLocationUsage(events: readonly ScheduleEvent[], locations: readonly string[], location: string): number {
  return events.filter((e) => (e.equipment ?? []).some((raw) => parseEquipment(raw, locations).location === location)).length;
}

/** 器材總表的一列：同一個器材（名稱相同）跨位置合計 */
export interface EquipmentTally {
  name: string;
  /** 合計：用到幾處（同一個項目放在兩個位置算 2 處） */
  total: number;
  /** 各位置用到幾處（依「不分位置」、位置積木順序；沒用到的位置不列） */
  byLocation: { location: string; count: number }[];
  /** 用在哪些項目（每個項目一筆，附上在這個項目的位置） */
  uses: { label: string; locations: string[] }[];
}

/**
 * 器材總表：依器材名稱合計（器材依第一次出現的順序）。
 * entries 依想要的順序傳入（例如同一天依時間排好的賽程），label 是顯示在「用在哪些項目」的文字。
 */
export function tallyEquipment(
  entries: readonly { equipment: readonly string[] | undefined; label: string }[],
  locations: readonly string[],
): EquipmentTally[] {
  const map = new Map<string, { counts: Map<string, number>; uses: { label: string; locations: string[] }[] }>();
  for (const entry of entries) {
    const here = new Map<string, string[]>();
    for (const raw of entry.equipment ?? []) {
      const it = parseEquipment(raw, locations);
      if (!it.name) continue;
      const t = map.get(it.name) ?? { counts: new Map<string, number>(), uses: [] };
      t.counts.set(it.location, (t.counts.get(it.location) ?? 0) + 1);
      map.set(it.name, t);
      const locs = here.get(it.name) ?? [];
      if (!locs.includes(it.location)) locs.push(it.location);
      here.set(it.name, locs);
    }
    for (const [name, locs] of here) map.get(name)!.uses.push({ label: entry.label, locations: locs });
  }
  const order = ['', ...locations];
  const rank = (loc: string) => {
    const i = order.indexOf(loc);
    return i < 0 ? order.length : i;
  };
  return [...map].map(([name, t]) => {
    const byLocation = [...t.counts]
      .map(([location, count]) => ({ location, count }))
      .sort((a, b) => rank(a.location) - rank(b.location));
    return {
      name,
      total: byLocation.reduce((s, x) => s + x.count, 0),
      byLocation,
      uses: t.uses.map((u) => ({ ...u, locations: [...u.locations].sort((a, b) => rank(a) - rank(b)) })),
    };
  });
}
