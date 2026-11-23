// 比賽日的順序與分類（純函式，前端和測試共用）
// 規則：dates 陣列的順序就是畫面上的順序；同一分類的比賽日排在一起，
// 分類的先後看「哪個分類的比賽日先出現」（所以移動分類 = 把該分類的比賽日整段搬走）。
// 「未分類」一律放最後。
import { dayDateOf, type DayLike } from './meetDate';

/** 比賽日分類（與舊版相同的兩類，另外保留資料中出現的其他分類） */
export const DAY_CATEGORIES = ['會前賽', '運動會正式賽'];
export const UNCATEGORIZED = '未分類';

/** 比賽日的分類名稱（沒填 = 未分類） */
export const categoryOf = (d: { category?: string }): string => d.category || UNCATEGORIZED;

/**
 * 依分類分組：分類依第一次出現的順序；固定分類（會前賽、運動會正式賽）沒有比賽日時也保留，
 * 放在下一個固定分類前面（例如沒有會前賽 → 放在運動會正式賽前面）；未分類放最後。
 */
export function groupByCategory<T extends { category?: string }>(items: T[]): { category: string; items: T[] }[] {
  const order: string[] = [];
  for (const it of items) {
    const c = categoryOf(it);
    if (c !== UNCATEGORIZED && !order.includes(c)) order.push(c);
  }
  DAY_CATEGORIES.forEach((c, i) => {
    if (order.includes(c)) return;
    const later = order.findIndex((o) => DAY_CATEGORIES.indexOf(o) > i);
    if (later >= 0) {
      order.splice(later, 0, c);
      return;
    }
    let lastFixed = -1;
    order.forEach((o, j) => {
      if (DAY_CATEGORIES.includes(o)) lastFixed = j;
    });
    order.splice(lastFixed + 1, 0, c);
  });
  if (items.some((it) => categoryOf(it) === UNCATEGORIZED)) order.push(UNCATEGORIZED);
  return order
    .map((category) => ({ category, items: items.filter((it) => categoryOf(it) === category) }))
    .filter((g) => g.items.length > 0 || DAY_CATEGORIES.includes(g.category));
}

/** 畫面上的順序：同分類排在一起（手機的比賽日晶片、存檔都用這個順序） */
export function orderDays<T extends { category?: string }>(items: T[]): T[] {
  return groupByCategory(items).flatMap((g) => g.items);
}

type DayItem = DayLike & { category?: string };

const timeOf = (d: DayLike, now: Date): number | null => dayDateOf(d, now)?.getTime() ?? null;

/** 把一天放進同分類的清單裡：依日期插到對的位置；看不出日期的放最後 */
function insertByDate<T extends DayItem>(items: T[], day: T, now: Date): T[] {
  const t = timeOf(day, now);
  let at = items.length;
  if (t !== null) {
    let lastBefore = -1;
    items.forEach((d, i) => {
      const x = timeOf(d, now);
      if (x !== null && x <= t) lastBefore = i;
    });
    if (lastBefore >= 0) at = lastBefore + 1;
    else {
      const firstDated = items.findIndex((d) => timeOf(d, now) !== null);
      if (firstDated >= 0) at = firstDated;
    }
  }
  return [...items.slice(0, at), day, ...items.slice(at)];
}

/** 找分類；沒有就新增在「未分類」前面 */
function groupFor<T>(groups: { category: string; items: T[] }[], category: string) {
  const found = groups.find((g) => g.category === category);
  if (found) return found;
  const g = { category, items: [] as T[] };
  const u = groups.findIndex((x) => x.category === UNCATEGORIZED);
  groups.splice(u >= 0 ? u : groups.length, 0, g);
  return g;
}

const withCategory = <T extends DayItem>(day: T, category: string): T =>
  categoryOf(day) === category ? day : { ...day, category: category === UNCATEGORIZED ? '' : category };

/** 新增比賽日：放進它的分類，依日期排到對的位置（例如 12/15 會排在 12/14 和 12/18 之間） */
export function insertDayByDate<T extends DayItem>(dates: T[], day: T, now: Date): T[] {
  const groups = groupByCategory(dates);
  const g = groupFor(groups, categoryOf(day));
  g.items = insertByDate(g.items, day, now);
  return groups.flatMap((x) => x.items);
}

/** 改分類：移到新分類裡依日期排好的位置 */
export function setDayCategory<T extends DayItem>(dates: T[], id: string, category: string, now: Date): T[] {
  const day = dates.find((d) => d.id === id);
  if (!day) return dates;
  return insertDayByDate(
    dates.filter((d) => d.id !== id),
    withCategory(day, category || UNCATEGORIZED),
    now,
  );
}

/**
 * 依日期排序：每個分類裡依日期排（看不出日期的維持原順序放最後），
 * 分類依最早的日期排（都看不出日期的分類維持原順序放後面，未分類最後）。
 */
export function sortDaysByDate<T extends DayItem>(dates: T[], now: Date): T[] {
  const groups = groupByCategory(dates).filter((g) => g.items.length > 0);
  const sorted = groups.map((g) => {
    const dated = g.items
      .map((d) => ({ d, t: timeOf(d, now) }))
      .filter((x): x is { d: T; t: number } => x.t !== null)
      .sort((a, b) => a.t - b.t);
    const undated = g.items.filter((d) => timeOf(d, now) === null);
    return { category: g.category, items: [...dated.map((x) => x.d), ...undated], first: dated[0]?.t ?? null };
  });
  const last = sorted.filter((g) => g.category === UNCATEGORIZED);
  const rest = sorted.filter((g) => g.category !== UNCATEGORIZED);
  const withDate = rest.filter((g) => g.first !== null).sort((a, b) => (a.first ?? 0) - (b.first ?? 0));
  const noDate = rest.filter((g) => g.first === null);
  return [...withDate, ...noDate, ...last].flatMap((g) => g.items);
}

/** 在同一個分類裡上移（-1）或下移（+1）一格；已經在最上／最下面就不動 */
export function moveDayBy<T extends DayItem>(dates: T[], id: string, dir: -1 | 1): T[] {
  const groups = groupByCategory(dates);
  const g = groups.find((x) => x.items.some((d) => d.id === id));
  if (!g) return dates;
  const from = g.items.findIndex((d) => d.id === id);
  const to = from + dir;
  if (to < 0 || to >= g.items.length) return dates;
  const items = g.items.slice();
  [items[from], items[to]] = [items[to], items[from]];
  g.items = items;
  return groups.flatMap((x) => x.items);
}

/**
 * 把一天移到某個分類的第 index 個位置（index 是「拿掉這一天之後」的位置；超出範圍就放最後）。
 * 分類不同時會一起改分類。拖曳排序用。
 */
export function moveDayTo<T extends DayItem>(dates: T[], id: string, category: string, index: number): T[] {
  const day = dates.find((d) => d.id === id);
  if (!day) return dates;
  // 分類順序要用「拿掉之前」的完整清單算：先拿掉的話，例如會前賽的第一天被移走，
  // 剩下的第一天是正式賽，正式賽就會整段跑到會前賽前面
  const groups = groupByCategory(dates).map((g) => ({ ...g, items: g.items.filter((d) => d.id !== id) }));
  const cat = category || UNCATEGORIZED;
  const g = groupFor(groups, cat);
  const at = Math.max(0, Math.min(Number.isInteger(index) ? index : g.items.length, g.items.length));
  g.items = [...g.items.slice(0, at), withCategory(day, cat), ...g.items.slice(at)];
  return groups.flatMap((x) => x.items);
}

/** 分類整段上移／下移（未分類固定在最後，不能移動，也不能被移到它後面） */
export function moveCategory<T extends DayItem>(dates: T[], category: string, dir: -1 | 1): T[] {
  const groups = groupByCategory(dates).filter((g) => g.items.length > 0);
  const movable = groups.filter((g) => g.category !== UNCATEGORIZED);
  const from = movable.findIndex((g) => g.category === category);
  const to = from + dir;
  if (from < 0 || to < 0 || to >= movable.length) return dates;
  [movable[from], movable[to]] = [movable[to], movable[from]];
  const last = groups.filter((g) => g.category === UNCATEGORIZED);
  return [...movable, ...last].flatMap((g) => g.items);
}

/** 兩份比賽日的順序和分類是否相同（相同就不用存檔） */
export function sameDayOrder(a: DayItem[], b: DayItem[]): boolean {
  return a.length === b.length && a.every((d, i) => d.id === b[i].id && categoryOf(d) === categoryOf(b[i]));
}
