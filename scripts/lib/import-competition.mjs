// 把備份的名單／抽籤／成績寫回一個專案（透過 Worker API，管理者權限）。由 scripts/import-competition.sh 呼叫。
//   node scripts/lib/import-competition.mjs <專案> <roster|draws|results> <備份.json> [--dry-run]
// 需要環境變數 WORKER_URL、ADMIN_TOKEN。--dry-run 只讀目前資料、列出會改什麼，不寫入。
// 輸出只有筆數，不印姓名。
//
// 還原方式（都只用現有 API，內容和備份不同的部分才寫入，省 D1 寫入額度）：
//   roster   PUT /roster（依班級整份取代）：班級 = 備份裡的班級 ∪ 目前有的班級，備份沒有的班級會被清空
//   draws    PUT /draws（依年級整份取代）：每個有差異的年級一次
//   results  每個有差異的單位 PUT /results/:unitId（rows、qualifyN、ruleId），再依備份的狀態 POST /publish、
//            決賽道次的公布狀態 POST /lanes（公布時間會是還原的時間）
//            目前有、備份沒有的單位：API 不能刪除單位，改成「清空成績、改回未公布」
//            照片不會被還原或刪除（API 只能新增照片，id 會不同）；見 docs/data-safety.md
import { content, contentHash, describe, readJsonFile, validate } from './competition.mjs';

const [id, kind, file, flag] = process.argv.slice(2);
const dryRun = flag === '--dry-run';
const base = process.env.WORKER_URL;
const token = process.env.ADMIN_TOKEN;
if (!id || !kind || !file) {
  console.error('用法：node scripts/lib/import-competition.mjs <專案> <roster|draws|results> <備份.json> [--dry-run]');
  process.exit(2);
}
if (!base || !token) {
  console.error('❌ 需要 WORKER_URL 與 ADMIN_TOKEN');
  process.exit(2);
}

const api = `${base}/api/projects/${encodeURIComponent(id)}`;

async function call(method, path, body) {
  const res = await fetch(api + path, {
    method,
    headers: { Authorization: `Bearer ${token}`, ...(body !== undefined ? { 'Content-Type': 'application/json' } : {}) },
    body: body !== undefined ? JSON.stringify(body) : undefined,
  });
  const text = await res.text();
  let data;
  try {
    data = JSON.parse(text);
  } catch {
    data = null;
  }
  if (!res.ok) throw new Error(`${method} ${path} 失敗（HTTP ${res.status}）${data?.message ? `：${data.message}` : data?.error ? `：${data.error}` : ''}`);
  return data;
}

const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);
const groupBy = (list, keyOf) => {
  const m = new Map();
  for (const x of list) {
    const k = keyOf(x);
    if (!m.has(k)) m.set(k, []);
    m.get(k).push(x);
  }
  return m;
};

/** 名單：依班級整份取代 */
async function planRoster(want, now) {
  const wantEntries = content('roster', want);
  const nowEntries = content('roster', now);
  const wantBy = groupBy(wantEntries, (e) => e.classCode);
  const nowBy = groupBy(nowEntries, (e) => e.classCode);
  const classes = [...new Set([...wantBy.keys(), ...nowBy.keys()])].sort();
  const changed = classes.filter((c) => !same(wantBy.get(c) ?? [], nowBy.get(c) ?? []));
  const cleared = changed.filter((c) => !wantBy.has(c));
  console.log(`  要改的班級：${changed.length} 班${cleared.length ? `（其中 ${cleared.length} 班備份裡沒有名單，會被清空：${cleared.join('、')}）` : ''}`);
  if (dryRun || changed.length === 0) return;
  // 一次 PUT 最多 5000 筆、200 班；超過就依年級分次
  const entriesOf = (cs) => cs.flatMap((c) => wantBy.get(c) ?? []);
  const batches = entriesOf(changed).length <= 5000 && changed.length <= 200 ? [changed] : [...groupBy(changed, (c) => c[0]).values()];
  for (const cs of batches) {
    const r = await call('PUT', '/roster', { classes: cs, entries: entriesOf(cs) });
    console.log(`  ✔ 寫入 ${cs.length} 班：取代 ${r.replaced} 筆、寫入 ${r.inserted} 筆`);
  }
}

/** 抽籤：依年級整份取代 */
async function planDraws(want, now) {
  const gradeOf = (k) => Number(k[0]);
  const pickGrade = (codes, g) => Object.fromEntries(Object.keys(codes).filter((k) => gradeOf(k) === g).sort().map((k) => [k, codes[k]]));
  const grades = [...new Set([...Object.keys(want.codes), ...Object.keys(now.codes)].map(gradeOf))].filter((g) => g >= 1 && g <= 6).sort();
  const changed = grades.filter((g) => !same(pickGrade(want.codes, g), pickGrade(now.codes, g)));
  console.log(`  要改的年級：${changed.length ? changed.join('、') : '沒有'}`);
  if (dryRun) return;
  for (const g of changed) {
    const r = await call('PUT', '/draws', { grade: g, codes: pickGrade(want.codes, g) });
    console.log(`  ✔ ${g} 年級：取代 ${r.replaced} 格、寫入 ${r.saved} 格`);
  }
}

/** 成績：逐單位 PUT，再依原狀態公布／取消公布 */
async function planResults(want, now) {
  const nowBy = new Map(now.units.map((u) => [u.id, u]));
  const wantIds = new Set(want.units.map((u) => u.id));
  const body = (u) => ({ rows: u.rows, qualifyN: u.qualifyN ?? null, ruleId: u.ruleId ?? null });
  const empty = { rows: [], qualifyN: null, ruleId: null };
  // 決賽道次是否已公布（舊備份沒有這個欄位 = 沒公布）
  const lanesOn = (u) => Boolean(u?.lanesPublishedAt);
  const tasks = [];
  for (const u of want.units) {
    const cur = nowBy.get(u.id);
    const writeRows = !cur || !same(body(u), body(cur));
    const publish = (cur?.status ?? 'draft') !== u.status ? u.status === 'published' : null;
    const lanes = lanesOn(cur) !== lanesOn(u) ? lanesOn(u) : null;
    if (writeRows || publish !== null || lanes !== null) tasks.push({ id: u.id, put: writeRows ? body(u) : null, publish, lanes });
  }
  const extra = now.units.filter((u) => !wantIds.has(u.id));
  for (const u of extra) {
    const writeRows = !same(body(u), empty);
    const publish = u.status === 'published' ? false : null;
    const lanes = lanesOn(u) ? false : null;
    if (writeRows || publish !== null || lanes !== null) tasks.push({ id: u.id, put: writeRows ? empty : null, publish, lanes });
  }
  const missingPhotos = want.units.flatMap((u) => (u.photos ?? []).filter((p) => !(nowBy.get(u.id)?.photos ?? []).some((q) => q.id === p.id)));
  console.log(
    `  要改的單位：${tasks.length} 個（寫成績 ${tasks.filter((t) => t.put).length}、改公布狀態 ${tasks.filter((t) => t.publish !== null).length}）` +
      (extra.length ? `；備份沒有、目前有的單位 ${extra.length} 個會清空並改回未公布` : ''),
  );
  if (missingPhotos.length) console.log(`  ⚠ 備份裡有 ${missingPhotos.length} 張照片目前不在（照片不會自動還原，見 docs/data-safety.md）`);
  if (dryRun) return;
  // 先寫成績、再改狀態：已公布的單位只有管理者能改，這裡用管理者權限，順序不受影響
  for (const t of tasks) {
    const path = `/results/${encodeURIComponent(t.id)}`;
    if (t.put) await call('PUT', path, t.put);
    if (t.publish !== null) await call('POST', `${path}/publish`, { published: t.publish });
    if (t.lanes !== null) await call('POST', `${path}/lanes`, { published: t.lanes });
    console.log(
      `  ✔ ${t.id}${t.put ? ' 成績' : ''}${t.publish === true ? ' 公布' : t.publish === false ? ' 取消公布' : ''}` +
        (t.lanes === true ? ' 公布決賽道次' : t.lanes === false ? ' 取消公布決賽道次' : ''),
    );
  }
}

async function main() {
  const want = readJsonFile(file);
  validate(kind, want);
  const path = kind === 'roster' ? '/roster' : kind === 'draws' ? '/draws' : '/results';
  const auth = await fetch(`${base}/api/auth`, { headers: { Authorization: `Bearer ${token}` } }).then((r) => r.json());
  if (!auth.admin) throw new Error('ADMIN_TOKEN 不對（伺服器不認得這組管理者密碼）');
  const now = await call('GET', path);
  validate(kind, now);
  console.log(`  備份：${describe(kind, want)}（${contentHash(kind, want)}）`);
  console.log(`  目前：${describe(kind, now)}（${contentHash(kind, now)}）`);
  if (contentHash(kind, want) === contentHash(kind, now)) {
    console.log('  內容已經和備份相同，不需要寫入');
    return;
  }
  if (kind === 'roster') await planRoster(want, now);
  else if (kind === 'draws') await planDraws(want, now);
  else await planResults(want, now);
  if (dryRun) return;

  const after = await call('GET', path);
  const hw = contentHash(kind, want);
  const ha = contentHash(kind, after);
  console.log(`  還原後：${describe(kind, after)}（${ha}）`);
  if (kind === 'results') {
    // 照片不還原，只比對照片以外的內容；備份沒有的單位清空後還留著（API 不能刪除），不算差異
    const wantIds = new Set(want.units.map((u) => u.id));
    const noPhotos = (d) => ({
      units: d.units
        .filter((u) => wantIds.has(u.id) || u.rows.length || u.status === 'published')
        .map((u) => ({ ...u, photos: [] })),
    });
    if (contentHash(kind, noPhotos(want)) !== contentHash(kind, noPhotos(after))) throw new Error('還原後的成績和備份不同，請檢查');
  } else if (hw !== ha) {
    throw new Error('還原後的內容和備份不同，請檢查（可能還原期間有人修改）');
  }
  console.log('  ✔ 還原後內容與備份相同');
}

main().catch((err) => {
  console.error(`❌ ${err.message}`);
  process.exit(1);
});
