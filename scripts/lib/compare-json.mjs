// 比對兩份賽程 JSON（部署前後），忽略 updatedAt 與欄位順序
//   node scripts/lib/compare-json.mjs <部署前.json> <部署後.json>
// 結束碼：0 = 完全相同；1 = 不同（印出筆數與第一個差異）
import { readFileSync } from 'node:fs';

const [a, b] = process.argv.slice(2).map((f) => JSON.parse(readFileSync(f, 'utf8')));

const clean = (v) => {
  if (Array.isArray(v)) return v.map(clean);
  if (v && typeof v === 'object') {
    const out = {};
    for (const k of Object.keys(v).sort()) if (k !== 'updatedAt' && v[k] !== null && v[k] !== undefined) out[k] = clean(v[k]);
    return out;
  }
  return v;
};

const summary = (d) => (d ? `${d.venues?.length ?? 0} 場地、${d.dates?.length ?? 0} 比賽日、${d.events?.length ?? 0} 賽程` : '（沒有資料）');

function firstDiff(x, y, path = '') {
  if (JSON.stringify(x) === JSON.stringify(y)) return null;
  if (x && y && typeof x === 'object' && typeof y === 'object') {
    for (const k of new Set([...Object.keys(x), ...Object.keys(y)])) {
      const d = firstDiff(x[k], y[k], `${path}.${k}`);
      if (d) return d;
    }
  }
  return `${path || '(root)'}：${JSON.stringify(x)?.slice(0, 80)} → ${JSON.stringify(y)?.slice(0, 80)}`;
}

const diff = firstDiff(clean(a), clean(b));
console.log(`    部署前：${summary(a)}`);
console.log(`    部署後：${summary(b)}`);
if (diff) {
  console.log(`    第一個差異 ${diff}`);
  process.exit(1);
}
