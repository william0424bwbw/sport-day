import { describeIssues, projectDataSchema } from '../shared/schema.ts';
import {
  ensureInitialSnapshot,
  listSnapshots,
  MAX_SNAPSHOT_NAME,
  nameSnapshot,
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
import {
  addPhoto,
  checkRecordPassword,
  deletePhoto,
  draftAffectsPublic,
  getRecordPasswordMeta,
  parseUnitBaseVersion,
  publishFinalLanes,
  publishUnit,
  readPhoto,
  readPhotoInfo,
  readResults,
  recordPasswordPutSchema,
  resultPutSchema,
  safeEqual,
  setRecordPassword,
  unitIdFromPath,
  unitStatus,
  writeUnit,
} from './results.ts';
import { MAX_PHOTO_BYTES, PHOTO_TYPES } from '../shared/resultTypes.ts';
import { CLEAR_CONFIRM_TEXT, clearAllResults, readClearStatus, undoLastClear } from './resultClear.ts';
import { isPracticeId, practiceIdOf } from '../shared/practice.ts';
import { copyToPractice, readPracticeInfo } from './practice.ts';
import { clientIp, guardCheck, guardFail, tooManyAttempts, type GuardScope } from './login-guard.ts';
import type { DataKind } from '../shared/realtime.ts';
import {
  deleteBaseMap,
  deleteImage,
  listBaseMaps,
  listImages,
  ownerExists,
  putBaseMap,
  putImage,
  readBaseMap,
  readImage,
  renameBaseMap,
  type ImageOwner,
} from './venueImages.ts';

// 注意：src/worker 內一律用相對路徑引用共用程式（wrangler 的 esbuild 不讀 @shared/* 別名）

export type { Env } from './env.ts';

const JSON_HEADERS = {
  'Content-Type': 'application/json; charset=utf-8',
  'Cache-Control': 'no-store',
};

const json = (body: unknown, status = 200): Response =>
  new Response(JSON.stringify(body), { status, headers: JSON_HEADERS });

function isAdmin(request: Request, env: Env): boolean {
  const auth = request.headers.get('Authorization') || '';
  const token = auth.startsWith('Bearer ') ? auth.slice(7) : '';
  return Boolean(env.ADMIN_TOKEN) && safeEqual(token, env.ADMIN_TOKEN);
}

const ID_RE = /^[A-Za-z0-9_-]{1,64}$/;

/** 紀錄組密碼的標頭；前端用 encodeURIComponent 編碼（標頭只能放 ASCII） */
const RECORD_PASSWORD_HEADER = 'X-Record-Password';

function recordPasswordOf(request: Request): string {
  const raw = request.headers.get(RECORD_PASSWORD_HEADER) ?? '';
  try {
    return decodeURIComponent(raw);
  } catch {
    return raw;
  }
}

/** 同一個請求的紀錄組密碼只查一次 D1（密碼猜測限制和各路由都會用到） */
const recordCheckCache = new WeakMap<Request, Promise<boolean>>();

/** 帶的紀錄組密碼是否正確（沒帶 = false） */
function recordPasswordOk(request: Request, env: Env, projectId: string): Promise<boolean> {
  let cached = recordCheckCache.get(request);
  if (!cached) {
    const given = recordPasswordOf(request);
    cached = given ? checkRecordPassword(env.DB, projectId, given) : Promise.resolve(false);
    recordCheckCache.set(request, cached);
  }
  return cached;
}

/** 紀錄組：管理者，或帶了正確的紀錄組密碼 */
async function isRecorder(request: Request, env: Env, projectId: string): Promise<boolean> {
  if (isAdmin(request, env)) return true;
  return recordPasswordOk(request, env, projectId);
}

/**
 * N6 密碼猜測限制：請求帶了管理者密碼（Authorization）或紀錄組密碼（X-Record-Password）時，
 *   密碼錯 → 記一次失敗（IP＋範圍；10 分鐘內錯 20 次鎖 10 分鐘）；
 *   鎖定中 → 不論密碼對錯一律 429（不然猜對時回應會不同，等於沒鎖）。
 * 範圍：管理者密碼全站一組 → admin（含 /api/auth；換專案代碼也不能多猜）；紀錄組密碼每個專案一組 → p:<專案代碼>。
 * 沒帶密碼的請求不會呼叫 Durable Object；只有密碼錯誤才會寫入（不寫 D1）。
 * 回傳 429 回應，或 null = 繼續處理。
 */
async function guardCredentials(request: Request, env: Env, url: URL): Promise<Response | null> {
  const auth = request.headers.get('Authorization') ?? '';
  const bearer = auth.startsWith('Bearer ') ? auth.slice(7) : auth;
  let scope: GuardScope;
  let ok: boolean;
  if (bearer) {
    scope = 'admin';
    ok = isAdmin(request, env);
  } else {
    if (!recordPasswordOf(request)) return null;
    const pm = url.pathname.match(/^\/api\/projects\/([^/]+)\//);
    if (!pm || !ID_RE.test(pm[1])) return null;
    scope = `p:${pm[1]}`;
    ok = await recordPasswordOk(request, env, pm[1]);
  }
  const ip = clientIp(request);
  const lockMs = ok ? await guardCheck(env, scope, ip) : await guardFail(env, scope, ip, bearer || recordPasswordOf(request));
  return lockMs > 0 ? tooManyAttempts(lockMs) : null;
}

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

/**
 * 名單、抽籤、成績寫入成功後廣播（N5）：前端收到後重新讀取對應的資料。
 * 帶上目前的賽程版本號，舊版前端（只認得 updated）比對相同就不會重新下載賽程。
 * draft = 只動到還沒公布的成績（一般人不必重新讀取）。任何錯誤只記錄，不往外拋。
 */
function notifyData(env: Env, ctx: ExecutionContext, id: string, kind: DataKind, draft = false): void {
  ctx.waitUntil(
    (async () => {
      try {
        const updatedAt = await readVersion(env.DB, id);
        await roomFor(env, id).notifyData(updatedAt, kind, draft);
      } catch (err) {
        console.error('廣播更新失敗', err);
      }
    })(),
  );
}

async function handleApi(request: Request, env: Env, ctx: ExecutionContext, url: URL): Promise<Response> {
  // /api/health
  if (url.pathname === '/api/health') return json({ ok: true });

  // N6 密碼猜測限制：帶了密碼的請求先檢查（鎖定中 → 429）
  const limited = await guardCredentials(request, env, url);
  if (limited) return limited;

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
    return handleRoster(request, env, ctx, r[1], Boolean(r[2]));
  }

  // /api/projects/:id/draws（抽籤分組）、/api/projects/:id/draws/undo（復原上一次儲存）
  const d = url.pathname.match(/^\/api\/projects\/([^/]+)\/draws(\/undo)?$/);
  if (d) {
    if (!ID_RE.test(d[1])) return json({ error: 'not_found' }, 404);
    return handleDraws(request, env, ctx, d[1], Boolean(d[2]));
  }

  // 場地地圖：/api/projects/:id/venue-images（清單，含賽程的圖片）、/api/projects/:id/venue-images/:venueId/(venue|checkin)
  // 賽程的檢錄處地圖：/api/projects/:id/event-images/:eventId/checkin
  const vi = url.pathname.match(/^\/api\/projects\/([^/]+)\/venue-images(?:\/([^/]+)\/(venue|checkin))?$/);
  if (vi) {
    if (!ID_RE.test(vi[1])) return json({ error: 'not_found' }, 404);
    if (vi[2] === undefined) {
      if (request.method !== 'GET') return json({ error: 'method_not_allowed' }, 405);
      return json(await listImages(env.DB, vi[1]));
    }
    return handleImage(request, env, vi[1], 'venue', vi[2], vi[3]);
  }
  // 校園地圖（底圖）：/api/projects/:id/base-maps、/api/projects/:id/base-maps/:mapId
  const bm = url.pathname.match(/^\/api\/projects\/([^/]+)\/base-maps(?:\/([^/]+))?$/);
  if (bm) {
    if (!ID_RE.test(bm[1])) return json({ error: 'not_found' }, 404);
    if (bm[2] === undefined) {
      if (request.method !== 'GET') return json({ error: 'method_not_allowed' }, 405);
      return json({ maps: await listBaseMaps(env.DB, bm[1]) });
    }
    if (!ID_RE.test(bm[2])) return json({ error: 'not_found' }, 404);
    return handleBaseMap(request, env, url, bm[1], bm[2]);
  }
  const ei = url.pathname.match(/^\/api\/projects\/([^/]+)\/event-images\/([^/]+)\/(checkin)$/);
  if (ei) {
    if (!ID_RE.test(ei[1])) return json({ error: 'not_found' }, 404);
    return handleImage(request, env, ei[1], 'event', ei[2], ei[3]);
  }

  // 清除全部成績（docs/results.md；限管理者，紀錄組密碼不行）：
  //  GET  /api/projects/:id/results/clear       目前的筆數、上一次清除
  //  POST /api/projects/:id/results/clear       { confirm: '清除全部成績' } → 封存後刪除全部成績與成績單照片
  //  POST /api/projects/:id/results/clear/undo  復原上一次清除
  const rc = url.pathname.match(/^\/api\/projects\/([^/]+)\/results\/clear(?:\/(undo))?$/);
  if (rc) {
    if (!ID_RE.test(rc[1])) return json({ error: 'not_found' }, 404);
    const undo = rc[2] === 'undo';
    if (request.method !== 'POST' && (undo || request.method !== 'GET')) return json({ error: 'method_not_allowed' }, 405);
    if (!isAdmin(request, env)) return json({ error: 'unauthorized' }, 401);
    if (request.method === 'GET') return json(await readClearStatus(env.DB, rc[1]));
    if (undo) {
      const restored = await undoLastClear(env.DB, rc[1]);
      if (!restored) return json({ error: 'not_found', message: '沒有可以復原的清除紀錄' }, 404);
      notifyData(env, ctx, rc[1], 'results');
      return json({ ok: true, ...restored });
    }
    const body = await readJson(request);
    if (!body.ok) return json({ error: 'bad_json' }, 400);
    if ((body.body as { confirm?: unknown } | null)?.confirm !== CLEAR_CONFIRM_TEXT) {
      return json({ error: 'confirm_required', message: `請輸入「${CLEAR_CONFIRM_TEXT}」確認` }, 400);
    }
    const cleared = await clearAllResults(env.DB, rc[1]);
    notifyData(env, ctx, rc[1], 'results');
    return json({ ok: true, ...cleared });
  }

  // 成績登錄（docs/results.md）：
  //  /api/projects/:id/record-password、/api/projects/:id/record-check
  //  /api/projects/:id/results、/api/projects/:id/results/:unitId(/publish|/photos|/lanes)
  //  /api/projects/:id/photos/:photoId
  const rs = url.pathname.match(/^\/api\/projects\/([^/]+)\/(record-password|record-check|results|photos)(?:\/([^/]+)(?:\/(publish|photos|lanes))?)?$/);
  if (rs) {
    if (!ID_RE.test(rs[1])) return json({ error: 'not_found' }, 404);
    return handleResults(request, env, ctx, rs[1], rs[2] as ResultsRoute, rs[3], rs[4] as ResultsAction | undefined);
  }

  // /api/projects/:id/practice：把正式專案複製到練習場（<id>-practice），取代練習場原本的資料；限管理者。
  // :id 一定要是正式專案；沒有「練習場 → 正式專案」的功能。
  const pr = url.pathname.match(/^\/api\/projects\/([^/]+)\/practice$/);
  if (pr) {
    if (!ID_RE.test(pr[1])) return json({ error: 'not_found' }, 404);
    if (request.method !== 'POST' && request.method !== 'GET') return json({ error: 'method_not_allowed' }, 405);
    if (!isAdmin(request, env)) return json({ error: 'unauthorized' }, 401);
    if (isPracticeId(pr[1])) return json({ error: 'is_practice', message: '這已經是練習場，請在正式版建立練習場' }, 400);
    const practiceId = practiceIdOf(pr[1]);
    if (!practiceId) return json({ error: 'id_too_long', message: '專案代碼太長，無法建立練習場' }, 400);
    // GET：練習場是否已建立、上次建立／重設的時間（不寫入任何資料）
    if (request.method === 'GET') return json({ practiceId, ...(await readPracticeInfo(env.DB, practiceId)) });
    const result = await copyToPractice(env.DB, pr[1], practiceId);
    if (!result) return json({ error: 'not_found', message: '正式專案還沒有資料' }, 404);
    ctx.waitUntil(notifyRoom(env, practiceId, result.updatedAt));
    return json({ ok: true, ...result });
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
    if (!isAdmin(request, env)) return json({ error: 'unauthorized' }, 401);
    // 命名版本：PUT /api/projects/:id/snapshots/:snapshotId { name: string | null }
    if (request.method === 'PUT' && m[3] !== undefined) {
      let body: { name?: unknown };
      try {
        body = (await request.json()) as { name?: unknown };
      } catch {
        return json({ error: 'bad_json' }, 400);
      }
      const name = typeof body.name === 'string' ? body.name.trim() : body.name === null ? null : undefined;
      if (name === undefined || name === '' || (name !== null && name.length > MAX_SNAPSHOT_NAME)) {
        return json({ error: 'invalid_payload', message: `版本名稱要 1～${MAX_SNAPSHOT_NAME} 個字` }, 400);
      }
      return (await nameSnapshot(env.DB, id, Number(m[3]), name)) ? json({ ok: true }) : json({ error: 'not_found' }, 404);
    }
    if (request.method !== 'GET') return json({ error: 'method_not_allowed' }, 405);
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
      return json({ error: 'invalid_payload', message: describeIssues(parsed.error, body) }, 400);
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
    let rowsWritten: number;
    try {
      if (currentVersion !== null) await ensureInitialSnapshot(env.DB, id);
      ({ updatedAt, rowsWritten } = await writeProject(env.DB, id, parsed.data, { baseVersion, currentVersion }));
    } catch (err) {
      // 檢查之後、寫入之前剛好有其他裝置存檔：交易內的檢查會擋下來
      if (err instanceof VersionConflictError) return conflict();
      throw err;
    }
    // 通知所有連線中的裝置；廣播失敗不影響這次儲存（資料已寫入 D1）
    ctx.waitUntil(notifyRoom(env, id, updatedAt));
    return json({ ok: true, updatedAt, rowsWritten });
  }

  return json({ error: 'method_not_allowed' }, 405);
}

/** 選手名單：GET 所有人（依設定遮名）；PUT 依班級取代、POST /undo 復原，限管理者 */
async function handleRoster(request: Request, env: Env, ctx: ExecutionContext, id: string, undo: boolean): Promise<Response> {
  const admin = isAdmin(request, env);
  if (undo) {
    if (request.method !== 'POST') return json({ error: 'method_not_allowed' }, 405);
    if (!admin) return json({ error: 'unauthorized' }, 401);
    const result = await undoLastImport(env.DB, id);
    if (result) notifyData(env, ctx, id, 'roster');
    return result ? json({ ok: true, ...result }) : json({ error: 'nothing_to_undo', message: '沒有可以復原的匯入' }, 404);
  }
  if (request.method === 'GET') {
    const roster = await readRoster(env.DB, id, admin);
    // 管理者、紀錄組看全名（紀錄組讀不到匯入紀錄）；其他人依「姓名顯示方式」在伺服器端先遮好，不會把全名送到手機
    if (!admin && !(await isRecorder(request, env, id))) roster.entries = applyNameMode(roster.entries, nameModeOf({ rosterNameMode: await readNameMode(env.DB, id) }));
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
    notifyData(env, ctx, id, 'roster');
    return json({ ok: true, ...result });
  }
  return json({ error: 'method_not_allowed' }, 405);
}

/** 抽籤分組：GET 所有人（只有組別道次，沒有姓名）；PUT 依年級取代、POST /undo 復原，限管理者 */
async function handleDraws(request: Request, env: Env, ctx: ExecutionContext, id: string, undo: boolean): Promise<Response> {
  const admin = isAdmin(request, env);
  if (undo) {
    if (request.method !== 'POST') return json({ error: 'method_not_allowed' }, 405);
    if (!admin) return json({ error: 'unauthorized' }, 401);
    const result = await undoLastDrawSave(env.DB, id);
    if (result) notifyData(env, ctx, id, 'draws');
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
    const saved = await replaceDraws(env.DB, id, parsed.data.grade, parsed.data.codes);
    notifyData(env, ctx, id, 'draws');
    return json({ ok: true, ...saved });
  }
  return json({ error: 'method_not_allowed' }, 405);
}

/** 網址裡的場地／賽程 id（已解碼）；不合法 = null */
function ownerIdFromPath(raw: string): string | null {
  try {
    const id = decodeURIComponent(raw);
    return id && id.length <= 64 && !/\p{Cc}/u.test(id) ? id : null;
  } catch {
    return null;
  }
}

const OWNER_LABEL: Record<ImageOwner, string> = { venue: '場地', event: '賽程' };

/**
 * 一張場地地圖或賽程的檢錄處地圖：所有人都能看；上傳、刪除限管理者。
 *   GET    → 圖片
 *   PUT    → 上傳或取代（內容是圖片本身；JPEG、PNG、WebP，≤ 1.5 MB）；場地／賽程要已經存到雲端
 *   DELETE → 刪除
 */
async function handleImage(request: Request, env: Env, id: string, owner: ImageOwner, rawOwnerId: string, kind: string): Promise<Response> {
  const method = request.method;
  const ownerId = ownerIdFromPath(rawOwnerId);
  if (!ownerId) return json({ error: 'not_found' }, 404);

  if (method === 'GET') {
    const img = await readImage(env.DB, owner, id, ownerId, kind);
    if (!img) return json({ error: 'not_found' }, 404);
    return new Response(img.data, {
      headers: {
        'Content-Type': img.mime,
        'Content-Length': String(img.data.byteLength),
        'Cache-Control': 'public, max-age=300',
        'X-Content-Type-Options': 'nosniff',
      },
    });
  }
  if (method !== 'PUT' && method !== 'DELETE') return json({ error: 'method_not_allowed' }, 405);
  if (!isAdmin(request, env)) return json({ error: 'unauthorized' }, 401);

  if (method === 'DELETE') {
    const deleted = await deleteImage(env.DB, owner, id, ownerId, kind);
    return deleted ? json({ ok: true }) : json({ error: 'not_found' }, 404);
  }

  const body = await readImageBody(request);
  if (body instanceof Response) return body;
  const { type, data } = body;
  if (!(await ownerExists(env.DB, owner, id, ownerId))) {
    return json({ error: `no_${owner}`, message: `找不到這個${OWNER_LABEL[owner]}，請等賽程存到雲端後再上傳地圖` }, 404);
  }
  const saved = await putImage(env.DB, owner, id, ownerId, kind, type, data);
  const image = owner === 'venue' ? { venueId: ownerId, kind, ...saved } : { eventId: ownerId, kind, ...saved };
  return json({ ok: true, image });
}

const MAP_NAME_MAX = 40;

/** 讀圖片內容：檢查格式與大小；不合格時回傳錯誤回應 */
async function readImageBody(request: Request): Promise<{ type: string; data: ArrayBuffer } | Response> {
  const type = (request.headers.get('Content-Type') ?? '').split(';')[0].trim().toLowerCase();
  if (!(PHOTO_TYPES as readonly string[]).includes(type)) {
    return json({ error: 'bad_type', message: '地圖只接受 JPEG、PNG、WebP 圖片' }, 415);
  }
  const tooLarge = () => json({ error: 'too_large', message: '圖片太大（上限 1.5 MB）' }, 413);
  if (Number(request.headers.get('Content-Length') ?? 0) > MAX_PHOTO_BYTES) return tooLarge();
  const data = await request.arrayBuffer();
  if (data.byteLength > MAX_PHOTO_BYTES) return tooLarge();
  if (data.byteLength === 0) return json({ error: 'empty', message: '沒有圖片內容' }, 400);
  return { type, data };
}

/**
 * 一張校園地圖（底圖）：所有人都能看；上傳、改名、刪除限管理者。
 *   GET    → 圖片
 *   PUT    ?name=… → 上傳或取代（內容是圖片本身）；沒帶 name 時保留原名稱（新的叫「校園地圖」）
 *   PATCH  { name } → 改名稱
 *   DELETE → 刪除（用到這張圖的圈會失效，畫面改用上傳的圖片或不顯示地圖）
 */
async function handleBaseMap(request: Request, env: Env, url: URL, id: string, mapId: string): Promise<Response> {
  const method = request.method;
  if (method === 'GET') {
    const img = await readBaseMap(env.DB, id, mapId);
    if (!img) return json({ error: 'not_found' }, 404);
    return new Response(img.data, {
      headers: {
        'Content-Type': img.mime,
        'Content-Length': String(img.data.byteLength),
        'Cache-Control': 'public, max-age=300',
        'X-Content-Type-Options': 'nosniff',
      },
    });
  }
  if (method !== 'PUT' && method !== 'PATCH' && method !== 'DELETE') return json({ error: 'method_not_allowed' }, 405);
  if (!isAdmin(request, env)) return json({ error: 'unauthorized' }, 401);
  const badName = () => json({ error: 'invalid_payload', message: `地圖名稱需要 1～${MAP_NAME_MAX} 個字` }, 400);

  if (method === 'DELETE') {
    return (await deleteBaseMap(env.DB, id, mapId)) ? json({ ok: true }) : json({ error: 'not_found' }, 404);
  }
  if (method === 'PATCH') {
    const body = await readJson(request);
    if (!body.ok) return json({ error: 'bad_json' }, 400);
    const name = (body.body as { name?: unknown } | null)?.name;
    if (typeof name !== 'string' || !name.trim() || name.trim().length > MAP_NAME_MAX) return badName();
    return (await renameBaseMap(env.DB, id, mapId, name.trim())) ? json({ ok: true }) : json({ error: 'not_found' }, 404);
  }
  const rawName = url.searchParams.get('name');
  const name = rawName === null ? null : rawName.trim();
  if (name !== null && (!name || name.length > MAP_NAME_MAX)) return badName();
  const body = await readImageBody(request);
  if (body instanceof Response) return body;
  return json({ ok: true, map: await putBaseMap(env.DB, id, mapId, name, body.type, body.data) });
}

type ResultsRoute = 'record-password' | 'record-check' | 'results' | 'photos';
type ResultsAction = 'publish' | 'photos' | 'lanes';

const PHOTO_ID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

const PUBLISHED = { error: 'published', message: '已公布，只有管理者能修改' };

async function readJson(request: Request): Promise<{ ok: true; body: unknown } | { ok: false }> {
  try {
    return { ok: true, body: await request.json() };
  } catch {
    return { ok: false };
  }
}

/**
 * 成績登錄（見 docs/results.md）
 *   紀錄組（X-Record-Password 或管理者）：寫成績、上傳／刪除照片，但已公布的單位只有管理者能改
 *   管理者：公布、設定紀錄組密碼
 *   所有人：讀已公布的成績與照片
 */
async function handleResults(
  request: Request,
  env: Env,
  ctx: ExecutionContext,
  id: string,
  route: ResultsRoute,
  param: string | undefined,
  action: ResultsAction | undefined,
): Promise<Response> {
  const admin = isAdmin(request, env);
  const method = request.method;

  // 紀錄組密碼：管理者查看是否設定、設定或停用
  if (route === 'record-password') {
    if (param !== undefined) return json({ error: 'not_found' }, 404);
    if (method !== 'GET' && method !== 'PUT') return json({ error: 'method_not_allowed' }, 405);
    if (!admin) return json({ error: 'unauthorized' }, 401);
    if (method === 'GET') return json(await getRecordPasswordMeta(env.DB, id));
    const body = await readJson(request);
    if (!body.ok) return json({ error: 'bad_json' }, 400);
    const parsed = recordPasswordPutSchema.safeParse(body.body);
    if (!parsed.success) return json({ error: 'invalid_payload', message: '密碼需要 6～64 個字' }, 400);
    await setRecordPassword(env.DB, id, parsed.data.password);
    return json({ ok: true, ...(await getRecordPasswordMeta(env.DB, id)) });
  }

  // 檢查紀錄組密碼（不寫入任何資料）
  if (route === 'record-check') {
    if (param !== undefined) return json({ error: 'not_found' }, 404);
    if (method !== 'GET') return json({ error: 'method_not_allowed' }, 405);
    if (!(await recordPasswordOk(request, env, id))) {
      return json({ error: 'unauthorized', message: '紀錄組密碼不對，或管理者還沒有設定' }, 401);
    }
    return json({ ok: true });
  }

  // 照片：/photos/:photoId
  if (route === 'photos') {
    if (!param || action || !PHOTO_ID_RE.test(param)) return json({ error: 'not_found' }, 404);
    if (method === 'GET') {
      const photo = await readPhoto(env.DB, id, param);
      // 還沒公布的照片：不是紀錄組就當作不存在
      if (!photo || (photo.status !== 'published' && !(await isRecorder(request, env, id)))) return json({ error: 'not_found' }, 404);
      return new Response(photo.data, {
        headers: {
          'Content-Type': photo.mime,
          'Content-Length': String(photo.data.byteLength),
          'Cache-Control': photo.status === 'published' ? 'public, max-age=300' : 'private, no-store',
          'X-Content-Type-Options': 'nosniff',
        },
      });
    }
    if (method === 'DELETE') {
      if (!(await isRecorder(request, env, id))) return json({ error: 'unauthorized' }, 401);
      const info = await readPhotoInfo(env.DB, id, param);
      if (!info) return json({ error: 'not_found' }, 404);
      if (info.status === 'published' && !admin) return json(PUBLISHED, 403);
      await deletePhoto(env.DB, id, param);
      notifyData(env, ctx, id, 'results', info.status !== 'published');
      return json({ ok: true });
    }
    return json({ error: 'method_not_allowed' }, 405);
  }

  // 全部成績：一般人只拿到已公布的
  if (param === undefined) {
    if (method !== 'GET') return json({ error: 'method_not_allowed' }, 405);
    return json(await readResults(env.DB, id, await isRecorder(request, env, id)));
  }

  const unit = unitIdFromPath(param);
  if (!unit) return json({ error: 'not_found' }, 404);

  // 公布／取消公布：管理者
  if (action === 'publish') {
    if (method !== 'POST') return json({ error: 'method_not_allowed' }, 405);
    if (!admin) return json({ error: 'unauthorized' }, 401);
    const body = await readJson(request);
    if (!body.ok) return json({ error: 'bad_json' }, 400);
    const published = (body.body as { published?: unknown } | null)?.published;
    if (typeof published !== 'boolean') return json({ error: 'invalid_payload', message: 'published 要是 true 或 false' }, 400);
    const publishedUnit = await publishUnit(env.DB, id, unit.unitId, published);
    notifyData(env, ctx, id, 'results');
    return json({ ok: true, unit: publishedUnit });
  }

  // 公布／取消公布決賽道次：管理者（決賽抽籤、確認後才讓導師看到組道；見 docs/results.md）
  if (action === 'lanes') {
    if (method !== 'POST') return json({ error: 'method_not_allowed' }, 405);
    if (!admin) return json({ error: 'unauthorized' }, 401);
    const body = await readJson(request);
    if (!body.ok) return json({ error: 'bad_json' }, 400);
    const published = (body.body as { published?: unknown } | null)?.published;
    if (typeof published !== 'boolean') return json({ error: 'invalid_payload', message: 'published 要是 true 或 false' }, 400);
    const res = await publishFinalLanes(env.DB, id, unit.unitId, published);
    if (!res.ok) {
      return res.error === 'not_final'
        ? json({ error: 'not_final', message: '只有決賽可以公布道次' }, 400)
        : json({ error: 'not_found', message: '這個決賽還沒有名單，請先抽籤並儲存' }, 404);
    }
    // 預賽已公布：導師的年級賽程（finalLanes）會變，一般人也要重新讀取；不然只通知紀錄組、管理者
    notifyData(env, ctx, id, 'results', !res.affectsPublic);
    return json({ ok: true, unit: res.unit });
  }

  // 寫成績、上傳照片：紀錄組；已公布只有管理者
  const expectedMethod = action === 'photos' ? 'POST' : 'PUT';
  if (method !== expectedMethod) return json({ error: 'method_not_allowed' }, 405);
  if (!(await isRecorder(request, env, id))) return json({ error: 'unauthorized' }, 401);
  const by = admin ? 'admin' : 'record';
  if (!admin && (await unitStatus(env.DB, id, unit.unitId)) === 'published') return json(PUBLISHED, 403);

  if (action === 'photos') {
    const type = (request.headers.get('Content-Type') ?? '').split(';')[0].trim().toLowerCase();
    if (!(PHOTO_TYPES as readonly string[]).includes(type)) {
      return json({ error: 'bad_type', message: '照片只接受 JPEG、PNG、WebP' }, 415);
    }
    const tooLarge = () => json({ error: 'too_large', message: '照片太大（上限 1.5 MB）' }, 413);
    if (Number(request.headers.get('Content-Length') ?? 0) > MAX_PHOTO_BYTES) return tooLarge();
    const data = await request.arrayBuffer();
    if (data.byteLength > MAX_PHOTO_BYTES) return tooLarge();
    if (data.byteLength === 0) return json({ error: 'empty', message: '沒有照片內容' }, 400);
    const result = await addPhoto(env.DB, id, unit.unitId, type, data, by);
    if ('error' in result) return json({ error: 'too_many_photos', message: '這個單位的照片太多了，請先刪掉不要的' }, 400);
    // 紀錄組只能傳到未公布的單位；管理者可能傳到已公布的，當作一般人也要更新
    notifyData(env, ctx, id, 'results', !admin);
    return json({ ok: true, id: result.id, unitUpdatedAt: result.unitUpdatedAt });
  }

  const body = await readJson(request);
  if (!body.ok) return json({ error: 'bad_json' }, 400);
  const parsed = resultPutSchema(unit.grade).safeParse(body.body);
  if (!parsed.success) return json({ error: 'invalid_payload', message: describeIssues(parsed.error) }, 400);
  // X-Base-Version：裝置看到的單位版本（updatedAt；沒有這個單位 = none）。沒帶 = 舊版前端，不檢查
  const base = parseUnitBaseVersion(request.headers.get(BASE_VERSION_HEADER));
  if (base === 'invalid') return json({ error: 'bad_base_version', message: 'X-Base-Version 格式不對' }, 400);
  const written = await writeUnit(env.DB, id, unit.unitId, parsed.data, by, base);
  if (written.ok) {
    // 草稿只通知紀錄組、管理者；但預賽已公布、道次也已公布的決賽（組道公開在 finalLanes）一般人也要更新
    const draft = written.unit.status !== 'published' && !(await draftAffectsPublic(env.DB, id, unit.unitId));
    notifyData(env, ctx, id, 'results', draft);
    return json({ ok: true, unit: written.unit });
  }
  if (written.error === 'published') return json(PUBLISHED, 403);
  return json({ error: 'conflict', message: '其他人剛存過這個項目，這次沒有存進去', unit: written.unit }, 409);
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
// Durable Object：密碼猜測限制（N6），每個 IP＋範圍一個
export { LoginGuard } from './login-guard.ts';
