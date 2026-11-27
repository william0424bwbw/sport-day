// 練習場的模擬時間（含模擬日期）：存在設定 settings.simClock，管理者一調整，所有裝置跟著同一個時間。
// 快轉只存「從幾分開始、什麼時候開始」（playAt），各裝置自己算現在到幾分，快轉期間不用一直寫入雲端。
import { z } from 'zod';
import { DAY_END_MIN, DAY_START_MIN } from './constants';

/** 快轉：每 5 秒（真實時間）前進 10 分鐘 */
export const AUTOPLAY_INTERVAL_MS = 5_000;
export const AUTOPLAY_STEP_MIN = 10;
/** 快轉停在這裡（17:00 前一格） */
export const AUTOPLAY_LAST_MIN = DAY_END_MIN - AUTOPLAY_STEP_MIN;

export interface SimClock {
  /** 有沒有開模擬時間 */
  on: boolean;
  /** 模擬時間（分鐘）；快轉中 = 開始快轉時的分鐘 */
  min: number;
  /** 模擬日期 YYYY-MM-DD；沒有 = 每一個比賽日都當作今天 */
  date?: string;
  /** 快轉開始的時間（毫秒）；沒有 = 沒在快轉 */
  playAt?: number;
}

export const SIM_DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

export const simClockSchema = z.looseObject({
  on: z.boolean(),
  min: z.number().int().min(DAY_START_MIN).max(DAY_END_MIN),
  date: z.string().regex(SIM_DATE_RE).optional(),
  playAt: z.number().int().positive().optional(),
});

/** 設定裡的模擬時間；沒有或格式不對 = null（用真實時間） */
export function simClockOf(settings: { simClock?: unknown; [key: string]: unknown } | undefined): SimClock | null {
  const r = simClockSchema.safeParse(settings?.simClock);
  if (!r.success) return null;
  const { on, min, date, playAt } = r.data;
  return { on, min, ...(date ? { date } : {}), ...(playAt ? { playAt } : {}) };
}

/** 快轉中：現在到幾分（到 AUTOPLAY_LAST_MIN 就停）；沒在快轉 = min */
export function simMinAt(clock: Pick<SimClock, 'min' | 'playAt'>, nowMs: number): number {
  if (!clock.playAt) return clock.min;
  const steps = Math.max(0, Math.floor((nowMs - clock.playAt) / AUTOPLAY_INTERVAL_MS));
  return Math.min(Math.max(clock.min, AUTOPLAY_LAST_MIN), clock.min + steps * AUTOPLAY_STEP_MIN);
}

/** 模擬日期＋模擬時間 → Date；沒有日期時用 base 那一天 */
export function simDateTime(date: string | null | undefined, min: number, base: Date): Date {
  const m = date ? /^(\d{4})-(\d{2})-(\d{2})$/.exec(date) : null;
  const d = m ? new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3])) : new Date(base.getFullYear(), base.getMonth(), base.getDate());
  d.setMinutes(Math.floor(min));
  return d;
}

/** Date → YYYY-MM-DD（當地時間） */
export function isoDate(d: Date): string {
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}
