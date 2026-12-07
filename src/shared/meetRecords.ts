// P10 大會紀錄：一個項目（年級×項目×性別）一筆，管理者自己輸入（settings.meetRecords）。
// 登錄成績時判斷破紀錄（比紀錄好）或平紀錄（一樣），成績公告、頒獎名單標出來；成績記錄表最下面印「大會紀錄：○○」。
// 只標「破大會紀錄」「平大會紀錄」，不寫獎勵（2026-11-24 使用者決定：寫點券看起來不好）。
import { z } from 'zod';
import { displayMark, itemKind, parseMark } from './results';
import type { ResultRow } from './resultTypes';
import type { ProjectSettings } from './types';

export interface MeetRecord {
  /** 紀錄成績（照成績的寫法，例如 9.8、3.25、1:05.3） */
  mark: string;
  /** 紀錄保持人（例如 601 王小明 112 學年度；可以不填） */
  holder?: string;
}

export type MeetRecords = Record<string, MeetRecord>;

/** 破紀錄：比紀錄好；平紀錄：一樣 */
export type RecordResult = 'break' | 'equal';

export const MEET_RECORD_MARK_MAX = 20;
export const MEET_RECORD_HOLDER_MAX = 40;
export const MEET_RECORDS_MAX = 300;

/** 一筆紀錄的 key：年級-項目-性別（大隊接力的性別是「全」） */
export const meetRecordKey = (def: { grade: number; item: string; gender: string }) => `${def.grade}-${def.item}-${def.gender}`;

export const meetRecordsSchema = z
  .record(
    z.string().min(1).max(60),
    z.looseObject({
      mark: z.string().trim().min(1, { message: '大會紀錄的成績不能空白' }).max(MEET_RECORD_MARK_MAX),
      holder: z.string().trim().max(MEET_RECORD_HOLDER_MAX, { message: `紀錄保持人最多 ${MEET_RECORD_HOLDER_MAX} 個字` }).optional(),
    }),
  )
  .refine((r) => Object.keys(r).length <= MEET_RECORDS_MAX, { message: `大會紀錄最多 ${MEET_RECORDS_MAX} 筆` });

/** 設定裡的大會紀錄（格式不對的略過） */
export function meetRecordsOf(settings: ProjectSettings | undefined): MeetRecords {
  const raw = settings?.meetRecords;
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return {};
  const out: MeetRecords = {};
  for (const [k, v] of Object.entries(raw as Record<string, unknown>)) {
    const r = v as Partial<MeetRecord> | null;
    if (r && typeof r.mark === 'string' && r.mark.trim()) {
      out[k] = { mark: r.mark.trim(), ...(typeof r.holder === 'string' && r.holder.trim() ? { holder: r.holder.trim() } : {}) };
    }
  }
  return out;
}

/** 紀錄成績看得懂嗎（不合格式 = 錯誤訊息） */
export function meetRecordMarkError(item: string, mark: string): string | null {
  if (!mark.trim()) return null;
  return typeof parseMark(item, mark) === 'number' ? null : '成績格式看不懂，請照成績記錄表的寫法（例如 9.8、3.25、1:05.3）';
}

/** 一個成績和紀錄比：破紀錄、平紀錄或都不是（成績或紀錄看不懂 = null） */
export function compareToRecord(item: string, mark: string, record: MeetRecord | null | undefined): RecordResult | null {
  if (!record) return null;
  const v = parseMark(item, mark);
  const r = parseMark(item, record.mark);
  if (typeof v !== 'number' || typeof r !== 'number') return null;
  if (v === r) return 'equal';
  const better = itemKind(item) === 'track' ? v < r : v > r;
  return better ? 'break' : null;
}

/** 一個單位裡破紀錄、平紀錄的列（有狀態，例如棄權、犯規的不算） */
export function recordResults(item: string, rows: readonly Pick<ResultRow, 'key' | 'mark' | 'status'>[], record: MeetRecord | null | undefined): Record<string, RecordResult> {
  const out: Record<string, RecordResult> = {};
  if (!record) return out;
  for (const r of rows) {
    if (r.status) continue;
    const c = compareToRecord(item, r.mark, record);
    if (c) out[r.key] = c;
  }
  return out;
}

/** 成績記錄表最下面的一行：大會紀錄：9.8 秒（601 王小明 112 學年度）；沒有紀錄 = null */
export function meetRecordLine(item: string, record: MeetRecord | null | undefined): string | null {
  if (!record) return null;
  return `大會紀錄：${markWithUnit(item, record.mark)}${record.holder ? `（${record.holder}）` : ''}`;
}

/**
 * 成績加單位（12/7 使用者：只有數字看不懂，每個地方都要有單位）：
 * 田賽「3.25 公尺」、徑賽「8.95 秒」、一分鐘以上「1 分 00.64 秒」；看不懂的原樣。
 */
export function markWithUnit(item: string, mark: string): string {
  const v = parseMark(item, mark);
  if (typeof v !== 'number') return mark.trim();
  if (itemKind(item) === 'field') return `${displayMark(item, mark)} 公尺`;
  if (v < 60) return `${displayMark(item, mark)} 秒`;
  const min = Math.floor(v / 60);
  const sec = Math.round((v - min * 60) * 100) / 100;
  return `${min} 分 ${sec.toFixed(2).padStart(5, '0')} 秒`;
}

export const RECORD_LABELS: Record<RecordResult, string> = { break: '破大會紀錄', equal: '平大會紀錄' };

// ---- 接近紀錄、激戰（2026-11-29 使用者要求：主持人炒熱氣氛用；系統自動判斷） ----

/** 逼近（差 tight% 以內）、接近（差 near% 以內）；比紀錄差，但很近 */
export type NearLevel = 'tight' | 'near';

/** 接近紀錄的標準（百分比；settings.recordNear，可以在大會紀錄設定改） */
export interface RecordNearConfig {
  tight: number;
  near: number;
}

export const DEFAULT_RECORD_NEAR: RecordNearConfig = { tight: 1, near: 3 };

export const recordNearSchema = z
  .object({ tight: z.number().min(0.1).max(20), near: z.number().min(0.1).max(30) })
  .refine((v) => v.tight <= v.near, { message: '「逼近」要比「接近」小' });

export function recordNearOf(settings: ProjectSettings | undefined): RecordNearConfig {
  const parsed = recordNearSchema.safeParse(settings?.recordNear);
  return parsed.success ? parsed.data : DEFAULT_RECORD_NEAR;
}

/** 激戰：相鄰名次的差距在這以內（徑賽：秒；田賽：公尺） */
export const CLOSE_RACE = { track: 0.1, field: 0.05 } as const;

/** 比紀錄差、但在 tight%／near% 以內；破、平紀錄或看不懂 = null */
export function nearRecord(item: string, mark: string, record: MeetRecord | null | undefined, cfg: RecordNearConfig = DEFAULT_RECORD_NEAR): NearLevel | null {
  if (!record) return null;
  const v = parseMark(item, mark);
  const r = parseMark(item, record.mark);
  if (typeof v !== 'number' || typeof r !== 'number' || r <= 0) return null;
  const gap = itemKind(item) === 'track' ? (v - r) / r : (r - v) / r;
  if (gap <= 0) return null;
  // 浮點數誤差：8.585 對 8.5 剛好 1% 也算
  const pct = Math.round(gap * 100 * 1e6) / 1e6;
  if (pct <= cfg.tight) return 'tight';
  if (pct <= cfg.near) return 'near';
  return null;
}

/** 激戰：有名次、有成績的列依名次排，和前一名或後一名差距很小的（同分也算） */
export function closeRaceKeys(item: string, rows: readonly { key: string; mark: string; place: number | null }[]): Set<string> {
  const limit = CLOSE_RACE[itemKind(item)];
  const list = rows
    .map((r) => ({ key: r.key, place: r.place, v: parseMark(item, r.mark) }))
    .filter((r): r is { key: string; place: number; v: number } => r.place !== null && typeof r.v === 'number')
    .sort((a, b) => a.place - b.place);
  const out = new Set<string>();
  for (let i = 1; i < list.length; i++) {
    if (Math.abs(list[i].v - list[i - 1].v) <= limit + 1e-9) {
      out.add(list[i].key);
      out.add(list[i - 1].key);
    }
  }
  return out;
}

export const NEAR_LABELS: Record<NearLevel, string> = { tight: '逼近紀錄', near: '接近紀錄' };
export const CLOSE_LABEL = '激戰';
