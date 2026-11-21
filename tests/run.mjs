// 測試主程式：建立獨立的本機 D1 → 套用 migrations → 啟動 wrangler dev → 跑測試 → 關閉
// 用法：node tests/run.mjs [--snapshot <正式資料.json>]
// 需要先 npm run build（Worker 會提供 dist/ 靜態檔）。端對端測試改由 Playwright（tests/e2e）執行。
import { spawn, spawnSync } from 'node:child_process';
import { rmSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { runApiTests, runRealtimeTests } from './api.test.mjs';
import { sleep } from './lib.mjs';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const args = process.argv.slice(2);
const snapshotFile = args.includes('--snapshot') ? args[args.indexOf('--snapshot') + 1] : null;

const PORT = 8799;
const BASE = `http://localhost:${PORT}`;
const TOKEN = 'test-admin-token';
const PERSIST = join(root, '.wrangler', 'test-state');
const isWin = process.platform === 'win32';
const env = { ...process.env, WRANGLER_SEND_METRICS: 'false', CI: process.env.CI || 'true' };
const wranglerBin = join(root, 'node_modules', 'wrangler', 'bin', 'wrangler.js');

function wrangler(argv) {
  const r = spawnSync(process.execPath, [wranglerBin, ...argv], { cwd: root, env, encoding: 'utf8' });
  if (r.status !== 0) {
    console.error(r.stdout, r.stderr);
    throw new Error(`wrangler ${argv.join(' ')} 失敗`);
  }
  return r.stdout;
}

function killTree(child) {
  if (!child || child.exitCode !== null) return;
  if (isWin) spawnSync('taskkill', ['/PID', String(child.pid), '/T', '/F'], { stdio: 'ignore' });
  else { try { process.kill(-child.pid, 'SIGTERM'); } catch { child.kill('SIGTERM'); } }
}

let dev;
let failed = 0;
try {
  console.log('▶ 準備獨立的本機測試資料庫');
  rmSync(PERSIST, { recursive: true, force: true });
  wrangler(['d1', 'migrations', 'apply', 'sport-day-db', '--local', '--persist-to', PERSIST]);
  // 模擬「啟用版本紀錄之前就有的資料」（給版本紀錄 initial 測試用）
  wrangler(['d1', 'execute', 'sport-day-db', '--local', '--persist-to', PERSIST, '--command',
    "INSERT INTO projects (id, updated_at) VALUES ('t-legacy', 1000); " +
    "INSERT INTO venues (project_id, id, sort_order, name) VALUES ('t-legacy', 'v-old', 0, '啟用前的場地');"]);
  // 模擬「賽程指到已刪除的比賽日、場地」（給資料完整性檢查測試用；寫入規則擋得下，只能直接寫進資料庫）。
  // 資料庫本身的規則（trigger）擋下時，API 測試會略過這一項
  try {
    wrangler(['d1', 'execute', 'sport-day-db', '--local', '--persist-to', PERSIST, '--command',
      "INSERT INTO projects (id, updated_at) VALUES ('t-integrity', 1000); " +
      "INSERT INTO events (project_id, id, sort_order, day_id, title) VALUES ('t-integrity', 'ev-x', 0, 'gone-day', '壞掉的賽程'); " +
      "INSERT INTO event_venues (project_id, event_id, sort_order, venue_id) VALUES ('t-integrity', 'ev-x', 0, 'gone-venue');"]);
  } catch {
    console.log('  （資料庫規則擋下了壞資料，略過資料完整性檢查的壞資料測試）');
  }

  console.log('▶ 啟動 wrangler dev');
  dev = spawn(process.execPath, [wranglerBin, 'dev', '--port', String(PORT), '--persist-to', PERSIST,
    '--var', `ADMIN_TOKEN:${TOKEN}`, '--show-interactive-dev-session=false'],
  { cwd: root, env, stdio: ['ignore', 'pipe', 'pipe'], detached: !isWin });
  let log = '';
  dev.stdout.on('data', d => { log += d; });
  dev.stderr.on('data', d => { log += d; });

  let ready = false;
  for (let i = 0; i < 120 && !ready; i++) {
    try { ready = (await fetch(`${BASE}/api/health`)).ok; } catch { await sleep(500); }
  }
  if (!ready) {
    console.error(log);
    throw new Error('wrangler dev 沒有啟動');
  }
  console.log(`  ✔ ${BASE}\n`);

  failed += await runApiTests({ base: BASE, token: TOKEN, snapshotFile });
  failed += await runRealtimeTests({ base: BASE, token: TOKEN });
} catch (err) {
  console.error('❌', err.message);
  failed += 1;
} finally {
  killTree(dev);
}

console.log(failed ? `❌ 共 ${failed} 項失敗` : '🎉 全部測試通過');
process.exit(failed ? 1 : 0);
