// 用「寫入時的 schema」檢查備份的專案資料：收緊規則前先確認現有資料都過得了，部署前也會跑一次。
// 用法（由 scripts/check-schema.sh 打包後執行）：node check-schema.mjs <備份 JSON>...
//   專案 JSON（sport-day-<時間>-<專案>.json）用 projectDataSchema 檢查；名單（-roster.json）逐筆用 rosterEntrySchema 檢查；
//   抽籤、成績的備份格式和寫入格式不同，略過（它們的寫入 schema 本來就逐筆檢查）。
// 有任何一筆不合就以結束碼 1 結束，並列出是哪個檔案、哪一筆、哪裡不合。
import { readFileSync } from 'node:fs';
import { describeIssues, projectDataSchema } from '../../src/shared/schema.ts';
import { rosterEntrySchema } from '../../src/worker/roster.ts';

let failed = 0;
let checked = 0;

for (const file of process.argv.slice(2)) {
  const name = file.replace(/^.*[\\/]/, '');
  if (/-(draws|results)\.json$/.test(name)) continue;
  let data: unknown;
  try {
    data = JSON.parse(readFileSync(file, 'utf8'));
  } catch (err) {
    console.log(`✗ ${name}：不是正確的 JSON（${(err as Error).message}）`);
    failed++;
    continue;
  }
  checked++;
  if (name.endsWith('-roster.json')) {
    const entries = (data as { entries?: unknown[] }).entries ?? [];
    const bad = entries
      .map((e, i) => [i, rosterEntrySchema.safeParse(e)] as const)
      .filter(([, r]) => !r.success);
    if (bad.length) {
      failed++;
      console.log(`✗ ${name}：${bad.length} 筆名單不合`);
      for (const [i, r] of bad.slice(0, 10)) if (!r.success) console.log(`    entries.${i}：${describeIssues(r.error)}`);
    } else console.log(`✓ ${name}（${entries.length} 筆名單）`);
    continue;
  }
  const r = projectDataSchema.safeParse(data);
  if (r.success) {
    console.log(`✓ ${name}（${r.data.events.length} 項賽程、${r.data.venues.length} 個場地、${r.data.dates.length} 個比賽日）`);
  } else {
    failed++;
    console.log(`✗ ${name}：`);
    for (const issue of r.error.issues.slice(0, 20)) {
      console.log(`    ${issue.path.join('.') || '(整份)'}：${issue.message}`);
    }
    if (r.error.issues.length > 20) console.log(`    …另外還有 ${r.error.issues.length - 20} 個`);
  }
}

if (checked === 0) {
  console.log('沒有可以檢查的檔案');
  process.exit(1);
}
if (failed) {
  console.log(`\n${failed} 個檔案不符合寫入規則：先修正資料，或放寬 src/shared/schema.ts 的規則`);
  process.exit(1);
}
console.log(`\n全部 ${checked} 個檔案都符合寫入規則`);
