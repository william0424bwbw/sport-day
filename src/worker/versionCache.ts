// Worker 記憶體裡的暫存：版本號一樣就不重讀 D1（和 results.ts 的成績暫存同一個做法）。
// 每個 Worker 執行個體各一份。先讀版本號（1 列）再決定要不要讀資料；版本號和資料在同一次寫入裡更新，
// 所以讀到新版本號就一定讀得到新資料。暫存的內容是共用的：拿到後不要修改，要改就複製一份。

/** 放太久就重讀一次：萬一有人直接用 SQL 改資料、沒有更新版本號，最多這麼久就會恢復正確 */
const MAX_AGE_MS = 10 * 60_000;
const MAX_ENTRIES = 20;

interface Hit<T> {
  version: number;
  data: T;
  at: number;
}

export class VersionCache<T> {
  private readonly map = new Map<string, Hit<T>>();

  /** 版本一樣就用暫存，否則用 read 重讀 */
  async get(key: string, version: number, read: () => Promise<T>, keep: (data: T) => boolean = () => true): Promise<T> {
    const hit = this.map.get(key);
    if (hit && hit.version === version && Date.now() - hit.at < MAX_AGE_MS) return hit.data;
    const data = await read();
    if (!keep(data)) {
      this.map.delete(key);
      return data;
    }
    // 同時有兩個請求在讀：不要用比較舊的蓋掉新的
    const now = this.map.get(key);
    if (!now || now.version <= version) {
      if (!now && this.map.size >= MAX_ENTRIES) {
        const oldest = this.map.keys().next().value;
        if (oldest !== undefined) this.map.delete(oldest);
      }
      this.map.set(key, { version, data, at: Date.now() });
    }
    return data;
  }
}

/** 名單、抽籤的版本號（migration 0022 的 trigger 在每次變動時加 1；沒有 = 0）。讀 1 列。 */
export async function readDataVersion(db: D1Database, projectId: string, kind: 'roster' | 'draws'): Promise<number> {
  const row = await db.prepare('SELECT version FROM data_versions WHERE project_id = ?1 AND kind = ?2').bind(projectId, kind).first<{ version: number }>();
  return row?.version ?? 0;
}
