import { describeIssues, projectDataSchema } from '../shared/schema.ts';
import {
  ensureInitialSnapshot,
  listSnapshots,
  readProject,
  readSnapshot,
  readVersion,
  saveRejected,
  VersionConflictError,
  writeProject,
} from './db.ts';
import { BASE_VERSION_HEADER, UPDATED_AT_HEADER, type Env } from './env.ts';
import { googleSheetCsvUrl, readNameMode, readRoster, replaceRoster, rosterPutSchema, undoLastImport } from './roster.ts';
import { applyNameMode, nameModeOf, type RosterEntry } from '../shared/roster.ts';
import { drawsPutSchema, readDraws, replaceDraws, undoLastDrawSave } from './draws.ts';

// 注意：src/worker 內一律用相對路徑引用共用程式（wrangler 的 esbuild 不讀 @shared/* 別名）

export type { Env } from './env.ts';

const JSON_HEADERS = {
  'Content-Type': 'application/json; charset=utf-8',
  'Cache-Control': 'no-store',
};

const json = (body: unknown, status = 200): Response =>
  new Response(JSON.stringify(body), { status, headers: JSON_HEADERS });

// 用固定時間比較，避免 timing attack
function safeEqual(a = '', b = ''): boolean {
  const enc = new TextEncoder();
  const x = enc.encode(a);
  const y = enc.encode(b);
  if (x.length !== y.length) return false;
  let diff = 0;
  for (let i = 0; i < x.length; i++) diff |= x[i] ^ y[i];
  return diff === 0;
}

function isAdmin(request: Request, env: Env): boolean {
  const auth = request.headers.get('Authorization') || '';
  const token = auth.startsWith('Bearer ') ? auth.slice(7) : '';
  return Boolean(env.ADMIN_TOKEN) && safeEqual(token, env.ADMIN_TOKEN);
}

const ID_RE = /^[A-Za-z0-9_-]{1,64}$/;

/**
 * 存檔時裝置帶的「我看到的雲端版本」：
 *   沒帶 → undefined（不檢查，舊版前端與匯入腳本），none → null（雲端還沒有這個專案），數字 → 版本號
 */
function parseBaseVersion(request: Request): number | null | undefined | 'invalid' {
  const raw = request.headers.get(BASE_VERSION_HEADER);
  if (raw === null || raw === '') return undefined;
  if (raw === 'none') return null;
  return /^\d{1,16}$/.test(raw) ? Number(raw) : 'invalid';
}

const CONFLICT_MESSAGE = '雲端賽程已被其他裝置更新，這次的修改沒有覆蓋雲端，已另存在「版本紀錄」';

/** 取得這場運動會的 Durable Object（每個 projectId 一個實例） */
const roomFor = (env: Env, id: string) => env.PROJECT_ROOM.get(env.PROJECT_ROOM.idFromName(id));

/** 廣播新版本號；任何錯誤只記錄，不往外拋 */
async function notifyRoom(env: Env, id: string, updatedAt: number): Promise<void> {
  try {
    await roomFor(env, id).notifyUpdated(updatedAt);
  } catch (err) {
    console.error('廣播更新失敗', err);
  }
}

async function handleApi(request: Request, env: Env, ctx: ExecutionContext, url: URL): Promise<Response> {
  // /api/health
  if (url.pathname === '/api/health') return json({ ok: true });

  // /api/auth：檢查 Authorization 標頭裡的管理者密碼是否正確（不寫入任何資料）
  if (url.pathname === '/api/auth' && request.method === 'GET') {
    return json({ admin: isAdmin(request, env) });
  }

  // /api/sheet?url=…：管理者匯入名單時，由伺服器讀 Google 試算表的 CSV（瀏覽器直接讀會被 CORS 擋）
  if (url.pathname === '/api/sheet' && request.method === 'GET') {
    if (!isAdmin(request, env)) return json({ error: 'unauthorized' }, 401);
    const csvUrl = googleSheetCsvUrl(url.searchParams.get('url') ?? '');
    if (!csvUrl) return json({ error: 'bad_url', message: '請貼上 Google 試算表的網址（docs.google.com/spreadsheets/…）' }, 400);
    const res = await fetch(csvUrl, { redirect: 'follow' });
    const type = res.headers.get('Content-Type') ?? '';
    if (!res.ok || type.includes('text/html')) {
      return json({ error: 'not_shared', message: '讀不到這份試算表：請確認共用設定是「知道連結的人都能查看」，或改用下載 CSV 檔再上傳' }, 400);
    }
    const text = await res.text();
    if (text.length > 2_000_000) return json({ error: 'too_large', message: '試算表太大' }, 400);
    return new Response(text, { headers: { 'Content-Type': 'text/csv; charset=utf-8', 'Cache-Control': 'no-store' } });
  }

  // /api/projects/:id/roster（選手名單）、/api/projects/:id/roster/undo（復原上一次匯入）
  const r = url.pathname.match(/^\/api\/projects\/([^/]+)\/roster(\/undo)?$/);
  if (r) {
    if (!ID_RE.test(r[1])) return json({ error: 'not_found' }, 404);
    return handleRoster(request, env, r[1], Boolean(r[2]));
  }

  // /api/projects/:id/draws（抽籤分組）、/api/projects/:id/draws/undo（復原上一次儲存）
  const d = url.pathname.match(/^\/api\/projects\/([^/]+)\/draws(\/undo)?$/);
  if (d) {
    if (!ID_RE.test(d[1])) return json({ error: 'not_found' }, 404);
    return handleDraws(request, env, d[1], Boolean(d[2]));
  }

  // /api/projects/:id、/api/projects/:id/version、/api/projects/:id/ws
  //  /api/projects/:id/snapshots、/api/projects/:id/snapshots/:snapshotId（版本紀錄）
  const m = url.pathname.match(/^\/api\/projects\/([^/]+)(?:\/(version|ws|snapshots)(?:\/(\d{1,15}))?)?$/);
  if (!m || !ID_RE.test(m[1])) return json({ error: 'not_found' }, 404);
  const id = m[1];
  const sub = m[2] as 'version' | 'ws' | 'snapshots' | undefined;
  if (m[3] !== undefined && sub !== 'snapshots') return json({ error: 'not_found' }, 404);

  // 版本紀錄：只有管理者可以看（內容是完整資料）
  if (sub === 'snapshots') {
    if (request.method !== 'GET') return json({ error: 'method_not_allowed' }, 405);
    if (!isAdmin(request, env)) return json({ error: 'unauthorized' }, 401);
    if (m[3] === undefined) return json({ snapshots: await listSnapshots(env.DB, id) });
    const snap = await readSnapshot(env.DB, id, Number(m[3]));
    return snap ? json(snap) : json({ error: 'not_found' }, 404);
  }

  // WebSocket：即時接收「有新版本」通知（§J）
  if (sub === 'ws') {
    if (request.method !== 'GET') return json({ error: 'method_not_allowed' }, 405);
    if (request.headers.get('Upgrade')?.toLowerCase() !== 'websocket') {
      return json({ error: 'upgrade_required', message: '這個網址需要 WebSocket 連線' }, 426);
    }
    const updatedAt = await readVersion(env.DB, id);
    const headers = new Headers(request.headers);
    if (updatedAt !== null) headers.set(UPDATED_AT_HEADER, String(updatedAt));
    else headers.delete(UPDATED_AT_HEADER);
    return roomFor(env, id).fetch(new Request(request, { headers }));
  }

  if (request.method === 'GET') {
    if (sub === 'version') return json({ updatedAt: await readVersion(env.DB, id) });
    return json(await readProject(env.DB, id));
  }

  if (request.method === 'PUT' && !sub) {
    if (!isAdmin(request, env)) return json({ error: 'unauthorized' }, 401);

    let body: unknown;
    try {
      body = await request.json();
    } catch {
      return json({ error: 'bad_json' }, 400);
    }
    const parsed = projectDataSchema.safeParse(body);
    if (!parsed.success) {
      return json({ error: 'invalid_payload', message: describeIssues(parsed.error) }, 400);
    }

    const baseVersion = parseBaseVersion(request);
    if (baseVersion === 'invalid') return json({ error: 'bad_base_version' }, 400);

    const currentVersion = await readVersion(env.DB, id);
    // 不覆蓋：把這份另存成版本紀錄，回傳 409 讓裝置改載入最新版本
    const conflict = async () => {
      const snapshotId = await saveRejected(env.DB, id, parsed.data, baseVersion ?? null);
      return json({ error: 'conflict', message: CONFLICT_MESSAGE, updatedAt: await readVersion(env.DB, id), snapshotId }, 409);
    };
    if (baseVersion !== undefined && baseVersion !== currentVersion) return conflict();

    let updatedAt: number;
    try {
      if (currentVersion !== null) await ensureInitialSnapshot(env.DB, id);
      updatedAt = await writeProject(env.DB, id, parsed.data, { baseVersion, currentVersion });
    } catch (err) {
      // 檢查之後、寫入之前剛好有其他裝置存檔：交易內的檢查會擋下來
      if (err instanceof VersionConflictError) return conflict();
      throw err;
    }
    // 通知所有連線中的裝置；廣播失敗不影響這次儲存（資料已寫入 D1）
    ctx.waitUntil(notifyRoom(env, id, updatedAt));
    return json({ ok: true, updatedAt });
  }

  return json({ error: 'method_not_allowed' }, 405);
}

/** 選手名單：GET 所有人（依設定遮名）；PUT 依班級取代、POST /undo 復原，限管理者 */
async function handleRoster(request: Request, env: Env, id: string, undo: boolean): Promise<Response> {
  const admin = isAdmin(request, env);
  if (undo) {
    if (request.method !== 'POST') return json({ error: 'method_not_allowed' }, 405);
    if (!admin) return json({ error: 'unauthorized' }, 401);
    const result = await undoLastImport(env.DB, id);
    return result ? json({ ok: true, ...result }) : json({ error: 'nothing_to_undo', message: '沒有可以復原的匯入' }, 404);
  }
  if (request.method === 'GET') {
    const roster = await readRoster(env.DB, id, admin);
    // 管理者看全名；其他人依「姓名顯示方式」在伺服器端先遮好，不會把全名送到手機
    if (!admin) roster.entries = applyNameMode(roster.entries, nameModeOf({ rosterNameMode: await readNameMode(env.DB, id) }));
    return json(roster);
  }
  if (request.method === 'PUT') {
    if (!admin) return json({ error: 'unauthorized' }, 401);
    let body: unknown;
    try {
      body = await request.json();
    } catch {
      return json({ error: 'bad_json' }, 400);
    }
    const parsed = rosterPutSchema.safeParse(body);
    if (!parsed.success) return json({ error: 'invalid_payload', message: describeIssues(parsed.error) }, 400);
    const result = await replaceRoster(env.DB, id, parsed.data.classes, parsed.data.entries as RosterEntry[]);
    return json({ ok: true, ...result });
  }
  return json({ error: 'method_not_allowed' }, 405);
}

/** 抽籤分組：GET 所有人（只有組別道次，沒有姓名）；PUT 依年級取代、POST /undo 復原，限管理者 */
async function handleDraws(request: Request, env: Env, id: string, undo: boolean): Promise<Response> {
  const admin = isAdmin(request, env);
  if (undo) {
    if (request.method !== 'POST') return json({ error: 'method_not_allowed' }, 405);
    if (!admin) return json({ error: 'unauthorized' }, 401);
    const result = await undoLastDrawSave(env.DB, id);
    return result ? json({ ok: true, ...result }) : json({ error: 'nothing_to_undo', message: '沒有可以復原的儲存' }, 404);
  }
  if (request.method === 'GET') return json(await readDraws(env.DB, id, admin));
  if (request.method === 'PUT') {
    if (!admin) return json({ error: 'unauthorized' }, 401);
    let body: unknown;
    try {
      body = await request.json();
    } catch {
      return json({ error: 'bad_json' }, 400);
    }
    const parsed = drawsPutSchema.safeParse(body);
    if (!parsed.success) return json({ error: 'invalid_payload', message: describeIssues(parsed.error) }, 400);
    return json({ ok: true, ...(await replaceDraws(env.DB, id, parsed.data.grade, parsed.data.codes)) });
  }
  return json({ error: 'method_not_allowed' }, 405);
}

export default {
  async fetch(request, env, ctx) {
    const url = new URL(request.url);
    if (url.pathname.startsWith('/api/')) {
      try {
        return await handleApi(request, env, ctx, url);
      } catch (err) {
        console.error(err);
        return json({ error: 'internal_error' }, 500);
      }
    }
    // 其他路徑交給靜態資源（dist/）
    return env.ASSETS.fetch(request);
  },
} satisfies ExportedHandler<Env>;

// Durable Object：每場運動會一個，管理 WebSocket 連線與廣播（§J）
export { ProjectRoom } from './project-room.ts';
