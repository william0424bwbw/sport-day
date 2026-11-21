// 資料完整性檢查（只讀，不寫入）：讀 D1 的 view v_integrity_issues（migrations/0002），
// 找出指到已刪除比賽日、場地的賽程，給後台「賽前檢查清單」顯示。
// 賽程沒選比賽日（day_id 是 NULL）不算：寫入規則允許，前端的檢查清單另外會列出來。
import type { IntegrityIssue } from '../shared/types.ts';

/** 最多回傳幾筆（正常資料是 0 筆；壞掉時列出前幾筆就夠修了） */
export const MAX_INTEGRITY_ISSUES = 200;

interface IssueRow {
  event_id: string;
  title: string | null;
  issue: string;
  ref: string;
}

const KIND: Record<string, IntegrityIssue['kind']> = { day_not_found: 'missing_day', venue_not_found: 'missing_venue' };

export async function readIntegrityIssues(db: D1Database, projectId: string): Promise<IntegrityIssue[]> {
  const { results } = await db
    .prepare(
      `SELECT event_id, title, issue, ref FROM v_integrity_issues
        WHERE project_id = ?1 AND ref IS NOT NULL
        ORDER BY issue, event_id LIMIT ${MAX_INTEGRITY_ISSUES}`,
    )
    .bind(projectId)
    .all<IssueRow>();
  return results.flatMap((r) => {
    const kind = KIND[r.issue];
    return kind ? [{ kind, eventId: r.event_id, eventTitle: r.title, missingId: r.ref }] : [];
  });
}
