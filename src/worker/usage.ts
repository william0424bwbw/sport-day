// 後台「系統 → 用量」的資料（GET /api/projects/:id/usage，限管理者；格式見 src/shared/usage.ts）。
// 用 Cloudflare GraphQL 統計 API 查 D1、Worker、R2 的用量：不讀 D1，不吃額度。
// 需要 Worker secret：CF_ANALYTICS_TOKEN（權限只有 Account Analytics: Read）、CF_ACCOUNT_ID；用 bash scripts/usage-token.sh 設定。
// 結果用 Cache API 快取 5 分鐘：很多人一直按重新整理，也只會每 5 分鐘查一次。
import {
  FREE_LIMITS,
  dailyMetric,
  lastDays,
  monthStart,
  monthlyMetric,
  r2Class,
  type Row,
  type UsageMetric,
  type UsageReport,
} from '../shared/usage.ts';

/** 本系統的 D1 資料庫（wrangler.jsonc 的 database_id）、Worker 名稱、附件 bucket */
export const MY_DATABASE_ID = '7b624344-a166-4c9f-ae5b-383f3690cd03';
export const MY_SCRIPT = 'sport-day';
export const MY_BUCKET = 'sport-day-attachments';

const GRAPHQL_URL = 'https://api.cloudflare.com/client/v4/graphql';
const CACHE_SECONDS = 300;

export interface UsageEnv {
  CF_ANALYTICS_TOKEN?: string;
  CF_ACCOUNT_ID?: string;
}

type Metrics = Pick<UsageReport, 'configured' | 'fetchedAt' | 'metrics' | 'errors'>;

async function graphql<T>(env: Required<UsageEnv>, query: string, variables: Record<string, unknown>): Promise<T> {
  const res = await fetch(GRAPHQL_URL, {
    method: 'POST',
    headers: { Authorization: `Bearer ${env.CF_ANALYTICS_TOKEN}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({ query, variables }),
  });
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  const body = (await res.json()) as { data?: T; errors?: { message: string }[] | null };
  if (body.errors?.length) throw new Error(body.errors.map((e) => e.message).join('；'));
  if (!body.data) throw new Error('沒有資料');
  return body.data;
}

interface Accounts<K extends string, G> {
  viewer: { accounts: Record<K, G[]>[] };
}
const groupsOf = <K extends string, G>(data: Accounts<K, G>, key: K): G[] => data.viewer.accounts[0]?.[key] ?? [];

const D1_QUERY = `query($account: string!, $since: Date!) {
  viewer { accounts(filter: { accountTag: $account }) {
    d1AnalyticsAdaptiveGroups(limit: 1000, filter: { date_geq: $since }) {
      sum { rowsRead rowsWritten }
      dimensions { date databaseId }
    }
  } }
}`;
type D1Group = { sum: { rowsRead: number; rowsWritten: number }; dimensions: { date: string; databaseId: string } };

const WORKER_QUERY = `query($account: string!, $since: Date!) {
  viewer { accounts(filter: { accountTag: $account }) {
    workersInvocationsAdaptive(limit: 1000, filter: { date_geq: $since }) {
      sum { requests }
      dimensions { date scriptName }
    }
  } }
}`;
type WorkerGroup = { sum: { requests: number }; dimensions: { date: string; scriptName: string } };

const R2_QUERY = `query($account: string!, $since: Date!) {
  viewer { accounts(filter: { accountTag: $account }) {
    r2OperationsAdaptiveGroups(limit: 5000, filter: { date_geq: $since }) {
      sum { requests }
      dimensions { date actionType bucketName }
    }
  } }
}`;
type R2Group = { sum: { requests: number }; dimensions: { date: string; actionType: string; bucketName: string } };

/** 查三類統計；某一類失敗只記錯誤，其他照常 */
export async function fetchMetrics(env: Required<UsageEnv>, now: number): Promise<Metrics> {
  const days = lastDays(now, 7);
  const month = monthStart(now);
  const since = days[0];
  const vars = { account: env.CF_ACCOUNT_ID, since };
  const metrics: UsageMetric[] = [];
  const errors: string[] = [];

  const [d1, workers, r2] = await Promise.allSettled([
    graphql<Accounts<'d1AnalyticsAdaptiveGroups', D1Group>>(env, D1_QUERY, vars),
    graphql<Accounts<'workersInvocationsAdaptive', WorkerGroup>>(env, WORKER_QUERY, vars),
    // R2 是每月額度：從月初查（月初比 7 天前還早時）
    graphql<Accounts<'r2OperationsAdaptiveGroups', R2Group>>(env, R2_QUERY, { ...vars, since: month < since ? month : since }),
  ]);

  if (d1.status === 'fulfilled') {
    const groups = groupsOf(d1.value, 'd1AnalyticsAdaptiveGroups');
    const rows = (pick: (g: D1Group) => number): Row[] =>
      groups.map((g) => ({ date: g.dimensions.date, mine: g.dimensions.databaseId === MY_DATABASE_ID, value: pick(g) }));
    metrics.push(dailyMetric('d1Read', 'D1 資料庫讀取（列）', FREE_LIMITS.d1RowsRead, rows((g) => g.sum.rowsRead), days));
    metrics.push(dailyMetric('d1Write', 'D1 資料庫寫入（列）', FREE_LIMITS.d1RowsWritten, rows((g) => g.sum.rowsWritten), days));
  } else errors.push(`D1 資料庫：${String(d1.reason?.message ?? d1.reason)}`);

  if (workers.status === 'fulfilled') {
    const rows: Row[] = groupsOf(workers.value, 'workersInvocationsAdaptive').map((g) => ({
      date: g.dimensions.date,
      mine: g.dimensions.scriptName === MY_SCRIPT,
      value: g.sum.requests,
    }));
    metrics.push(dailyMetric('workerRequests', '網站請求（次）', FREE_LIMITS.workerRequests, rows, days));
  } else errors.push(`網站請求：${String(workers.reason?.message ?? workers.reason)}`);

  if (r2.status === 'fulfilled') {
    const groups = groupsOf(r2.value, 'r2OperationsAdaptiveGroups');
    const rows = (cls: 'A' | 'B'): Row[] =>
      groups
        .filter((g) => r2Class(g.dimensions.actionType) === cls)
        .map((g) => ({ date: g.dimensions.date, mine: g.dimensions.bucketName === MY_BUCKET, value: g.sum.requests }));
    metrics.push(monthlyMetric('r2ClassB', '附件讀取（本月，次）', FREE_LIMITS.r2ClassB, rows('B'), days, month));
    metrics.push(monthlyMetric('r2ClassA', '附件上傳・列出（本月，次）', FREE_LIMITS.r2ClassA, rows('A'), days, month));
  } else errors.push(`附件（R2）：${String(r2.reason?.message ?? r2.reason)}`);

  return { configured: true, fetchedAt: now, metrics, errors };
}

/** 快取 5 分鐘的統計（沒有設定 token → configured: false） */
export async function cachedMetrics(env: UsageEnv, now = Date.now()): Promise<Metrics> {
  if (!env.CF_ANALYTICS_TOKEN || !env.CF_ACCOUNT_ID) return { configured: false, fetchedAt: now, metrics: [], errors: [] };
  const cfg = env as Required<UsageEnv>;
  const cache = typeof caches === 'undefined' ? null : caches.default;
  const key = new Request(`https://usage.sport-day.internal/${cfg.CF_ACCOUNT_ID}`);
  const hit = await cache?.match(key);
  if (hit) return (await hit.json()) as Metrics;
  const fresh = await fetchMetrics(cfg, now);
  // 全部讀不到時不快取，下次再試
  if (cache && fresh.metrics.length > 0) {
    await cache.put(key, new Response(JSON.stringify(fresh), { headers: { 'Cache-Control': `max-age=${CACHE_SECONDS}` } }));
  }
  return fresh;
}
