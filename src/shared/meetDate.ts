// 比賽日的實際日期：比賽日只有代碼和名稱（例如 id「12-14」、名稱「12/14 (一) 立定跳遠」），
// 從這兩個地方推出月、日；年份取離今天最近的那一年（跨年也正確）。
// 用途：賽程狀態要看日期（12/14 的賽程在 11/20 不能顯示「已結束」）、打開網站自動選今天、首頁先顯示哪一頁。

export interface DayLike {
  id: string;
  label?: string;
  /** 明確指定的日期 YYYY-MM-DD（選填；有就優先用） */
  date?: unknown;
}

const DAY_MS = 86_400_000;

/** 當地時間的「當天 0 點」 */
export function startOfDay(d: Date): Date {
  return new Date(d.getFullYear(), d.getMonth(), d.getDate());
}

function monthDay(day: DayLike): { m: number; d: number } | null {
  const ok = (m: number, d: number) => m >= 1 && m <= 12 && d >= 1 && d <= 31;
  if (typeof day.date === 'string') {
    const full = /^(\d{4})-(\d{1,2})-(\d{1,2})$/.exec(day.date);
    if (full && ok(Number(full[2]), Number(full[3]))) return { m: Number(full[2]), d: Number(full[3]) };
  }
  const fromId = /^(\d{1,2})-(\d{1,2})$/.exec(day.id);
  if (fromId && ok(Number(fromId[1]), Number(fromId[2]))) return { m: Number(fromId[1]), d: Number(fromId[2]) };
  const fromLabel = /(?:^|\D)(\d{1,2})\/(\d{1,2})(?:\D|$)/.exec(day.label ?? '');
  if (fromLabel && ok(Number(fromLabel[1]), Number(fromLabel[2]))) return { m: Number(fromLabel[1]), d: Number(fromLabel[2]) };
  return null;
}

/** 比賽日的日期（當天 0 點）；看不出日期時回傳 null */
export function dayDateOf(day: DayLike, now: Date): Date | null {
  if (typeof day.date === 'string') {
    const full = /^(\d{4})-(\d{1,2})-(\d{1,2})$/.exec(day.date);
    if (full) {
      const d = new Date(Number(full[1]), Number(full[2]) - 1, Number(full[3]));
      if (!Number.isNaN(d.getTime())) return d;
    }
  }
  const md = monthDay(day);
  if (!md) return null;
  const today = startOfDay(now).getTime();
  // 今年、去年、明年裡離今天最近的
  let best: Date | null = null;
  for (const y of [now.getFullYear() - 1, now.getFullYear(), now.getFullYear() + 1]) {
    const d = new Date(y, md.m - 1, md.d);
    if (d.getMonth() !== md.m - 1) continue; // 2/30 之類不存在的日期
    if (!best || Math.abs(d.getTime() - today) < Math.abs(best.getTime() - today)) best = d;
  }
  return best;
}

export type DayRelation = 'past' | 'today' | 'future' | 'unknown';

/** 比賽日和今天的關係 */
export function dayRelation(day: DayLike, now: Date): DayRelation {
  const d = dayDateOf(day, now);
  if (!d) return 'unknown';
  const diff = d.getTime() - startOfDay(now).getTime();
  if (Math.abs(diff) < DAY_MS / 2) return 'today';
  return diff < 0 ? 'past' : 'future';
}

/** 距離今天幾天（今天 = 0，明天 = 1）；看不出日期時 null */
export function daysUntil(day: DayLike, now: Date): number | null {
  const d = dayDateOf(day, now);
  if (!d) return null;
  return Math.round((d.getTime() - startOfDay(now).getTime()) / DAY_MS);
}

/** 打開網站時預設選哪一天：今天 → 下一個比賽日 → 最後一個比賽日；都看不出日期時 null（用第一天） */
export function defaultDayId(days: DayLike[], now: Date): string | null {
  const rel = days.map((d) => ({ id: d.id, until: daysUntil(d, now) }));
  const known = rel.filter((r): r is { id: string; until: number } => r.until !== null);
  if (!known.length) return null;
  const upcoming = known.filter((r) => r.until >= 0).sort((a, b) => a.until - b.until);
  if (upcoming.length) return upcoming[0].id;
  return known.sort((a, b) => b.until - a.until)[0].id;
}

/** 今天是不是比賽日 */
export function isMeetDay(days: DayLike[], now: Date): boolean {
  return days.some((d) => dayRelation(d, now) === 'today');
}

/**
 * 判斷賽程狀態用的「現在幾分」：比賽日已經過了 → 很大（全部已結束）；還沒到 → 很小（全部未開始）；
 * 今天或看不出日期 → 真正的現在時間。
 */
export function nowMinForDay(relation: DayRelation, realMin: number): number {
  if (relation === 'past') return Number.POSITIVE_INFINITY;
  if (relation === 'future') return Number.NEGATIVE_INFINITY;
  return realMin;
}

// ---------- 打開網站先顯示哪一頁（settings.homeView） ----------

export type HomeView = 'auto' | 'grade' | 'today';

export const HOME_VIEWS: { id: HomeView; label: string; hint: string }[] = [
  { id: 'auto', label: '自動', hint: '比賽日當天先顯示「今日」，其他日子先顯示「年級」' },
  { id: 'grade', label: '一律年級', hint: '打開都先顯示「年級」' },
  { id: 'today', label: '一律今日', hint: '打開都先顯示「今日」（電腦版：時間表）' },
];

export function homeViewOf(settings: { [key: string]: unknown } | undefined): HomeView {
  const v = settings?.homeView;
  return v === 'grade' || v === 'today' ? v : 'auto';
}

/** 打開網站時要不要先到「年級」 */
export function startOnGrade(setting: HomeView, days: DayLike[], now: Date): boolean {
  if (setting === 'grade') return true;
  if (setting === 'today') return false;
  // 比賽日都看不出日期時維持原本（先顯示今日）
  if (days.every((d) => dayRelation(d, now) === 'unknown')) return false;
  return !isMeetDay(days, now);
}
