// 後台「系統 → 用量」：Cloudflare 額度用了多少（TODO.md「運動會期間大家狂查成績」）。12/18 升級 Workers Paid，12/21 改成付費版額度。
// 資料來自 Cloudflare GraphQL 統計 API（Worker 查，src/worker/usage.ts），不讀 D1、不吃額度。
// 額度是「整個 Cloudflare 帳號」一起算（nice-family 等其他網站也在同一個帳號），所以總數是全帳號，另外列出本系統用了多少。
// 付費版全部都是每月額度（UTC 每月 1 日歸零）；過去 7 天的長條圖仍是每天的量。

/** Workers Paid（每月 5 美元）包含的每月額度；超過另外計費（不會停用） */
export const PAID_LIMITS = {
  /** D1 每月讀取列數 */
  d1RowsRead: 25_000_000_000,
  /** D1 每月寫入列數 */
  d1RowsWritten: 50_000_000,
  /** Worker 每月請求數 */
  workerRequests: 10_000_000,
  /** R2 每月 Class B（讀取：GetObject、HeadObject…） */
  r2ClassB: 10_000_000,
  /** R2 每月 Class A（寫入、列出） */
  r2ClassA: 1_000_000,
} as const;

/** 超過這個比例變紅、提醒本月額度快用完 */
export const WARN_RATIO = 0.7;

export type UsageMetricId = 'd1Read' | 'd1Write' | 'workerRequests' | 'r2ClassB' | 'r2ClassA';

export interface DayValue {
  /** UTC 日期 YYYY-MM-DD（台灣早上 8 點換日） */
  date: string;
  total: number;
  /** 本系統（sport-day 的資料庫／Worker／附件 bucket）用了多少 */
  mine: number;
}

export interface UsageMetric {
  id: UsageMetricId;
  label: string;
  /** day = 每日額度（看今天），month = 每月額度（看本月累計） */
  period: 'day' | 'month';
  limit: number;
  /** 今天（或本月）全帳號用量 */
  used: number;
  /** 其中本系統 */
  mine: number;
  /** 過去 7 天（含今天），舊 → 新；每月額度也列每天的量 */
  days: DayValue[];
}

export interface UsageReport {
  /** 有沒有設定統計 token（CF_ANALYTICS_TOKEN、CF_ACCOUNT_ID） */
  configured: boolean;
  /** 統計資料的時間（Worker 快取 5 分鐘） */
  fetchedAt: number;
  metrics: UsageMetric[];
  /** 某一類讀不到時的說明（其他類照常顯示） */
  errors: string[];
  /** 現在連線中的裝置（這個專案）；今天（台灣日期）最多同時幾台 */
  online: { now: number; peakToday: number; peakAt: number | null } | null;
}

// ---- 日期（UTC；Cloudflare 統計與額度都用 UTC 日） ----

export const utcDate = (ms: number) => new Date(ms).toISOString().slice(0, 10);

/** 含今天往回 n 天，舊 → 新 */
export function lastDays(nowMs: number, n = 7): string[] {
  const out: string[] = [];
  for (let i = n - 1; i >= 0; i--) out.push(utcDate(nowMs - i * 86_400_000));
  return out;
}

export const monthStart = (nowMs: number) => `${utcDate(nowMs).slice(0, 7)}-01`;

/** 台灣日期（線上人數最高值每天重算用） */
export const taipeiDate = (ms: number) => utcDate(ms + 8 * 3_600_000);

// ---- GraphQL 回傳的資料 → 每日數字 ----

/** 一列統計：日期、是不是本系統、數量 */
export interface Row {
  date: string;
  mine: boolean;
  value: number;
}

/** 依日期加總（只留 days 裡的日期，沒有資料的日子補 0） */
export function sumByDay(rows: readonly Row[], days: readonly string[]): DayValue[] {
  const map = new Map(days.map((d) => [d, { date: d, total: 0, mine: 0 }]));
  for (const r of rows) {
    const day = map.get(r.date);
    if (!day) continue;
    day.total += r.value;
    if (r.mine) day.mine += r.value;
  }
  return days.map((d) => map.get(d)!);
}

/** 每日額度：今天 = 最後一天 */
export function dailyMetric(id: UsageMetricId, label: string, limit: number, rows: readonly Row[], days: readonly string[]): UsageMetric {
  const list = sumByDay(rows, days);
  const today = list[list.length - 1] ?? { total: 0, mine: 0 };
  return { id, label, period: 'day', limit, used: today.total, mine: today.mine, days: list };
}

/** 每月額度：本月（UTC）累計 */
export function monthlyMetric(
  id: UsageMetricId,
  label: string,
  limit: number,
  rows: readonly Row[],
  days: readonly string[],
  month: string,
): UsageMetric {
  let used = 0;
  let mine = 0;
  for (const r of rows) {
    if (r.date < month) continue;
    used += r.value;
    if (r.mine) mine += r.value;
  }
  return { id, label, period: 'month', limit, used, mine, days: sumByDay(rows, days) };
}

/**
 * R2 的動作分類：刪除類免費；讀取（Get、Head）是 Class B；其他（Put、List、Copy、分段上傳…）是 Class A。
 * https://developers.cloudflare.com/r2/pricing/
 */
export function r2Class(actionType: string): 'A' | 'B' | 'free' {
  if (/^(Delete|Abort)/.test(actionType)) return 'free';
  if (/^(Get|Head)/.test(actionType) || actionType === 'UsageSummary') return 'B';
  return 'A';
}

// ---- 顯示 ----

export const usageRatio = (m: Pick<UsageMetric, 'used' | 'limit'>) => (m.limit > 0 ? m.used / m.limit : 0);

export const isWarn = (m: Pick<UsageMetric, 'used' | 'limit'>) => usageRatio(m) >= WARN_RATIO;

/** 大數字：1234 → 1,234；12,345 以上 → 1.2 萬；100 萬以上 → 123 萬 */
export function formatCount(n: number): string {
  if (n < 10_000) return n.toLocaleString('en-US');
  if (n < 1_000_000) return `${(n / 10_000).toFixed(1).replace(/\.0$/, '')} 萬`;
  return `${Math.round(n / 10_000).toLocaleString('en-US')} 萬`;
}

/** 百分比：不到 1% 顯示小數一位 */
export function formatPercent(ratio: number): string {
  const p = ratio * 100;
  if (p > 0 && p < 0.1) return '<0.1%';
  if (p > 0 && p < 1) return `${p.toFixed(1)}%`;
  return `${Math.round(p)}%`;
}
