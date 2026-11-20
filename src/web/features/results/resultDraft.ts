// 成績輸入的草稿（N3）：輸入中的成績每次變更就存在這台裝置（localStorage），
// 不小心關掉頁面、當機、或存檔失敗時，重新打開這個項目可以接續。存檔成功後清掉。
import { DEFAULT_QUALIFY_N, type ResultRow } from '@shared/resultTypes';
import { readJSON, STORAGE_PREFIX, writeJSON, writeString } from '../../services/storage';

export interface ResultDraft {
  rows: ResultRow[];
  qualifyN: number;
  /** 開始輸入時看到的雲端版本（updatedAt；null = 雲端還沒有這個單位） */
  baseVersion: number | null;
  /** 最後一次變更的時間（毫秒） */
  savedAt: number;
}

const draftKey = (projectId: string, unitId: string) => `${STORAGE_PREFIX}resultDraft:${projectId}:${unitId}`;

/** 讀草稿；沒有或格式不對 = null（storage.ts 的讀寫都有 try/catch） */
export function readResultDraft(projectId: string, unitId: string): ResultDraft | null {
  const d = readJSON<ResultDraft>(draftKey(projectId, unitId));
  if (!d || !Array.isArray(d.rows) || typeof d.savedAt !== 'number') return null;
  return {
    rows: d.rows,
    qualifyN: typeof d.qualifyN === 'number' ? d.qualifyN : DEFAULT_QUALIFY_N,
    baseVersion: typeof d.baseVersion === 'number' ? d.baseVersion : null,
    savedAt: d.savedAt,
  };
}

export function writeResultDraft(projectId: string, unitId: string, draft: ResultDraft): void {
  writeJSON(draftKey(projectId, unitId), draft);
}

export function clearResultDraft(projectId: string, unitId: string): void {
  writeString(draftKey(projectId, unitId), null);
}

/** 草稿時間的顯示：今天只寫時:分，其他日子加上月/日 */
export function draftTimeText(ms: number, now = Date.now()): string {
  const d = new Date(ms);
  const hm = `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
  return new Date(now).toDateString() === d.toDateString() ? hm : `${d.getMonth() + 1}/${d.getDate()} ${hm}`;
}
