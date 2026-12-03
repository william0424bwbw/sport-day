import { DurableObject } from 'cloudflare:workers';
import type { Env } from './env.ts';

// N6：密碼猜測限制。每個「IP＋範圍」一個 Durable Object 實例，記錄密碼錯誤的次數。
// 範圍：管理者密碼（全站一組）用 admin；記錄組密碼（每個專案一組）用 p:<專案代碼>；賽前準備的組別密碼用 prep:<專案代碼>；
// 獎狀名單連結的代碼用 award:<專案代碼>。
// 只有密碼錯誤時才寫入 DO storage；密碼正確只讀記憶體（不寫 D1，也不寫 DO storage）。
// 同一個錯的密碼重複送出只算一次（裝置記住了錯密碼、每次自動更新都帶著它時，不會把同一個網路的人都鎖住）；
// 只存密碼的雜湊前幾碼，不存密碼本身。

/** 時間窗內錯幾次就鎖定 */
export const GUARD_MAX_FAILURES = 20;
/** 計算錯誤次數的時間窗 */
export const GUARD_WINDOW_MS = 10 * 60_000;
/** 鎖定多久 */
export const GUARD_LOCK_MS = 10 * 60_000;

interface GuardState {
  /** 這個時間窗內錯了幾次 */
  count: number;
  /** 時間窗開始的時間 */
  windowStart: number;
  /** 鎖定到什麼時候（0 = 沒鎖） */
  lockedUntil: number;
  /** 這個時間窗內已經算過的錯密碼（雜湊） */
  tried?: string[];
}

const STATE_KEY = 'state';
const emptyState = (): GuardState => ({ count: 0, windowStart: 0, lockedUntil: 0, tried: [] });

export class LoginGuard extends DurableObject<Env> {
  /** 記憶體快取；DO 被移出記憶體後第一次呼叫時再從 storage 讀 */
  private state: GuardState | null = null;

  private async load(): Promise<GuardState> {
    if (!this.state) this.state = (await this.ctx.storage.get<GuardState>(STATE_KEY)) ?? emptyState();
    return this.state;
  }

  /** RPC：還要鎖多久（毫秒，0 = 沒鎖）；只讀，不寫入 */
  async check(): Promise<number> {
    const s = await this.load();
    return Math.max(0, s.lockedUntil - Date.now());
  }

  /** RPC：記一次密碼錯誤，回傳還要鎖多久（毫秒，0 = 沒鎖）。已經鎖定時不再計數、不寫入 */
  async fail(tag = ''): Promise<number> {
    const now = Date.now();
    const s = await this.load();
    if (s.lockedUntil > now) return s.lockedUntil - now;
    if (s.lockedUntil !== 0 || now - s.windowStart >= GUARD_WINDOW_MS) {
      s.count = 0;
      s.windowStart = now;
      s.lockedUntil = 0;
      s.tried = [];
    }
    // 同一個錯密碼在這個時間窗內已經算過：不再計數、不寫入
    const tried = s.tried ?? (s.tried = []);
    if (tag && tried.includes(tag)) return 0;
    if (tag) tried.push(tag);
    s.count += 1;
    if (s.count >= GUARD_MAX_FAILURES) s.lockedUntil = now + GUARD_LOCK_MS;
    await this.ctx.storage.put(STATE_KEY, s);
    // 到期後清掉紀錄（只在還沒排定時設定，減少寫入）
    if ((await this.ctx.storage.getAlarm()) === null) await this.ctx.storage.setAlarm(this.expiresAt(s));
    return Math.max(0, s.lockedUntil - now);
  }

  async alarm(): Promise<void> {
    const s = await this.load();
    const expires = this.expiresAt(s);
    if (Date.now() < expires) {
      await this.ctx.storage.setAlarm(expires);
      return;
    }
    await this.ctx.storage.deleteAll();
    this.state = emptyState();
  }

  private expiresAt(s: GuardState): number {
    return Math.max(s.lockedUntil, s.windowStart + GUARD_WINDOW_MS);
  }
}

/** 密碼範圍：管理者密碼全站共用一組；記錄組密碼每個專案一組 */
export type GuardScope = 'admin' | `p:${string}` | `prep:${string}` | `award:${string}`;

/** 呼叫端的 IP（Cloudflare 會帶 CF-Connecting-IP；本機開發沒有時當作同一個來源） */
export const clientIp = (request: Request) => request.headers.get('CF-Connecting-IP') || 'local';

const guardFor = (env: Env, scope: GuardScope, ip: string) => env.LOGIN_GUARD.get(env.LOGIN_GUARD.idFromName(`${scope}|${ip}`));

/** 還要鎖多久（毫秒）；DO 出錯時當作沒鎖（不能因為這裡壞掉就讓所有人都登不進去） */
export async function guardCheck(env: Env, scope: GuardScope, ip: string): Promise<number> {
  try {
    return await guardFor(env, scope, ip).check();
  } catch (err) {
    console.error('密碼猜測限制：查詢失敗', err);
    return 0;
  }
}

/** 記一次密碼錯誤，回傳還要鎖多久（毫秒） */
export async function guardFail(env: Env, scope: GuardScope, ip: string, password = ''): Promise<number> {
  try {
    return await guardFor(env, scope, ip).fail(password ? await passwordTag(scope, password) : '');
  } catch (err) {
    console.error('密碼猜測限制：記錄失敗', err);
    return 0;
  }
}

/** 錯密碼的識別碼：範圍＋密碼的 SHA-256 前 16 碼（只用來判斷是不是同一個錯密碼） */
async function passwordTag(scope: GuardScope, password: string): Promise<string> {
  const data = new TextEncoder().encode(`${scope}|${password}`);
  const hash = new Uint8Array(await crypto.subtle.digest('SHA-256', data));
  return [...hash.slice(0, 8)].map((b) => b.toString(16).padStart(2, '0')).join('');
}

/** 429 回應：retryAfter 是秒數 */
export function tooManyAttempts(lockMs: number): Response {
  const retryAfter = Math.max(1, Math.ceil(lockMs / 1000));
  const minutes = Math.max(1, Math.ceil(retryAfter / 60));
  return new Response(JSON.stringify({ error: 'too_many_attempts', retryAfter, message: `密碼錯太多次，請 ${minutes} 分鐘後再試` }), {
    status: 429,
    headers: { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store', 'Retry-After': String(retryAfter) },
  });
}
