// 壓力測試：模擬 N 台裝置開著成績頁，管理者每隔一段時間公布一項成績（TODO.md「運動會期間大家狂查成績」）。
// 由 scripts/load-test.sh 呼叫；只准打練習場（專案代碼結尾 -practice），不會動到正式資料。
//
// 每台裝置做的事和成績頁一樣（src/web/features/resultBoard/useResultsRefresh.ts）：
//   連 WebSocket → 讀一次已公布成績 → 收到「成績更新」推送就錯開 0～3 秒再讀 → 每 5 分鐘保險再讀
// 管理者：先建好幾個假的成績單位（3～6 年級 60M 決賽，班級 9xx、名字不寫），之後每一輪公布一項；
// 都公布過了就改其中一項的成績（一樣會推送給所有人）。結束時取消公布、清空這些假單位。
//
// 用法：node tests/load/load-test.mjs --base <網址> --project <xxx-practice> --token <管理者密碼>
//        [--devices 20] [--minutes 5] [--interval 30]

const args = Object.fromEntries(
  process.argv.slice(2).reduce((acc, a, i, all) => (a.startsWith('--') ? [...acc, [a.slice(2), all[i + 1]]] : acc), []),
);
const BASE = (args.base ?? '').replace(/\/$/, '');
const PROJECT = args.project ?? '';
const TOKEN = args.token ?? '';
const DEVICES = Number(args.devices ?? 20);
const MINUTES = Number(args.minutes ?? 5);
const INTERVAL_S = Number(args.interval ?? 30);
const SAFETY_REFRESH_MS = 5 * 60_000;
const JITTER_MS = 3_000;

if (!BASE || !TOKEN) throw new Error('需要 --base 與 --token');
if (!PROJECT.endsWith('-practice')) {
  console.error(`❌ 只能打練習場（專案代碼結尾 -practice），收到：${PROJECT || '（空白）'}`);
  process.exit(1);
}

const api = `${BASE}/api/projects/${encodeURIComponent(PROJECT)}`;
const auth = { Authorization: `Bearer ${TOKEN}`, 'Content-Type': 'application/json' };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

// ---- 統計 ----
const stats = { reads: 0, readErrors: 0, readMs: [], pushes: 0, wsOpen: 0, wsFailed: 0, wsDropped: 0, publishes: 0, publishErrors: 0, bytes: 0 };
const errorSamples = new Map();
const noteError = (what) => errorSamples.set(what, (errorSamples.get(what) ?? 0) + 1);

async function readResults() {
  const t0 = performance.now();
  try {
    const res = await fetch(`${api}/results`, { cache: 'no-store' });
    const text = await res.text();
    stats.readMs.push(performance.now() - t0);
    stats.bytes += text.length;
    if (!res.ok) {
      stats.readErrors++;
      noteError(`讀成績 HTTP ${res.status}`);
    } else stats.reads++;
  } catch (err) {
    stats.readErrors++;
    noteError(`讀成績 ${err.message}`);
  }
}

// ---- 一台裝置 ----
function startDevice(i, stopAt) {
  const wsUrl = `${api.replace(/^http/, 'ws')}/ws`;
  let timer = null;
  let pending = null;
  let ws;
  const connect = () =>
    new Promise((resolve) => {
      try {
        ws = new WebSocket(wsUrl);
      } catch (err) {
        stats.wsFailed++;
        noteError(`WebSocket ${err.message}`);
        return resolve();
      }
      ws.addEventListener('open', () => {
        stats.wsOpen++;
        resolve();
      });
      ws.addEventListener('error', () => {
        stats.wsFailed++;
        noteError('WebSocket 連線失敗');
        resolve();
      });
      ws.addEventListener('close', () => {
        if (Date.now() < stopAt) {
          stats.wsDropped++;
          noteError('WebSocket 中途斷線');
        }
      });
      ws.addEventListener('message', (ev) => {
        let msg;
        try {
          msg = JSON.parse(String(ev.data));
        } catch {
          return;
        }
        if (msg.type !== 'updated' || msg.kind !== 'results' || msg.draft) return;
        stats.pushes++;
        // 連續幾筆只讀一次（同 jittered）
        if (pending) return;
        pending = setTimeout(() => {
          pending = null;
          void readResults();
        }, Math.random() * JITTER_MS);
      });
    });
  return (async () => {
    await connect();
    await readResults();
    // 保險重讀：每台裝置的 5 分鐘起點不同
    await sleep(Math.random() * 1000);
    timer = setInterval(() => void readResults(), SAFETY_REFRESH_MS);
    return () => {
      clearInterval(timer);
      if (pending) clearTimeout(pending);
      try {
        ws?.close(1000, 'bye');
      } catch {
        /* 已關閉 */
      }
    };
  })();
}

// ---- 管理者 ----
const UNITS = [6, 5, 4, 3].flatMap((g) => ['男', '女'].map((s) => `${g}-60M-${s}-final`));
const fakeRows = (unitId, round) => {
  const grade = unitId[0];
  return Array.from({ length: 6 }, (_, k) => ({
    key: `${grade}9${k}-60M-${unitId.includes('男') ? '男' : '女'}-1`,
    classCode: `${grade}9${k}`,
    heat: 1,
    lane: k + 1,
    mark: (9 + k * 0.17 + round * 0.01).toFixed(2),
    status: '',
    place: null,
  }));
};

async function adminCall(method, path, body) {
  const res = await fetch(`${api}${path}`, { method, headers: auth, body: body === undefined ? undefined : JSON.stringify(body) });
  if (!res.ok) throw new Error(`${method} ${path} → HTTP ${res.status} ${(await res.text()).slice(0, 200)}`);
  return res;
}
const unitPath = (u) => `/results/${encodeURIComponent(u)}`;

async function publisherTick(round) {
  const u = UNITS[round % UNITS.length];
  try {
    if (round < UNITS.length) await adminCall('POST', `${unitPath(u)}/publish`, { published: true });
    else await adminCall('PUT', unitPath(u), { rows: fakeRows(u, round) });
    stats.publishes++;
  } catch (err) {
    stats.publishErrors++;
    noteError(`公布 ${err.message}`);
  }
}

async function setup() {
  // 這些假單位如果已經存在（上次中斷），先取消公布再覆寫
  for (const u of UNITS) {
    await adminCall('POST', `${unitPath(u)}/publish`, { published: false }).catch(() => {});
    await adminCall('PUT', unitPath(u), { rows: fakeRows(u, 0) });
  }
}

async function cleanup() {
  for (const u of UNITS) {
    await adminCall('POST', `${unitPath(u)}/publish`, { published: false }).catch((e) => noteError(`清理 ${e.message}`));
    await adminCall('PUT', unitPath(u), { rows: [] }).catch((e) => noteError(`清理 ${e.message}`));
  }
}

// ---- 主程式 ----
const pct = (arr, p) => {
  if (arr.length === 0) return 0;
  const s = [...arr].sort((a, b) => a - b);
  return Math.round(s[Math.min(s.length - 1, Math.floor((p / 100) * s.length))]);
};

console.log(`▶ 壓力測試：${DEVICES} 台裝置、${MINUTES} 分鐘、每 ${INTERVAL_S} 秒公布一項（${PROJECT}）`);
await setup();
console.log(`  建好 ${UNITS.length} 個假成績單位`);

const stopAt = Date.now() + MINUTES * 60_000;
// 裝置分 10 秒陸續連上（像大家陸續打開網頁）
const stops = [];
for (let i = 0; i < DEVICES; i++) {
  stops.push(startDevice(i, stopAt));
  await sleep(10_000 / DEVICES);
}
const stopFns = await Promise.all(stops);
console.log(`  裝置連上：${stats.wsOpen} / ${DEVICES}（失敗 ${stats.wsFailed}）`);

let round = 0;
const started = Date.now();
while (Date.now() < stopAt) {
  await publisherTick(round++);
  const elapsed = Math.round((Date.now() - started) / 1000);
  console.log(`  ${elapsed}s 第 ${round} 次公布｜讀成績 ${stats.reads} 次（錯誤 ${stats.readErrors}）｜中位 ${pct(stats.readMs, 50)}ms、最慢 5% ${pct(stats.readMs, 95)}ms`);
  await sleep(Math.min(INTERVAL_S * 1000, Math.max(0, stopAt - Date.now())));
}
// 等最後一次推送的讀取做完
await sleep(JITTER_MS + 2_000);
for (const stop of stopFns) stop();
await cleanup();

const result = {
  devices: DEVICES,
  minutes: MINUTES,
  publishes: stats.publishes,
  publishErrors: stats.publishErrors,
  reads: stats.reads,
  readErrors: stats.readErrors,
  readMsP50: pct(stats.readMs, 50),
  readMsP95: pct(stats.readMs, 95),
  readMsMax: pct(stats.readMs, 100),
  avgResponseKB: stats.reads ? Math.round(stats.bytes / stats.reads / 102.4) / 10 : 0,
  wsOpen: stats.wsOpen,
  wsFailed: stats.wsFailed,
  wsDropped: stats.wsDropped,
  pushesReceived: stats.pushes,
};
console.log('▶ 結果');
console.log(`  公布 ${result.publishes} 次（失敗 ${result.publishErrors}）`);
console.log(`  讀成績 ${result.reads} 次（失敗 ${result.readErrors}），回應時間 中位 ${result.readMsP50}ms／最慢 5% ${result.readMsP95}ms／最慢 ${result.readMsMax}ms，平均 ${result.avgResponseKB} KB`);
console.log(`  WebSocket：連上 ${result.wsOpen}、失敗 ${result.wsFailed}、中途斷線 ${result.wsDropped}；收到推送 ${result.pushesReceived} 則`);
if (errorSamples.size) {
  console.log('  錯誤：');
  for (const [k, n] of errorSamples) console.log(`    ${n} × ${k}`);
}
if (args.out) (await import('node:fs')).writeFileSync(args.out, JSON.stringify(result, null, 2));
