// 練習場：正式專案的副本（<正式代碼>-practice），讓管理者、紀錄組演練整個流程，不會動到正式資料。
// 只能由正式專案複製到練習場（POST /api/projects/:id/practice），沒有反方向。

export const PRACTICE_SUFFIX = '-practice';
/** 專案代碼格式（與 Worker 的 ID_RE 相同） */
const ID_RE = /^[A-Za-z0-9_-]{1,64}$/;

/** 是不是練習場的專案代碼 */
export function isPracticeId(id: string): boolean {
  return id.endsWith(PRACTICE_SUFFIX) && id.length > PRACTICE_SUFFIX.length;
}

/** 正式專案對應的練習場代碼；本身就是練習場或加上字尾後太長時回傳 null */
export function practiceIdOf(officialId: string): string | null {
  if (!ID_RE.test(officialId) || isPracticeId(officialId)) return null;
  const id = `${officialId}${PRACTICE_SUFFIX}`;
  return ID_RE.test(id) ? id : null;
}

/** 練習場對應的正式專案代碼；不是練習場時回傳原本的代碼 */
export function officialIdOf(id: string): string {
  return isPracticeId(id) ? id.slice(0, -PRACTICE_SUFFIX.length) : id;
}
