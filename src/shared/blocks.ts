// 積木：受眾、裁判職務、常用器材。
// 管理者可以在「設定 → 積木管理」新增、改名、刪除、排序，存在 settings（沒有設定過時用預設值）。
// 每筆賽程的受眾存在 event.audienceIds（陣列，可多選）：
//   - 空陣列 = 沒有指定，所有年級都看得到
//   - 含「全校」= 所有年級都看得到
//   - 沒有這個欄位（舊資料、還沒自動勾選過）= 依標題關鍵字判斷（舊規則）
import { EQUIPMENT_PRESETS, GRADE_BLOCKS, CHECK_IN_COPY_PRESETS, REFEREE_ROLE_PRESETS, STUDENT_ROLE_PRESETS } from './constants';
import type { ProjectSettings, ScheduleEvent } from './types';

export interface Audience {
  id: string;
  label: string;
}

/** 「全校」受眾的 id：選了它的賽程，每個年級都看得到 */
export const ALL_AUDIENCE_ID = '全校';

export const DEFAULT_AUDIENCES: Audience[] = GRADE_BLOCKS.map((g) => ({ id: g.id, label: g.label }));

const isStringList = (v: unknown): v is string[] => Array.isArray(v) && v.every((x) => typeof x === 'string');

/** 受眾積木（依管理者設定的順序） */
export function audiencesOf(settings: ProjectSettings | undefined): Audience[] {
  const list = settings?.audiences;
  if (!Array.isArray(list)) return DEFAULT_AUDIENCES;
  return list.filter((a): a is Audience =>
    Boolean(a) && typeof (a as Audience).id === 'string' && typeof (a as Audience).label === 'string');
}

/** 裁判職務積木 */
export function refereeRolesOf(settings: ProjectSettings | undefined): string[] {
  return isStringList(settings?.refereeRoles) ? settings.refereeRoles : [...REFEREE_ROLE_PRESETS];
}

/** 檢錄名單要給誰的積木 */
export function checkInCopyBlocksOf(settings: ProjectSettings | undefined): string[] {
  return isStringList(settings?.checkInCopyBlocks) ? settings.checkInCopyBlocks : [...CHECK_IN_COPY_PRESETS];
}

/** 公差職務積木 */
export function studentRolesOf(settings: ProjectSettings | undefined): string[] {
  return isStringList(settings?.studentRoles) ? settings.studentRoles : [...STUDENT_ROLE_PRESETS];
}

/** 常用器材積木 */
export function equipmentPresetsOf(settings: ProjectSettings | undefined): string[] {
  return isStringList(settings?.equipmentPresets) ? settings.equipmentPresets : [...EQUIPMENT_PRESETS];
}

/** 賽程有沒有設定過受眾（自動勾選或手動） */
export const hasAudience = (ev: ScheduleEvent): ev is ScheduleEvent & { audienceIds: string[] } => isStringList(ev.audienceIds);

// ---- 依標題自動判斷受眾（只在「自動勾選」時使用一次，之後以管理者勾選的為準） ----

const DIGITS = '一二三四五六';
const GRADE_OF: Record<string, string> = Object.fromEntries([...DIGITS].map((d) => [d, `${d}年級`]));
/** 全校活動：開幕、閉幕、預演、頒獎典禮、親師 */
const ALL_SCHOOL_RE = /開幕|閉幕|預演|典禮|親師/;
/** 「五、六年級」「二、三年級」「三~六年級」「一至三年級」 */
const GRADE_LIST_RE = new RegExp(`([${DIGITS}](?:\\s*[、,，~～至到\\-]\\s*[${DIGITS}])*)\\s*年級`, 'g');
const BAND: Record<string, string[]> = { 低: ['一', '二'], 中: ['三', '四'], 高: ['五', '六'] };

/** 依標題（不看道次備註）判斷受眾 id；判斷不出來時回傳空陣列（= 所有年級都看得到） */
export function guessAudienceIds(title: string): string[] {
  const text = title || '';
  if (ALL_SCHOOL_RE.test(text)) return [ALL_AUDIENCE_ID];
  const ids = new Set<string>();
  for (const m of text.matchAll(GRADE_LIST_RE)) {
    const parts = m[1].replace(/\s/g, '');
    // 範圍：三~六
    const range = /^([一二三四五六])[~～至到-]([一二三四五六])$/.exec(parts);
    if (range) {
      const [a, b] = [DIGITS.indexOf(range[1]), DIGITS.indexOf(range[2])].sort((x, y) => x - y);
      for (let i = a; i <= b; i++) ids.add(GRADE_OF[DIGITS[i]]);
      continue;
    }
    for (const ch of parts) if (GRADE_OF[ch]) ids.add(GRADE_OF[ch]);
  }
  for (const [band, list] of Object.entries(BAND)) {
    if (text.includes(`${band}年級`)) for (const d of list) ids.add(GRADE_OF[d]);
  }
  if (text.includes('特教')) ids.add('特教');
  // 依預設受眾的順序排列
  return DEFAULT_AUDIENCES.map((a) => a.id).filter((id) => ids.has(id));
}

// ---- 篩選與顯示 ----

/** 賽程是否給某個受眾看（只用在已設定 audienceIds 的賽程） */
export function audienceMatches(audienceIds: string[], audienceId: string): boolean {
  if (audienceIds.length === 0) return true;
  if (audienceIds.includes(audienceId)) return true;
  return audienceId !== ALL_AUDIENCE_ID && audienceIds.includes(ALL_AUDIENCE_ID);
}

/**
 * 受眾顯示文字：依積木順序，連續 3 個以上的「X年級」合併成「三～六年級」，2 個寫成「五、六年級」。
 * 例：['三年級','四年級','五年級','六年級'] → 「三～六年級」；['一年級','四年級'] → 「一、四年級」
 */
export function formatAudiences(audienceIds: string[] | undefined, audiences: Audience[]): string {
  if (!audienceIds?.length) return '';
  const chosen = audiences.filter((a) => audienceIds.includes(a.id));
  // 積木裡已刪除的受眾不顯示
  const parts: string[] = [];
  let run: string[] = [];
  const flush = () => {
    if (run.length >= 3) parts.push(`${run[0]}～${run[run.length - 1]}年級`);
    else if (run.length === 2) parts.push(`${run[0]}、${run[1]}年級`);
    else if (run.length === 1) parts.push(`${run[0]}年級`);
    run = [];
  };
  let prevIndex = -2;
  for (const a of chosen) {
    const m = /^([一二三四五六])年級$/.exec(a.label);
    const idx = audiences.indexOf(a);
    if (m && (run.length === 0 || idx === prevIndex + 1)) {
      run.push(m[1]);
    } else {
      flush();
      if (m) run.push(m[1]);
      else parts.push(a.label);
    }
    prevIndex = idx;
  }
  flush();
  return parts.join('、');
}
