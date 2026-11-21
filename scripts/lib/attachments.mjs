// 道次表／選手名單附件（R2）的管理工具（docs/attachments-r2.md）。全部透過 Worker API，不直接碰 R2：
// wrangler 沒有「列出 R2 物件」的指令，而「有沒有被用到」要看 D1 的賽程與版本紀錄，由 Worker 判斷最準。
// 需要環境變數 WORKER_URL、ADMIN_TOKEN（由 scripts/*.sh 從 .env 讀入）。
//
//   node scripts/lib/attachments.mjs cleanup [--apply] [--min-age-days N]
//       列出沒有被用到的附件（目前賽程與所有版本紀錄都沒有引用、而且上傳超過 N 天，預設 30）；--apply 才刪除
//   node scripts/lib/attachments.mjs backup <資料夾>
//       下載 R2 裡全部的附件到 <資料夾>/<專案>/<附件 id>（已經下載過的略過：同一個 id 的內容不會變），並寫 index.json
//   node scripts/lib/attachments.mjs migrate <專案> [--apply]
//       把賽程裡舊的 base64 附件（dataUrl）上傳到 R2、改成 key，再用一般的存檔 API 寫回（帶 X-Base-Version）；
//       寫回前的版本留在「版本紀錄」，可以還原。預設只列出、不上傳也不存檔
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';

const WORKER_URL = (process.env.WORKER_URL || 'https://sport-day.teacherbear.workers.dev').replace(/\/$/, '');
const TOKEN = process.env.ADMIN_TOKEN || '';
const auth = { Authorization: `Bearer ${TOKEN}` };
const KEY_RE = /^[A-Za-z0-9_-]{1,64}\/[A-Za-z0-9_-]{8,64}$/;
const ID_RE = /^[A-Za-z0-9_-]{1,64}$/;
export const CLEANUP_CONFIRM_TEXT = '刪除沒有用到的附件';

const mb = (n) => `${(n / 1024 / 1024).toFixed(2)} MB`;
const die = (msg, code = 1) => {
  console.error(`❌ ${msg}`);
  process.exit(code);
};

async function api(path, init = {}) {
  const res = await fetch(`${WORKER_URL}${path}`, { ...init, headers: { ...auth, ...(init.headers || {}) } });
  let body = null;
  const type = res.headers.get('Content-Type') || '';
  if (type.includes('application/json')) body = await res.json().catch(() => null);
  return { res, body };
}

/** R2 裡全部的附件；Worker 還沒部署附件功能（404）或沒有 R2 綁定（503）→ null */
async function listStored(minAgeDays) {
  const { res, body } = await api(`/api/attachments?minAgeDays=${minAgeDays}`);
  if (res.status === 404 || res.status === 503) return null;
  if (res.status === 401) die('ADMIN_TOKEN 和正式網站的管理者密碼不同');
  if (!res.ok || !Array.isArray(body?.objects)) die(`讀不到附件清單（${res.status}）`);
  return body.objects;
}

async function cleanup(args) {
  const apply = args.includes('--apply');
  const i = args.indexOf('--min-age-days');
  const minAgeDays = i >= 0 ? Number(args[i + 1]) : 30;
  if (!Number.isInteger(minAgeDays) || minAgeDays < 1) die('--min-age-days 要是 1 以上的整數', 2);
  const objects = await listStored(minAgeDays);
  if (!objects) return console.log('  正式網站還沒有附件儲存空間（R2），不需要清理');
  const used = objects.filter((o) => o.referenced);
  const young = objects.filter((o) => !o.referenced && !o.orphan);
  const orphans = objects.filter((o) => o.orphan);
  console.log(`  R2 共 ${objects.length} 個附件（${mb(objects.reduce((s, o) => s + o.size, 0))}）`);
  console.log(`  被目前賽程或版本紀錄用到：${used.length} 個`);
  console.log(`  沒用到但上傳不到 ${minAgeDays} 天（可能有裝置還沒存檔，保留）：${young.length} 個`);
  console.log(`  可以刪除：${orphans.length} 個（${mb(orphans.reduce((s, o) => s + o.size, 0))}）`);
  for (const o of orphans) console.log(`    ${o.key}  ${mb(o.size)}  ${new Date(o.uploaded).toISOString().slice(0, 10)}  ${o.name || ''}`);
  if (!orphans.length) return;
  if (!apply) {
    console.log('\n  這次只列出、沒有刪除。確認備份後（bash scripts/backup.sh）加 --apply 才會刪除');
    return;
  }
  const { res, body } = await api('/api/attachments/cleanup', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ confirm: CLEANUP_CONFIRM_TEXT, minAgeDays }),
  });
  if (!res.ok) die(`清理失敗（${res.status}）：${body?.message || ''}`);
  console.log(`  ✔ 已刪除 ${body.deleted.length} 個附件`);
}

async function backup(args) {
  const dir = args[0];
  if (!dir) die('用法：attachments.mjs backup <資料夾>', 2);
  const objects = await listStored(3650);
  if (!objects) return console.log('  正式網站還沒有附件儲存空間（R2），略過附件備份');
  const indexFile = join(dir, 'index.json');
  const index = existsSync(indexFile) ? JSON.parse(readFileSync(indexFile, 'utf8')) : {};
  let downloaded = 0;
  for (const o of objects) {
    if (!KEY_RE.test(o.key)) continue; // 不是附件 API 放的檔案：略過（不會組出奇怪的路徑）
    const file = join(dir, ...o.key.split('/'));
    if (existsSync(file) && statSync(file).size === o.size && index[o.key]) continue;
    const [project, attId] = o.key.split('/');
    const res = await fetch(`${WORKER_URL}/api/projects/${project}/attachments/${attId}`);
    if (!res.ok) die(`下載附件失敗（${res.status}）：${o.key}`);
    const buf = Buffer.from(await res.arrayBuffer());
    if (buf.length !== o.size) die(`附件大小不對：${o.key}（${buf.length} ≠ ${o.size}）`);
    mkdirSync(dirname(file), { recursive: true });
    writeFileSync(file, buf);
    index[o.key] = { size: o.size, type: res.headers.get('Content-Type'), name: o.name, uploaded: o.uploaded, referenced: o.referenced };
    downloaded++;
  }
  mkdirSync(dir, { recursive: true });
  writeFileSync(indexFile, `${JSON.stringify(index, null, 2)}\n`);
  console.log(`  附件：R2 共 ${objects.length} 個，這次下載 ${downloaded} 個（其他已經在 ${dir}）`);
}

async function migrate(args) {
  const project = args.find((a) => !a.startsWith('--'));
  const apply = args.includes('--apply');
  if (!project || !ID_RE.test(project)) die('用法：attachments.mjs migrate <專案> [--apply]', 2);
  const { res, body: data } = await api(`/api/projects/${project}`);
  if (!res.ok) die(`讀不到專案（${res.status}）`);
  if (!data || !Array.isArray(data.events)) die(`雲端沒有這個專案：${project}`);
  const { updatedAt, ...payload } = data;

  const todo = [];
  for (const ev of payload.events) {
    for (const [i, a] of (Array.isArray(ev.attachments) ? ev.attachments : []).entries()) {
      if (a && typeof a.dataUrl === 'string' && a.dataUrl && !a.key) todo.push({ ev, i, a });
    }
  }
  console.log(`  ${project}：${payload.events.length} 個賽程，${todo.length} 個舊附件（base64）要搬到 R2`);
  if (!todo.length) return;
  for (const { ev, a } of todo) console.log(`    「${ev.title || ev.id}」${a.name || '未命名'}  約 ${mb((a.dataUrl.length * 3) / 4)}`);
  if (!apply) {
    console.log('\n  這次只列出、沒有上傳也沒有存檔。確認後加 --apply');
    return;
  }

  let moved = 0;
  for (const t of todo) {
    const m = /^data:([^;,]*)((?:;[^;,]*)*),(.*)$/s.exec(t.a.dataUrl);
    if (!m) {
      console.log(`    ⚠ 略過（不是 data URL）：${t.a.name}`);
      continue;
    }
    const bytes = /;base64/i.test(m[2]) ? Buffer.from(m[3], 'base64') : Buffer.from(decodeURIComponent(m[3]), 'utf8');
    // 用內容雜湊當附件 id：重跑時同一個檔案不會重複上傳（已經有了回 409，當作成功）
    const attId = `m-${createHash('sha256').update(t.a.dataUrl).digest('hex').slice(0, 40)}`;
    const name = String(t.a.name || '').slice(0, 200);
    const up = await api(`/api/projects/${project}/attachments/${attId}?name=${encodeURIComponent(name)}`, {
      method: 'PUT',
      headers: { 'Content-Type': m[1] || 'application/octet-stream' },
      body: bytes,
    });
    if (!(up.res.ok || up.res.status === 409) || !up.body?.key) {
      console.log(`    ⚠ 上傳失敗，這個附件維持原樣（${up.res.status} ${up.body?.message || ''}）：${t.a.name}`);
      continue;
    }
    // 讀回確認內容一樣，才把 dataUrl 換成 key
    const back = await fetch(`${WORKER_URL}${up.body.url}`);
    const got = back.ok ? Buffer.from(await back.arrayBuffer()) : null;
    if (!got || !got.equals(bytes)) {
      console.log(`    ⚠ 讀回的內容不一樣，這個附件維持原樣：${t.a.name}`);
      continue;
    }
    const { dataUrl: _omit, ...rest } = t.a;
    t.ev.attachments[t.i] = { ...rest, key: up.body.key };
    moved++;
  }
  if (!moved) die('沒有任何附件搬移成功，沒有存檔');

  const save = await api(`/api/projects/${project}`, {
    method: 'PUT',
    headers: { 'Content-Type': 'application/json', 'X-Base-Version': String(updatedAt) },
    body: JSON.stringify(payload),
  });
  if (save.res.status === 409) die('存檔時雲端剛好被其他裝置更新（沒有覆蓋）。已上傳的檔案不影響，請再執行一次');
  if (!save.res.ok) die(`存檔失敗（${save.res.status}）：${save.body?.message || ''}`);
  console.log(`  ✔ 搬移 ${moved} 個附件，已存檔（寫入 ${save.body?.rowsWritten ?? '?'} 列）。搬移前的資料在「設定 → 版本紀錄」可以還原`);
}

const [cmd, ...args] = process.argv.slice(2);
if (!TOKEN) die('請在 .env 設定 ADMIN_TOKEN', 2);
if (cmd === 'cleanup') await cleanup(args);
else if (cmd === 'backup') await backup(args);
else if (cmd === 'migrate') await migrate(args);
else die('用法：attachments.mjs <cleanup|backup|migrate> …（見檔案開頭說明）', 2);
