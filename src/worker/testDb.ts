// 測試用：Node 內建的 SQLite 套用全部 migrations，包成最小的 D1 介面（Worker 模組的單元測試共用；不會打包進 Worker）
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';

export type D1 = D1Database;
type Param = string | number | null;

/** 最小的 D1 介面（prepare／bind／all／first／run／batch），batch 是單一交易 */
export function d1(sqlite: DatabaseSync): D1 {
  // D1 用 ?1、?2…；node:sqlite 依位置綁定時會跳過有編號的參數，改成具名參數 $p1、$p2…
  const run = (sql: string, params: Param[]) => {
    const stmt = sqlite.prepare(sql.replace(/\?(\d+)/g, '$$p$1'));
    const used = new Set([...sql.matchAll(/\?(\d+)/g)].map((m) => `p${m[1]}`));
    const named = Object.fromEntries(params.map((v, i) => [`p${i + 1}`, v]).filter(([k]) => used.has(k as string)));
    if (/^\s*SELECT/i.test(sql)) return { results: stmt.all(named), meta: { changes: 0, rows_written: 0 } };
    const { changes } = stmt.run(named);
    return { results: [], meta: { changes: Number(changes), rows_written: Number(changes) } };
  };
  const statement = (sql: string, params: Param[] = []) => ({
    sql,
    params,
    bind: (...p: Param[]) => statement(sql, p),
    all: async () => run(sql, params),
    first: async () => (run(sql, params).results[0] as unknown) ?? null,
    run: async () => run(sql, params),
  });
  type Statement = ReturnType<typeof statement>;
  return {
    prepare: (sql: string) => statement(sql),
    batch: async (list: Statement[]) => {
      sqlite.exec('BEGIN');
      try {
        const out = list.map((s) => run(s.sql, s.params));
        sqlite.exec('COMMIT');
        return out;
      } catch (err) {
        sqlite.exec('ROLLBACK');
        throw err;
      }
    },
  } as unknown as D1;
}

export function migratedDb(): DatabaseSync {
  const sqlite = new DatabaseSync(':memory:');
  const dir = join(process.cwd(), 'migrations');
  for (const f of readdirSync(dir).filter((n) => n.endsWith('.sql')).sort()) sqlite.exec(readFileSync(join(dir, f), 'utf8'));
  return sqlite;
}
