// 選手名單（roster）、抽籤（draws）、成績（results）備份檔的檢查、統計與比對。
// 只讀檔案（download-photos 例外：用管理者密碼「讀」照片），不會寫入正式環境；輸出只有筆數與雜湊，不印姓名。
//
//   node scripts/lib/competition.mjs summary <roster|draws|results> <檔案.json>
//       檢查格式並印出筆數；格式不對結束碼 2
//   node scripts/lib/competition.mjs backup-check <備份.sql> <專案> <roster.json> <draws.json> <results.json>
//       backup.sh 用：三份都要是管理者讀到的完整內容，並和 SQL 備份的筆數對照（不同只警告）
//   node scripts/lib/competition.mjs compare <roster|draws|results> <部署前.json> <部署後.json>
//       deploy.sh 用：比對筆數與內容雜湊（忽略時間戳記與欄位順序）；結束碼 0 = 相同、1 = 不同
//   node scripts/lib/competition.mjs download-photos <results.json> <專案> <資料夾>
//       下載成績單照片（需要環境變數 WORKER_URL、ADMIN_TOKEN）
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

export const KINDS = ['roster', 'draws', 'results'];

export const readJsonFile = (file) => JSON.parse(readFileSync(file, 'utf8').replace(/^﻿/, ''));

/** 格式檢查；不對就丟出錯誤 */
export function validate(kind, d) {
  if (!d || typeof d !== 'object') throw new Error(`${kind}：不是 JSON 物件`);
  if (kind === 'roster') {
    if (!Array.isArray(d.entries)) throw new Error('roster：沒有 entries 陣列');
    for (const e of d.entries) if (!e || typeof e.id !== 'string' || typeof e.classCode !== 'string') throw new Error('roster：entries 內容不正確');
  } else if (kind === 'draws') {
    if (!d.codes || typeof d.codes !== 'object' || Array.isArray(d.codes)) throw new Error('draws：沒有 codes 物件');
  } else if (kind === 'results') {
    if (!Array.isArray(d.units)) throw new Error('results：沒有 units 陣列');
    for (const u of d.units) if (!u || typeof u.id !== 'string' || !Array.isArray(u.rows)) throw new Error('results：units 內容不正確');
  } else {
    throw new Error(`不認得的種類：${kind}（要是 roster、draws 或 results）`);
  }
}

/** 是不是管理者讀到的完整內容（名單沒有遮名、成績含未公布） */
export const isAdminCopy = (kind, d) => (kind === 'roster' ? 'lastImport' in d : kind === 'draws' ? 'lastSave' in d : true);

const ROSTER_FIELDS = ['id', 'classCode', 'grade', 'item', 'gender', 'slot', 'reserve', 'seat', 'name'];
const pick = (o, keys) => Object.fromEntries(keys.map((k) => [k, o[k] ?? null]));
const byId = (a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0);

/** 只留「內容」：去掉時間戳記、復原用的紀錄，排好順序 */
export function content(kind, d) {
  if (kind === 'roster') return d.entries.map((e) => pick(e, ROSTER_FIELDS)).sort(byId);
  if (kind === 'draws') return Object.keys(d.codes).sort().map((k) => [k, d.codes[k]]);
  return d.units
    .map((u) => ({
      id: u.id,
      status: u.status,
      ruleId: u.ruleId ?? null,
      qualifyN: u.qualifyN ?? null,
      rows: u.rows,
      photos: (u.photos ?? []).map((p) => p.id).sort(),
      // 決賽道次是否已公布（只比有沒有公布，不比時間；舊版沒有這個欄位 = 沒公布）
      lanesPublished: Boolean(u.lanesPublishedAt),
    }))
    .sort(byId);
}

const stable = (v) => {
  if (Array.isArray(v)) return v.map(stable);
  if (v && typeof v === 'object') return Object.fromEntries(Object.keys(v).sort().map((k) => [k, stable(v[k])]));
  return v;
};
export const contentHash = (kind, d) => createHash('sha256').update(JSON.stringify(stable(content(kind, d)))).digest('hex').slice(0, 16);

export function counts(kind, d) {
  if (kind === 'roster') return { entries: d.entries.length, classes: new Set(d.entries.map((e) => e.classCode)).size };
  if (kind === 'draws') return { codes: Object.keys(d.codes).length };
  return {
    units: d.units.length,
    published: d.units.filter((u) => u.status === 'published').length,
    rows: d.units.reduce((n, u) => n + u.rows.length, 0),
    photos: d.units.reduce((n, u) => n + (u.photos?.length ?? 0), 0),
  };
}

export function describe(kind, d) {
  const c = counts(kind, d);
  if (kind === 'roster') return `名單 ${c.entries} 筆（${c.classes} 班）`;
  if (kind === 'draws') return `抽籤 ${c.codes} 格`;
  return `成績 ${c.units} 單位（已公布 ${c.published}）、${c.rows} 列、照片 ${c.photos} 張`;
}

function sqlCounts(sqlFile, id) {
  // 只有 backup-check 需要；node:sqlite 會印 ExperimentalWarning，由呼叫端過濾
  const { DatabaseSync } = process.getBuiltinModule('node:sqlite');
  const db = new DatabaseSync(':memory:');
  db.exec(readFileSync(sqlFile, 'utf8'));
  const has = (t) => Boolean(db.prepare("SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = ?").get(t));
  const n = (sql) => db.prepare(sql).get(id).n;
  return {
    roster: has('roster_entries') ? n('SELECT COUNT(*) AS n FROM roster_entries WHERE project_id = ?') : null,
    draws: has('draw_codes') ? n('SELECT COUNT(*) AS n FROM draw_codes WHERE project_id = ?') : null,
    results: has('result_units') ? n('SELECT COUNT(*) AS n FROM result_units WHERE project_id = ?') : null,
  };
}

async function downloadPhotos(resultsFile, id, dir) {
  const base = process.env.WORKER_URL;
  const token = process.env.ADMIN_TOKEN;
  if (!base || !token) throw new Error('需要 WORKER_URL 與 ADMIN_TOKEN');
  const d = readJsonFile(resultsFile);
  validate('results', d);
  const ext = { 'image/jpeg': 'jpg', 'image/png': 'png', 'image/webp': 'webp' };
  let n = 0;
  for (const u of d.units) {
    for (const p of u.photos ?? []) {
      const res = await fetch(`${base}/api/projects/${encodeURIComponent(id)}/photos/${encodeURIComponent(p.id)}`, {
        headers: { Authorization: `Bearer ${token}` },
      });
      if (!res.ok) throw new Error(`照片 ${p.id} 下載失敗（HTTP ${res.status}）`);
      const type = (res.headers.get('Content-Type') ?? '').split(';')[0];
      if (n === 0) mkdirSync(dir, { recursive: true });
      writeFileSync(join(dir, `${u.id}__${p.id}.${ext[type] ?? 'bin'}`), Buffer.from(await res.arrayBuffer()));
      n++;
    }
  }
  console.log(`    照片 ${n} 張${n ? ` → ${dir}` : ''}`);
}

async function main() {
  const [mode, ...args] = process.argv.slice(2);
  if (mode === 'summary') {
    const [kind, file] = args;
    const d = readJsonFile(file);
    validate(kind, d);
    console.log(`${describe(kind, d)}（內容雜湊 ${contentHash(kind, d)}）`);
    if (!isAdminCopy(kind, d)) console.log('⚠ 這份不是用管理者密碼讀的（名單可能是遮過的姓名）');
    return;
  }
  if (mode === 'backup-check') {
    const [sqlFile, id, ...files] = args;
    const sql = sqlCounts(sqlFile, id);
    const parts = [];
    for (const [i, kind] of KINDS.entries()) {
      const d = readJsonFile(files[i]);
      validate(kind, d);
      if (!isAdminCopy(kind, d)) throw new Error(`${kind} 不是管理者讀到的完整內容，請確認 .env 的 ADMIN_TOKEN`);
      parts.push(describe(kind, d));
      const n = kind === 'roster' ? d.entries.length : kind === 'draws' ? Object.keys(d.codes).length : d.units.length;
      if (sql[kind] !== null && sql[kind] !== n) {
        console.log(`  ⚠ ${id} 的 ${kind}：JSON ${n} 筆、SQL ${sql[kind]} 筆（備份期間可能有人修改；需要一致的備份請再備份一次）`);
      }
    }
    console.log(`  ${id}：${parts.join('；')}`);
    return;
  }
  if (mode === 'compare') {
    const [kind, before, after] = args;
    const a = readJsonFile(before);
    const b = readJsonFile(after);
    validate(kind, a);
    validate(kind, b);
    const ha = contentHash(kind, a);
    const hb = contentHash(kind, b);
    console.log(`    部署前：${describe(kind, a)}（${ha}）`);
    console.log(`    部署後：${describe(kind, b)}（${hb}）`);
    process.exit(ha === hb ? 0 : 1);
  }
  if (mode === 'download-photos') {
    const [file, id, dir] = args;
    if (existsSync(file)) await downloadPhotos(file, id, dir);
    return;
  }
  console.error('用法見 scripts/lib/competition.mjs 開頭的說明');
  process.exit(2);
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main().catch((err) => {
    console.error(`❌ ${err.message}`);
    process.exit(2);
  });
}
