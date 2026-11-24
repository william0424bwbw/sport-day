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
  const mark = displayMark(item, record.mark) || record.mark;
  return `大會紀錄：${mark}${record.holder ? `（${record.holder}）` : ''}`;
}

export const RECORD_LABELS: Record<RecordResult, string> = { break: '破大會紀錄', equal: '平大會紀錄' };
