// 測試共用工具（不需額外套件；檢查寫入規則時借用專案裡已有的 esbuild）

export const sleep = (ms) => new Promise(r => setTimeout(r, ms));

// 簡易測試記錄器
export function createReporter(suite) {
  const results = [];
  return {
    check(name, ok, detail = '') {
      results.push({ name, ok: Boolean(ok) });
      console.log(`  ${ok ? '✅' : '❌'} ${name}${detail ? `  → ${detail}` : ''}`);
    },
    get failed() { return results.filter(r => !r.ok).length; },
    summary() {
      const failed = this.failed;
      console.log(`  ${suite}: ${results.length - failed}/${results.length} 通過\n`);
      return failed;
    },
  };
}

// 正規化成可比較的形式，等同前端讀取時的處理：
// - 沒有這個屬性 與 值為 null 視為相同
// - 缺少的陣列（venueIds、referees、equipment、attachments、commandSlots）視為 []
// - 物件 key 排序
export function canonical(project) {
  const clean = (value) => {
    if (Array.isArray(value)) return value.map(clean);
    if (value && typeof value === 'object') {
      const out = {};
      for (const key of Object.keys(value).sort()) {
        if (value[key] !== null && value[key] !== undefined) out[key] = clean(value[key]);
      }
      return out;
    }
    return value;
  };
  const withArrays = (obj, keys) => {
    const copy = { ...obj };
    for (const k of keys) if (!Array.isArray(copy[k])) copy[k] = [];
    return copy;
  };
  return clean({
    venues: project.venues || [],
    dates: (project.dates || []).map(d => withArrays(d, ['commandSlots'])),
    events: (project.events || []).map(e => withArrays(e, ['venueIds', 'referees', 'equipment', 'attachments'])),
  });
}

// 回傳第一個不同之處的路徑，方便除錯
export function firstDiff(a, b, path = '$') {
  if (JSON.stringify(a) === JSON.stringify(b)) return null;
  if (typeof a !== 'object' || typeof b !== 'object' || a === null || b === null) {
    return `${path}: ${JSON.stringify(a)?.slice(0, 80)} ≠ ${JSON.stringify(b)?.slice(0, 80)}`;
  }
  const keys = new Set([...Object.keys(a), ...Object.keys(b)]);
  for (const k of keys) {
    const d = firstDiff(a[k], b[k], `${path}.${k}`);
    if (d) return d;
  }
  return `${path}: 不同`;
}

// WebSocket 測試用：連線並收集所有訊息，可用 next() 等待符合條件的訊息
export function openSocket(url, { timeout = 5000 } = {}) {
  return new Promise((resolve, reject) => {
    const ws = new WebSocket(url);
    const messages = [];
    const waiters = [];
    const timer = setTimeout(() => { ws.close(); reject(new Error(`WebSocket 連線逾時：${url}`)); }, timeout);

    ws.addEventListener('message', (ev) => {
      const raw = typeof ev.data === 'string' ? ev.data : String(ev.data);
      let data = raw;
      try { data = JSON.parse(raw); } catch { /* 非 JSON，例如 pong */ }
      messages.push(data);
      for (const w of [...waiters]) w.check();
    });
    ws.addEventListener('error', () => { clearTimeout(timer); reject(new Error(`WebSocket 連線失敗：${url}`)); });
    ws.addEventListener('open', () => {
      clearTimeout(timer);
      resolve({
        ws,
        messages,
        // 等待第一則符合條件的訊息（取出後從佇列移除）；逾時回傳 null
        next(pred = () => true, ms = 3000) {
          return new Promise((res) => {
            let finished = false;
            const waiter = {
              check() {
                if (finished) return;
                const i = messages.findIndex(pred);
                if (i < 0) return;
                const [msg] = messages.splice(i, 1);
                done(msg);
              },
            };
            const t = setTimeout(() => done(null), ms);
            function done(msg) {
              finished = true;
              clearTimeout(t);
              const k = waiters.indexOf(waiter);
              if (k >= 0) waiters.splice(k, 1);
              res(msg);
            }
            waiters.push(waiter);
            waiter.check();
          });
        },
        close() {
          return new Promise((res) => {
            if (ws.readyState === WebSocket.CLOSED) return res();
            const t = setTimeout(res, 2000);
            ws.addEventListener('close', () => { clearTimeout(t); res(); });
            ws.close();
          });
        },
      });
    });
  });
}

// 寫入規則（src/shared/schema.ts 的 projectDataSchema）：用來檢查「讀回來的資料」也符合寫入規則。
// 測試是 .mjs，不能直接 import TypeScript：和 scripts/check-schema.sh 一樣用 esbuild 打包成一個暫存檔再載入。
export async function loadWriteSchema() {
  const { build } = await import('esbuild');
  const { mkdtempSync, rmSync } = await import('node:fs');
  const { tmpdir } = await import('node:os');
  const { join } = await import('node:path');
  const { pathToFileURL, fileURLToPath } = await import('node:url');
  const dir = mkdtempSync(join(tmpdir(), 'sport-day-schema-'));
  const outfile = join(dir, 'schema.mjs');
  try {
    await build({
      entryPoints: [fileURLToPath(new URL('../src/shared/schema.ts', import.meta.url))],
      bundle: true,
      platform: 'node',
      format: 'esm',
      outfile,
      logLevel: 'warning',
    });
    const { projectDataSchema, describeIssues } = await import(pathToFileURL(outfile).href);
    // 回傳 '' = 符合；否則是哪裡不合的中文說明
    return (data) => {
      const r = projectDataSchema.safeParse(data);
      return r.success ? '' : describeIssues(r.error, data);
    };
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}
