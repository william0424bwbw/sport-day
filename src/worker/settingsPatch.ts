// P6：各組改自己頁面上的設定（PATCH /api/projects/:id/settings；例如抽籤分組的大隊接力、每組幾道）。
// 只改設定裡指定的欄位，其他設定與賽程不動；整份存檔（PUT）仍然只有管理者能做。
// 讀出 → 合併 → 檢查 → 寫回時比對版本號（同時有人存檔就重讀再合併，最多 3 次），版本號往前跳，其他裝置會收到更新。
// 寫入列數：projects 1 列。
import { describeIssues, projectSettingsSchema } from '../shared/schema.ts';

export type SettingsPatchResult =
  | { ok: true; updatedAt: number; settings: Record<string, unknown> }
  | { ok: false; status: number; error: string; message: string };

/** settings.contact 存在獨立欄位，不能用這個方式改 */
const OWN_COLUMN_KEYS = new Set(['contact']);

export async function patchSettings(db: D1Database, projectId: string, patch: Record<string, unknown>): Promise<SettingsPatchResult> {
  if (Object.keys(patch).some((k) => OWN_COLUMN_KEYS.has(k))) {
    return { ok: false, status: 400, error: 'invalid_payload', message: '這個設定不能用這個方式修改' };
  }
  for (let attempt = 0; attempt < 3; attempt++) {
    const row = await db
      .prepare('SELECT updated_at, settings_extra FROM projects WHERE id = ?1')
      .bind(projectId)
      .first<{ updated_at: number; settings_extra: string | null }>();
    if (!row) return { ok: false, status: 404, error: 'not_found', message: '雲端還沒有這個運動會的資料' };
    let current: Record<string, unknown> = {};
    try {
      const parsed: unknown = row.settings_extra ? JSON.parse(row.settings_extra) : {};
      if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) current = parsed as Record<string, unknown>;
    } catch {
      current = {};
    }
    const next: Record<string, unknown> = { ...current };
    for (const [k, v] of Object.entries(patch)) {
      if (v === null || v === undefined) delete next[k];
      else next[k] = v;
    }
    const checked = projectSettingsSchema.safeParse(next);
    if (!checked.success) {
      return { ok: false, status: 400, error: 'invalid_payload', message: describeIssues(checked.error, next) };
    }
    const updatedAt = Math.max(Date.now(), row.updated_at + 1);
    const text = Object.keys(next).length ? JSON.stringify(next) : null;
    const res = await db
      .prepare('UPDATE projects SET settings_extra = ?2, updated_at = ?3 WHERE id = ?1 AND updated_at = ?4')
      .bind(projectId, text, updatedAt, row.updated_at)
      .run();
    if ((res.meta.changes ?? 0) > 0) return { ok: true, updatedAt, settings: next };
  }
  return { ok: false, status: 409, error: 'conflict', message: '剛好有其他人在存檔，請再按一次' };
}
