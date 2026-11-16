// 資料庫改版預演：把正式資料的 SQL 備份載入記憶體中的 SQLite，套用還沒套用的 migrations，
// 比對每張表改版前後的筆數。只讀備份檔，不會連線正式環境。
//   node scripts/lib/rehearse-migrations.mjs <備份.sql>
// 結束碼：0 = 沒有資料減少；1 = 有資料表筆數減少或 migration 失敗（deploy.sh 會停止部署）
// 有意刪除資料的 migration：設定環境變數 ALLOW_DATA_LOSS=1 才會放行
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';

const file = process.argv[2];
if (!file) {
  console.error('用法：node scripts/lib/rehearse-migrations.mjs <備份.sql>');
  process.exit(2);
}

const db = new DatabaseSync(':memory:');
db.exec(readFileSync(file, 'utf8'));

const tables = () =>
  db.prepare("SELECT name FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite_%' AND name NOT IN ('d1_migrations', '_cf_KV', '_cf_METADATA')")
    .all().map((r) => r.name);
const counts = () => Object.fromEntries(tables().map((t) => [t, db.prepare(`SELECT COUNT(*) AS n FROM "${t}"`).get().n]));

const applied = new Set(db.prepare('SELECT name FROM d1_migrations').all().map((r) => r.name));
const pending = readdirSync('migrations').filter((f) => f.endsWith('.sql') && !applied.has(f)).sort();

if (!pending.length) {
  console.log('  沒有新的資料庫改版（migrations），不需要預演');
  process.exit(0);
}

const before = counts();
console.log(`  預演 ${pending.length} 個資料庫改版：${pending.join('、')}`);
for (const name of pending) {
  try {
    db.exec('BEGIN');
    db.exec(readFileSync(join('migrations', name), 'utf8'));
    db.prepare('INSERT INTO d1_migrations (name) VALUES (?)').run(name);
    db.exec('COMMIT');
  } catch (err) {
    console.error(`  ❌ ${name} 在正式資料上執行失敗：${err.message}`);
    process.exit(1);
  }
}
const after = counts();

const fk = db.prepare('PRAGMA foreign_key_check').all();
const integrity = db.prepare('PRAGMA integrity_check').get();

let lost = 0;
for (const t of new Set([...Object.keys(before), ...Object.keys(after)])) {
  const b = before[t];
  const a = after[t];
  const mark = a === undefined ? '（資料表被刪除）' : b === undefined ? '（新資料表）' : a < b ? '（減少）' : '';
  if (b !== undefined && (a === undefined || a < b)) lost++;
  console.log(`    ${t.padEnd(20)} ${String(b ?? '—').padStart(5)} → ${String(a ?? '—').padStart(5)} ${mark}`);
}
if (fk.length) console.log(`  ⚠ 外鍵檢查有 ${fk.length} 筆問題`);
if (Object.values(integrity)[0] !== 'ok') {
  console.error('  ❌ 資料庫完整性檢查失敗');
  process.exit(1);
}
if (lost && process.env.ALLOW_DATA_LOSS !== '1') {
  console.error('  ❌ 改版後有資料表筆數減少，已停止。若確定要刪除資料，設定 ALLOW_DATA_LOSS=1 再執行');
  process.exit(1);
}
console.log('  ✔ 預演成功，改版後沒有資料減少');
