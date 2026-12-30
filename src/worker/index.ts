import { z } from 'zod';
import { projectDataSchema } from '../shared/schema.ts';
import { BODY_LIMITS, parseJsonBody, readJsonBody } from './body.ts';
import { handleAttachment, handleAttachmentAdmin } from './attachments.ts';
import {
  DataCheckError,
  ensureInitialSnapshot,
  listSnapshots,
  MAX_SNAPSHOT_NAME,
  nameSnapshot,
  readProjectCached,
  readSnapshot,
  readVersion,
  saveRejected,
  VersionConflictError,
  writeProject,
} from './db.ts';
import { BASE_VERSION_HEADER, UPDATED_AT_HEADER, type Env } from './env.ts';
import { googleSheetCsvUrl, readNameMode, readRosterCached, readRosterVersion, replaceRoster, rosterPutSchema, undoLastImport } from './roster.ts';
import { applyNameMode, nameModeOf, type RosterEntry } from '../shared/roster.ts';
import { drawsPublishSchema, drawsPutSchema, readDrawsCached, readDrawsVersion, replaceDraws, setDrawPublished, undoLastDrawSave } from './draws.ts';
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
  readResultsCached,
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
import { handleBackups } from './fullBackup.ts';
import { readIntegrityIssues } from './integrity.ts';
import { checkAwardToken, createAwardLink, disableAwardLink, getAwardLinkMeta, readAwardList } from './awardLink.ts';
import { AWARD_TOKEN_HEADER } from '../shared/awardList.ts';
import { adminWho, listChanges, logChange, saveLogStatements } from './changeLog.ts';
import { cleanLabel, DEVICE_NAME_HEADER, MAX_DEVICE_NAME, MAX_RESTORE_LABEL, prepChangeActor, RESTORE_FROM_HEADER } from '../shared/changeLog.ts';
import { clientIp, guardCheck, guardFail, tooManyAttempts, type GuardScope } from './login-guard.ts';
import type { DataKind } from '../shared/realtime.ts';
import { ADMIN_ACTOR, prepOpSchema, prepPasswordPutSchema, RECORD_GROUP_ID, type PrepActor } from '../shared/prepTodos.ts';
import {
  applyPrepOpToDb,
  checkPrepPassword,
  getPrepPasswordMeta,
  readPrepGroups,
  readPrepTodos,
  readStaffConfig,
  setPrepPassword,
} from './prep.ts';
import { jobOwner, jobsOfGroup, settingsKeysOf, settingsPatchSchema, type StaffConfig, type StaffJobId } from '../shared/staffJobs.ts';
import { patchSettings } from './settingsPatch.ts';
import { applyAwardOp, readAwardProgress } from './awardProgress.ts';
import { awardOpSchema } from '../shared/awardProgress.ts';
import { cachedMetrics } from './usage.ts';
import { askAssistant, MAX_ASSISTANT_MESSAGE } from './assistant.ts';

const assistantBodySchema = z.object({ message: z.string().trim().min(1, { message: '請輸入要改什麼' }).max(MAX_ASSISTANT_MESSAGE, { message: `最多 ${MAX_ASSISTANT_MESSAGE} 個字` }) });
import type { UsageReport } from '../shared/usage.ts';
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

/** 異動紀錄的裝置名稱（X-Device-Name；使用者自己取的，最多 30 字；沒帶 = null，畫面顯示「未命名裝置」） */
const deviceOf = (request: Request): string | null => cleanLabel(request.headers.get(DEVICE_NAME_HEADER), MAX_DEVICE_NAME);
/** 管理者做的動作（目前寫異動紀錄的動作都限管理者） */
const adminChange = (request: Request) => adminWho(deviceOf(request));

/** 記錄組密碼的標頭；前端用 encodeURIComponent 編碼（標頭只能放 ASCII） */
const RECORD_PASSWORD_HEADER = 'X-Record-Password';

function recordPasswordOf(request: Request): string {
  const raw = request.headers.get(RECORD_PASSWORD_HEADER) ?? '';
  try {
    return decodeURIComponent(raw);
  } catch {
    return raw;
  }
}

/** 同一個請求的記錄組密碼只查一次 D1（密碼猜測限制和各路由都會用到） */
const recordCheckCache = new WeakMap<Request, Promise<boolean>>();

/** 帶的記錄組密碼是否正確（沒帶 = false） */
function recordPasswordOk(request: Request, env: Env, projectId: string): Promise<boolean> {
  let cached = recordCheckCache.get(request);
  if (!cached) {
    const given = recordPasswordOf(request);
    cached = given ? checkRecordPassword(env.DB, projectId, given) : Promise.resolve(false);
    recordCheckCache.set(request, cached);
  }
  return cached;
}

/** 賽前準備的組別密碼標頭（組別 id、密碼；密碼用 encodeURIComponent 編碼） */
const PREP_GROUP_HEADER = 'X-Prep-Group';
const PREP_PASSWORD_HEADER = 'X-Prep-Password';

function prepCredentialOf(request: Request): { groupId: string; password: string } | null {
  const groupId = request.headers.get(PREP_GROUP_HEADER) ?? '';
  const raw = request.headers.get(PREP_PASSWORD_HEADER) ?? '';
  if (!groupId || !raw) return null;
  let password = raw;
  try {
    password = decodeURIComponent(raw);
  } catch {
    // 保留原字串
  }
  return { groupId, password };
}

/** 同一個請求的組別密碼只查一次 D1 */
const prepCheckCache = new WeakMap<Request, Promise<boolean>>();

/** 帶的組別密碼是否正確（組別要還在設定裡；沒帶 = false） */
function prepPasswordOk(request: Request, env: Env, projectId: string): Promise<boolean> {
  let cached = prepCheckCache.get(request);
  if (!cached) {
    const cred = prepCredentialOf(request);
    cached =
      cred && ID_RE.test(cred.groupId)
        ? (async () =>
            (await readPrepGroups(env.DB, projectId)).some((g) => g.id === cred.groupId) &&
            checkPrepPassword(env.DB, projectId, cred.groupId, cred.password))()
        : Promise.resolve(false);
    prepCheckCache.set(request, cached);
  }
  return cached;
}

/**
 * 賽前準備：誰在看。null = 沒有權限（導師、工作人員、裁判看不到）。
 * who = 'admin'（管理者）、組別 id（組別密碼；記錄組密碼 = 記錄組，前提是設定裡還有記錄組）、
 * 或 null（記錄組密碼但設定裡已經沒有記錄組：只能看）。
 */
async function prepViewer(request: Request, env: Env, projectId: string): Promise<{ who: PrepActor | null } | null> {
  if (isAdmin(request, env)) return { who: ADMIN_ACTOR };
  if (await prepPasswordOk(request, env, projectId)) return { who: prepCredentialOf(request)!.groupId };
  if (await recordPasswordOk(request, env, projectId)) {
    const hasRecord = (await readPrepGroups(env.DB, projectId)).some((g) => g.id === RECORD_GROUP_ID);
    return { who: hasRecord ? RECORD_GROUP_ID : null };
  }
  return null;
}

// ---- P6 分工：各組依管理者的分工設定使用後台的工作（見 shared/staffJobs.ts） ----

/**
 * 用組別密碼登入的組別 id：組別密碼（X-Prep-Group／X-Prep-Password；記錄組可以用記錄組密碼）
 * 或舊的記錄組密碼標頭（X-Record-Password = 記錄組）；都沒有 = null
 */
async function staffGroupOf(request: Request, env: Env, projectId: string): Promise<string | null> {
  if (await prepPasswordOk(request, env, projectId)) return prepCredentialOf(request)!.groupId;
  if (await recordPasswordOk(request, env, projectId)) return RECORD_GROUP_ID;
  return null;
}

/** 同一個請求的分工設定只讀一次 */
const staffConfigCache = new WeakMap<Request, Promise<StaffConfig>>();
function staffConfigOf(request: Request, env: Env, projectId: string): Promise<StaffConfig> {
  let cached = staffConfigCache.get(request);
  if (!cached) {
    cached = readStaffConfig(env.DB, projectId);
    staffConfigCache.set(request, cached);
  }
  return cached;
}

/** 這個請求的身分負責哪些工作：管理者 = 'admin'（全部）；沒登入 = [] */
async function staffJobsOf(request: Request, env: Env, projectId: string): Promise<StaffJobId[] | 'admin'> {
  if (isAdmin(request, env)) return 'admin';
  const group = await staffGroupOf(request, env, projectId);
  if (!group) return [];
  return jobsOfGroup(await staffConfigOf(request, env, projectId), group);
}

/** 能不能做這個工作：管理者，或分工設定裡負責這個工作的那一組 */
async function canDoJob(request: Request, env: Env, projectId: string, job: StaffJobId): Promise<boolean> {
  if (isAdmin(request, env)) return true;
  const group = await staffGroupOf(request, env, projectId);
  return group !== null && jobOwner(await staffConfigOf(request, env, projectId), job) === group;
}

/** 負責任何一個工作（看得到全名、還沒公布的成績）：管理者或有分到工作的組別 */
async function hasAnyJob(request: Request, env: Env, projectId: string, jobs?: readonly StaffJobId[]): Promise<boolean> {
  const mine = await staffJobsOf(request, env, projectId);
  if (mine === 'admin') return true;
  return jobs ? mine.some((j) => jobs.includes(j)) : mine.length > 0;
}

/** 異動紀錄的身分：管理者，或用組別密碼的那一組 */
async function changeActorOf(request: Request, env: Env, projectId: string) {
  if (isAdmin(request, env)) return adminChange(request);
  const group = await staffGroupOf(request, env, projectId);
  return { actor: group ? prepChangeActor(group) : 'unknown', device: deviceOf(request) };
}

/** 成績登錄：管理者，或負責「成績登錄」的那一組 */
function isRecorder(request: Request, env: Env, projectId: string): Promise<boolean> {
  return canDoJob(request, env, projectId, 'record');
}

/** 看得到還沒公布的成績、照片：成績登錄、成績公布、表格列印這三個工作 */
const DRAFT_JOBS: readonly StaffJobId[] = ['record', 'awards', 'tables'];

/** 密碼猜測限制用的專案代碼：網址 /api/projects/:id/…，或 /api/sheet?project=:id（各組匯入名單）；陣列第 2 個是代碼 */
function guardProjectOf(url: URL): [string, string] | null {
  const pm = url.pathname.match(/^\/api\/projects\/([^/]+)\//);
  if (pm) return [pm[0], pm[1]];
  const p = url.pathname === '/api/sheet' ? url.searchParams.get('project') : null;
  return p ? ['', p] : null;
}

/**
 * N6 密碼猜測限制：請求帶了管理者密碼（Authorization）或記錄組密碼（X-Record-Password）時，
 *   密碼錯 → 記一次失敗（IP＋範圍；10 分鐘內錯 20 次鎖 10 分鐘）；
 *   鎖定中 → 不論密碼對錯一律 429（不然猜對時回應會不同，等於沒鎖）。
 * 範圍：管理者密碼全站一組 → admin（含 /api/auth；換專案代碼也不能多猜）；記錄組密碼每個專案一組 → p:<專案代碼>。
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
  } else if (recordPasswordOf(request)) {
    const pm = guardProjectOf(url);
    if (!pm || !ID_RE.test(pm[1])) return null;
    scope = `p:${pm[1]}`;
    ok = await recordPasswordOk(request, env, pm[1]);
  } else {
    // 賽前準備的組別密碼：自己的範圍，錯的次數不和記錄組密碼混在一起；同一個錯密碼重複送只算一次
    const cred = prepCredentialOf(request);
    if (!cred) return null;
    const pm = guardProjectOf(url);
    if (!pm || !ID_RE.test(pm[1])) return null;
    const prepScope: GuardScope = `prep:${pm[1]}`;
    const ip = clientIp(request);
    const good = await prepPasswordOk(request, env, pm[1]);
    const lockMs = good ? await guardCheck(env, prepScope, ip) : await guardFail(env, prepScope, ip, `${cred.groupId}:${cred.password}`);
    return lockMs > 0 ? tooManyAttempts(lockMs) : null;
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
    // 管理者；或負責「選手名單」的組別（帶 ?project=<專案代碼>）
    const sheetProject = url.searchParams.get('project') ?? '';
    const sheetOk = isAdmin(request, env) || (ID_RE.test(sheetProject) && (await canDoJob(request, env, sheetProject, 'roster')));
    if (!sheetOk) return json({ error: 'unauthorized' }, 401);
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

  // 道次表／選手名單附件（R2；src/worker/attachments.ts）：
  //  GET /api/projects/:id/attachments/:attId（所有人）、PUT（限管理者）
  //  GET /api/attachments（列出全部，限管理者）、POST /api/attachments/cleanup（清理沒用到的，限管理者）
  const at = url.pathname.match(/^\/api\/projects\/([^/]+)\/attachments\/([^/]+)$/);
  if (at) {
    if (!ID_RE.test(at[1])) return json({ error: 'not_found' }, 404);
    return handleAttachment(request, { bucket: env.ATTACHMENTS, admin: isAdmin(request, env) }, at[1], at[2], url);
  }
  if (url.pathname === '/api/attachments' || url.pathname === '/api/attachments/cleanup') {
    const deps = { bucket: env.ATTACHMENTS, admin: isAdmin(request, env), db: env.DB };
    return handleAttachmentAdmin(request, deps, url.pathname.endsWith('/cleanup'), url);
  }

  // 後台「系統 → 用量」（限管理者）：Cloudflare 免費額度用了多少＋這個專案的線上人數。不讀 D1（src/worker/usage.ts）
  const us = url.pathname.match(/^\/api\/projects\/([^/]+)\/usage$/);
  if (us && request.method === 'GET') {
    if (!ID_RE.test(us[1])) return json({ error: 'not_found' }, 404);
    if (!isAdmin(request, env)) return json({ error: 'unauthorized' }, 401);
    const [metrics, online] = await Promise.all([
      cachedMetrics(env),
      roomFor(env, us[1])
        .presence()
        .catch(() => null),
    ]);
    const report: UsageReport = { ...metrics, online };
    return json(report);
  }

  // 後台「AI 小助手」（限管理者）：只提出要改哪些設定，不寫入（src/worker/assistant.ts）
  const ai = url.pathname.match(/^\/api\/projects\/([^/]+)\/assistant$/);
  if (ai) {
    if (!ID_RE.test(ai[1])) return json({ error: 'not_found' }, 404);
    if (request.method !== 'POST') return json({ error: 'method_not_allowed' }, 405);
    if (!isAdmin(request, env)) return json({ error: 'unauthorized' }, 401);
    const parsed = await parseJsonBody(request, assistantBodySchema, BODY_LIMITS.small);
    if (parsed instanceof Response) return parsed;
    const result = await askAssistant(env, ai[1], parsed.data.message);
    return result.ok ? json(result.proposal) : json({ error: 'assistant_failed', message: result.message }, result.status);
  }

  // /api/projects/:id/roster（選手名單）、/api/projects/:id/roster/undo（復原上一次匯入）
  const r = url.pathname.match(/^\/api\/projects\/([^/]+)\/roster(\/undo)?$/);
  if (r) {
    if (!ID_RE.test(r[1])) return json({ error: 'not_found' }, 404);
    return handleRoster(request, env, ctx, r[1], Boolean(r[2]));
  }

  // 賽前準備（後台「賽前準備」頁；導師、工作人員、裁判看不到）：
  //  GET /api/projects/:id/prep-todos                 待辦清單＋我是誰（管理者、組別 id；只能看 = null）
  //  PUT /api/projects/:id/prep-todos                 一次一個動作 { op: add | toggle | edit | delete, … }
  //  GET /api/projects/:id/prep-passwords             各組是否設定了密碼（限管理者）
  //  PUT /api/projects/:id/prep-passwords/:groupId    設定或停用某一組的密碼 { password: string | null }（限管理者）
  const pp = url.pathname.match(/^\/api\/projects\/([^/]+)\/(prep-todos|prep-passwords)(?:\/([^/]+))?$/);
  if (pp) {
    if (!ID_RE.test(pp[1])) return json({ error: 'not_found' }, 404);
    return handlePrep(request, env, ctx, pp[1], pp[2] as 'prep-todos' | 'prep-passwords', pp[3]);
  }

  // P11 頒獎進度：GET 管理者、有分到工作的組別；PUT 一次一個動作：點名限管理者與頒獎・司令台、頒獎點名、成績公布的組別，其他動作不含頒獎點名
  const ap = url.pathname.match(/^\/api\/projects\/([^/]+)\/award-progress$/);
  if (ap) {
    if (!ID_RE.test(ap[1])) return json({ error: 'not_found' }, 404);
    const id = ap[1];
    if (request.method === 'GET') {
      if (!(await hasAnyJob(request, env, id))) return json({ error: 'unauthorized' }, 401);
      return json({ units: await readAwardProgress(env.DB, id) });
    }
    if (request.method !== 'PUT') return json({ error: 'method_not_allowed' }, 405);
    const parsed = await parseJsonBody(request, awardOpSchema, BODY_LIMITS.small);
    if (parsed instanceof Response) return parsed;
    // 點名（到了）、點名確定放進待頒、排待頒順序：頒獎點名（檢錄）的組別也可以；開始頒、頒完、重來：司儀（頒獎・司令台）、成績公布的組別
    const checkin = parsed.data.op === 'arrived' || parsed.data.op === 'ready' || parsed.data.op === 'queue';
    const allowed: StaffJobId[] = checkin ? ['ceremony', 'awards', 'awardCall'] : ['ceremony', 'awards'];
    if (!(await hasAnyJob(request, env, id, allowed))) return json({ error: 'unauthorized' }, 401);
    const who = isAdmin(request, env) ? ADMIN_ACTOR : ((await staffGroupOf(request, env, id)) ?? 'unknown');
    await applyAwardOp(env.DB, id, parsed.data, who, Date.now());
    notifyData(env, ctx, id, 'awards', true);
    return json({ ok: true, units: await readAwardProgress(env.DB, id) });
  }

  // /api/projects/:id/draws（抽籤分組）、/draws/undo（復原上一次儲存）、/draws/publish（依年級公布給導師）
  const d = url.pathname.match(/^\/api\/projects\/([^/]+)\/draws(?:\/(undo|publish))?$/);
  if (d) {
    if (!ID_RE.test(d[1])) return json({ error: 'not_found' }, 404);
    return handleDraws(request, env, ctx, d[1], (d[2] as 'undo' | 'publish' | undefined) ?? null);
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

  // 清除全部成績（docs/results.md；限管理者，記錄組密碼不行）：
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
      await logChange(env.DB, rc[1], adminChange(request), { type: 'results-clear-undo', units: restored.units, photos: restored.photos });
      notifyData(env, ctx, rc[1], 'results');
      return json({ ok: true, ...restored });
    }
    const body = await readJsonBody(request, BODY_LIMITS.small);
    if (body instanceof Response) return body;
    if ((body.body as { confirm?: unknown } | null)?.confirm !== CLEAR_CONFIRM_TEXT) {
      return json({ error: 'confirm_required', message: `請輸入「${CLEAR_CONFIRM_TEXT}」確認` }, 400);
    }
    const cleared = await clearAllResults(env.DB, rc[1]);
    if (cleared.clearId !== null) {
      await logChange(env.DB, rc[1], adminChange(request), { type: 'results-clear', units: cleared.units, photos: cleared.photos });
    }
    notifyData(env, ctx, rc[1], 'results');
    return json({ ok: true, ...cleared });
  }

  // 獎狀名單連結（給印獎狀的老師，見 awardLink.ts）：
  //  GET    /api/projects/:id/award-link   連結狀態（限管理者）
  //  POST   /api/projects/:id/award-link   產生或換一個連結，回傳連結代碼（限管理者；舊連結馬上失效）
  //  DELETE /api/projects/:id/award-link   停用（限管理者）
  //  GET    /api/projects/:id/award-list   頒獎名單（X-Award-Token 標頭帶連結代碼；不用登入，只讀）
  const al = url.pathname.match(/^\/api\/projects\/([^/]+)\/(award-link|award-list)$/);
  if (al) {
    if (!ID_RE.test(al[1])) return json({ error: 'not_found' }, 404);
    return al[2] === 'award-list' ? handleAwardList(request, env, url, al[1]) : handleAwardLink(request, env, al[1]);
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

  // 一鍵備份（src/worker/fullBackup.ts；限管理者）：POST／GET /api/projects/:id/backups、GET /api/projects/:id/backups/:name
  const bk = url.pathname.match(/^\/api\/projects\/([^/]+)\/backups(?:\/([^/]+))?$/);
  if (bk) {
    if (!ID_RE.test(bk[1])) return json({ error: 'not_found' }, 404);
    return handleBackups(request, { db: env.DB, bucket: env.ATTACHMENTS, admin: isAdmin(request, env) }, bk[1], bk[2]);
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
  //  /api/projects/:id/integrity（資料完整性檢查）
  //  /api/projects/:id/changes?before=<id>&limit=50（異動紀錄）
  const m = url.pathname.match(/^\/api\/projects\/([^/]+)(?:\/(version|ws|snapshots|integrity|changes|settings)(?:\/(\d{1,15}))?)?$/);
  if (!m || !ID_RE.test(m[1])) return json({ error: 'not_found' }, 404);
  const id = m[1];
  const sub = m[2] as 'version' | 'ws' | 'snapshots' | 'integrity' | 'changes' | 'settings' | undefined;
  if (m[3] !== undefined && sub !== 'snapshots') return json({ error: 'not_found' }, 404);

  // P6：各組改自己頁面上的設定 PATCH /api/projects/:id/settings { settings: { 欄位: 值 | null } }
  // 管理者可以改任何設定（contact 除外）；各組只能改分到的工作用到的設定（shared/staffJobs.ts 的 JOB_SETTINGS）
  if (sub === 'settings') {
    if (request.method !== 'PATCH') return json({ error: 'method_not_allowed' }, 405);
    const jobs = await staffJobsOf(request, env, id);
    if (jobs !== 'admin' && jobs.length === 0) return json({ error: 'unauthorized' }, 401);
    const parsed = await parseJsonBody(request, settingsPatchSchema, BODY_LIMITS.small * 16);
    if (parsed instanceof Response) return parsed;
    const patch = parsed.data.settings;
    if (jobs !== 'admin') {
      const allowed = settingsKeysOf(jobs);
      const denied = Object.keys(patch).filter((k) => !allowed.has(k));
      if (denied.length) return json({ error: 'forbidden', message: '這一組不能改這個設定，請找管理者' }, 403);
    }
    const result = await patchSettings(env.DB, id, patch);
    if (!result.ok) return json({ error: result.error, message: result.message }, result.status);
    await logChange(env.DB, id, await changeActorOf(request, env, id), { type: 'settings-patch', keys: Object.keys(patch) });
    ctx.waitUntil(notifyRoom(env, id, result.updatedAt));
    return json({ ok: true, updatedAt: result.updatedAt });
  }

  // 版本紀錄：只有管理者可以看（內容是完整資料）
  if (sub === 'snapshots') {
    if (!isAdmin(request, env)) return json({ error: 'unauthorized' }, 401);
    // 命名版本：PUT /api/projects/:id/snapshots/:snapshotId { name: string | null }
    if (request.method === 'PUT' && m[3] !== undefined) {
      const parsed = await parseJsonBody(request, snapshotNameSchema, BODY_LIMITS.small, `版本名稱要 1～${MAX_SNAPSHOT_NAME} 個字`);
      if (parsed instanceof Response) return parsed;
      const { name } = parsed.data;
      return (await nameSnapshot(env.DB, id, Number(m[3]), name)) ? json({ ok: true }) : json({ error: 'not_found' }, 404);
    }
    if (request.method !== 'GET') return json({ error: 'method_not_allowed' }, 405);
    if (m[3] === undefined) return json({ snapshots: await listSnapshots(env.DB, id) });
    const snap = await readSnapshot(env.DB, id, Number(m[3]));
    return snap ? json(snap) : json({ error: 'not_found' }, 404);
  }

  // 異動紀錄（誰、什麼時候、改了什麼）：只讀，限管理者；新的在前，before = 載入更多（只列流水號比它小的）
  if (sub === 'changes') {
    if (request.method !== 'GET') return json({ error: 'method_not_allowed' }, 405);
    if (!isAdmin(request, env)) return json({ error: 'unauthorized' }, 401);
    const before = url.searchParams.get('before');
    const limit = url.searchParams.get('limit');
    if ((before !== null && !/^\d{1,15}$/.test(before)) || (limit !== null && !/^\d{1,3}$/.test(limit))) {
      return json({ error: 'bad_request', message: 'before、limit 要是數字' }, 400);
    }
    return json(await listChanges(env.DB, id, before === null ? null : Number(before), limit === null ? undefined : Number(limit)));
  }

  // 資料完整性檢查（賽前檢查清單用）：指到已刪除比賽日、場地的賽程；只讀，限管理者
  if (sub === 'integrity') {
    if (request.method !== 'GET') return json({ error: 'method_not_allowed' }, 405);
    if (!isAdmin(request, env)) return json({ error: 'unauthorized' }, 401);
    return json({ issues: await readIntegrityIssues(env.DB, id) });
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
    return json(await readProjectCached(env.DB, id));
  }

  if (request.method === 'PUT' && !sub) {
    if (!isAdmin(request, env)) return json({ error: 'unauthorized' }, 401);

    const parsed = await parseJsonBody(request, projectDataSchema, BODY_LIMITS.project);
    if (parsed instanceof Response) return parsed;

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
      // 異動紀錄：和存檔前比對，有變動才在同一個交易裡寫 1 列（還原版本時前端帶 X-Restore-From）
      const restoredFrom = cleanLabel(request.headers.get(RESTORE_FROM_HEADER), MAX_RESTORE_LABEL);
      const log = saveLogStatements(env.DB, id, adminChange(request), restoredFrom);
      ({ updatedAt, rowsWritten } = await writeProject(env.DB, id, parsed.data, { baseVersion, currentVersion, log }));
    } catch (err) {
      // 檢查之後、寫入之前剛好有其他裝置存檔：交易內的檢查會擋下來
      if (err instanceof VersionConflictError) return conflict();
      // 資料庫觸發器擋下（Zod 漏掉的錯誤資料）：整批已回復，回 400 讓前端顯示原因
      if (err instanceof DataCheckError) return json({ error: 'invalid_payload', message: err.message }, 400);
      throw err;
    }
    // 通知所有連線中的裝置；廣播失敗不影響這次儲存（資料已寫入 D1）
    ctx.waitUntil(notifyRoom(env, id, updatedAt));
    return json({ ok: true, updatedAt, rowsWritten });
  }

  return json({ error: 'method_not_allowed' }, 405);
}

/** 賽前準備：各組待辦（一次一個動作，權限檢查在 prep.ts 的 SQL 裡）與組別密碼 */
async function handlePrep(
  request: Request,
  env: Env,
  ctx: ExecutionContext,
  id: string,
  route: 'prep-todos' | 'prep-passwords',
  param: string | undefined,
): Promise<Response> {
  const method = request.method;
  if (route === 'prep-passwords') {
    if (method !== 'GET' && method !== 'PUT') return json({ error: 'method_not_allowed' }, 405);
    if (!isAdmin(request, env)) return json({ error: 'unauthorized' }, 401);
    if (method === 'GET') {
      if (param !== undefined) return json({ error: 'not_found' }, 404);
      return json({ groups: await getPrepPasswordMeta(env.DB, id) });
    }
    if (param === undefined || !ID_RE.test(param) || param === ADMIN_ACTOR) return json({ error: 'not_found' }, 404);
    const parsed = await parseJsonBody(request, prepPasswordPutSchema, BODY_LIMITS.small, '密碼需要 6～64 個字');
    if (parsed instanceof Response) return parsed;
    await setPrepPassword(env.DB, id, param, parsed.data.password);
    return json({ ok: true, groups: await getPrepPasswordMeta(env.DB, id) });
  }

  if (param !== undefined) return json({ error: 'not_found' }, 404);
  if (method !== 'GET' && method !== 'PUT') return json({ error: 'method_not_allowed' }, 405);
  const viewer = await prepViewer(request, env, id);
  if (!viewer) return json({ error: 'unauthorized', message: '需要管理者密碼、記錄組密碼或各組的密碼' }, 401);
  if (method === 'GET') return json({ todos: await readPrepTodos(env.DB, id), who: viewer.who });

  if (viewer.who === null) return json({ error: 'forbidden', message: '只能看，不能修改' }, 403);
  const parsed = await parseJsonBody(request, prepOpSchema, BODY_LIMITS.small);
  if (parsed instanceof Response) return parsed;
  const result = await applyPrepOpToDb(env.DB, id, parsed.data, viewer.who, Date.now());
  if (!result.ok) return json({ error: result.error, message: result.message }, result.status);
  notifyData(env, ctx, id, 'prep');
  return json({ ok: true, todos: await readPrepTodos(env.DB, id), who: viewer.who });
}

/** 獎狀名單連結：管理者產生、換新、停用（連結代碼只在產生時回傳一次） */
async function handleAwardLink(request: Request, env: Env, id: string): Promise<Response> {
  const method = request.method;
  if (method !== 'GET' && method !== 'POST' && method !== 'DELETE') return json({ error: 'method_not_allowed' }, 405);
  if (!isAdmin(request, env)) return json({ error: 'unauthorized' }, 401);
  if (method === 'GET') return json(await getAwardLinkMeta(env.DB, id));
  if (method === 'DELETE') {
    await disableAwardLink(env.DB, id);
    return json({ ok: true, ...(await getAwardLinkMeta(env.DB, id)) });
  }
  return json({ ok: true, ...(await createAwardLink(env.DB, id)) });
}

/**
 * 獎狀名單（印獎狀的老師打開連結時讀取）：連結代碼對 → 已公布決賽的頒獎名單（全名）；不寫入 D1。
 * 代碼錯、已停用、專案不存在都回一樣的 404（不透露專案存不存在）；
 * 錯的代碼算進密碼猜測限制（範圍 award:<專案代碼>，同一個錯代碼只算一次），鎖定中一律 429。
 */
async function handleAwardList(request: Request, env: Env, url: URL, id: string): Promise<Response> {
  if (request.method !== 'GET') return json({ error: 'method_not_allowed' }, 405);
  const token = request.headers.get(AWARD_TOKEN_HEADER) || url.searchParams.get('t') || '';
  const notFound = () => json({ error: 'not_found', message: '這個連結已經停用或換新了，請向管理者要新的連結' }, 404);
  if (!token) return notFound();
  const scope: GuardScope = `award:${id}`;
  const ip = clientIp(request);
  const ok = await checkAwardToken(env.DB, id, token);
  const lockMs = ok ? await guardCheck(env, scope, ip) : await guardFail(env, scope, ip, token);
  if (lockMs > 0) return tooManyAttempts(lockMs);
  if (!ok) return notFound();
  const data = await readAwardList(env.DB, id);
  return data ? json(data) : notFound();
}

/** 選手名單：GET 所有人（依設定遮名）；PUT 依班級取代、POST /undo 復原，限管理者與負責「選手名單」的組別 */
async function handleRoster(request: Request, env: Env, ctx: ExecutionContext, id: string, undo: boolean): Promise<Response> {
  const canEdit = () => canDoJob(request, env, id, 'roster');
  if (undo) {
    if (request.method !== 'POST') return json({ error: 'method_not_allowed' }, 405);
    if (!(await canEdit())) return json({ error: 'unauthorized' }, 401);
    const result = await undoLastImport(env.DB, id);
    if (result) {
      await logChange(env.DB, id, await changeActorOf(request, env, id), { type: 'roster-undo', classes: result.classes.slice(0, 60), count: result.restored });
      notifyData(env, ctx, id, 'roster');
    }
    return result ? json({ ok: true, ...result }) : json({ error: 'nothing_to_undo', message: '沒有可以復原的匯入' }, 404);
  }
  if (request.method === 'GET') {
    // 匯入紀錄：管理者、負責選手名單的組別
    const edit = await canEdit();
    const full = await hasAnyJob(request, env, id);
    const mode = full ? null : nameModeOf({ rosterNameMode: await readNameMode(env.DB, id) });
    // ?since=上次拿到的 version：名單、身分、姓名顯示方式都沒變只回 { unchanged: true }（不讀名單）
    const version = await readRosterVersion(env.DB, id);
    const tag = `${version}-${edit ? 'e' : 'v'}-${mode ?? 'all'}`;
    if (new URL(request.url).searchParams.get('since') === tag) return json({ unchanged: true, version: tag });
    const { lastImport, ...roster } = await readRosterCached(env.DB, id, version);
    // 管理者、有分到後台工作的組別看全名；其他人依「姓名顯示方式」在伺服器端先遮好，不會把全名送到手機
    const entries = mode === null ? roster.entries : applyNameMode(roster.entries, mode);
    return json({ ...roster, entries, ...(edit ? { lastImport } : {}), version: tag });
  }
  if (request.method === 'PUT') {
    if (!(await canEdit())) return json({ error: 'unauthorized' }, 401);
    const parsed = await parseJsonBody(request, rosterPutSchema, BODY_LIMITS.roster);
    if (parsed instanceof Response) return parsed;
    const result = await replaceRoster(env.DB, id, parsed.data.classes, parsed.data.entries as RosterEntry[]);
    if (parsed.data.classes.length) {
      await logChange(env.DB, id, await changeActorOf(request, env, id), { type: 'roster-import', classes: parsed.data.classes.slice(0, 60), count: result.inserted });
    }
    notifyData(env, ctx, id, 'roster');
    return json({ ok: true, ...result });
  }
  return json({ error: 'method_not_allowed' }, 405);
}

/**
 * 抽籤分組：GET 所有人（只有組別道次，沒有姓名；導師只拿到已公布的年級）；
 * PUT 依年級取代、POST /undo 復原、POST /publish 公布／取消公布，限管理者與負責「抽籤分組」的組別
 */
async function handleDraws(
  request: Request,
  env: Env,
  ctx: ExecutionContext,
  id: string,
  sub: 'undo' | 'publish' | null,
): Promise<Response> {
  const canEdit = () => canDoJob(request, env, id, 'draw');
  if (sub === 'publish') {
    if (request.method !== 'POST') return json({ error: 'method_not_allowed' }, 405);
    if (!(await canEdit())) return json({ error: 'unauthorized' }, 401);
    const parsed = await parseJsonBody(request, drawsPublishSchema, BODY_LIMITS.small);
    if (parsed instanceof Response) return parsed;
    const { grade, published } = parsed.data;
    if (await setDrawPublished(env.DB, id, grade, published)) {
      await logChange(env.DB, id, await changeActorOf(request, env, id), { type: 'draws-publish', grade, published });
      notifyData(env, ctx, id, 'draws');
    }
    return json({ ok: true });
  }
  if (sub === 'undo') {
    if (request.method !== 'POST') return json({ error: 'method_not_allowed' }, 405);
    if (!(await canEdit())) return json({ error: 'unauthorized' }, 401);
    const result = await undoLastDrawSave(env.DB, id);
    if (result) {
      await logChange(env.DB, id, await changeActorOf(request, env, id), { type: 'draws-undo', grade: result.grade, count: result.restored });
      notifyData(env, ctx, id, 'draws');
    }
    return result ? json({ ok: true, ...result }) : json({ error: 'nothing_to_undo', message: '沒有可以復原的儲存' }, 404);
  }
  if (request.method === 'GET') {
    const edit = await canEdit();
    const full = await hasAnyJob(request, env, id);
    // ?since=上次拿到的 version：沒變只回 { unchanged: true }（不讀抽籤結果）
    const version = await readDrawsVersion(env.DB, id);
    const tag = `${version}-${edit ? 'e' : 'v'}-${full ? 'all' : 'pub'}`;
    if (new URL(request.url).searchParams.get('since') === tag) return json({ unchanged: true, version: tag });
    return json({ ...(await readDrawsCached(env.DB, id, version, edit, full)), version: tag });
  }
  if (request.method === 'PUT') {
    if (!(await canEdit())) return json({ error: 'unauthorized' }, 401);
    const parsed = await parseJsonBody(request, drawsPutSchema, BODY_LIMITS.draws);
    if (parsed instanceof Response) return parsed;
    const saved = await replaceDraws(env.DB, id, parsed.data.grade, parsed.data.codes);
    await logChange(env.DB, id, await changeActorOf(request, env, id), { type: 'draws-save', grade: parsed.data.grade, count: saved.saved });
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
    const parsed = await parseJsonBody(request, nameSchema(MAP_NAME_MAX), BODY_LIMITS.small);
    if (parsed instanceof Response) return parsed.status === 400 ? badName() : parsed;
    return (await renameBaseMap(env.DB, id, mapId, parsed.data.name)) ? json({ ok: true }) : json({ error: 'not_found' }, 404);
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

// ---- 小請求的 schema（大小上限見 body.ts 的 BODY_LIMITS.small） ----
const publishSchema = z.object({ published: z.boolean() });
/** 名稱：去掉前後空白後 1～max 個字 */
const nameSchema = (max: number) => z.object({ name: z.string().trim().min(1).max(max) });
/** 版本名稱：null = 取消命名 */
const snapshotNameSchema = z.object({ name: z.string().trim().min(1).max(MAX_SNAPSHOT_NAME).nullable() });

/**
 * 成績登錄（見 docs/results.md）
 *   負責「成績登錄」的組別（組別密碼或記錄組密碼）或管理者：寫成績、上傳／刪除照片，但已公布的單位只有管理者能改
 *   負責「成績公布・頒獎」的組別或管理者：公布成績、公布決賽道次
 *   管理者：設定記錄組密碼（= 記錄組的組別密碼）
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

  // 記錄組密碼：管理者查看是否設定、設定或停用
  if (route === 'record-password') {
    if (param !== undefined) return json({ error: 'not_found' }, 404);
    if (method !== 'GET' && method !== 'PUT') return json({ error: 'method_not_allowed' }, 405);
    if (!admin) return json({ error: 'unauthorized' }, 401);
    if (method === 'GET') return json(await getRecordPasswordMeta(env.DB, id));
    const parsed = await parseJsonBody(request, recordPasswordPutSchema, BODY_LIMITS.small, '密碼需要 6～64 個字');
    if (parsed instanceof Response) return parsed;
    await setRecordPassword(env.DB, id, parsed.data.password);
    return json({ ok: true, ...(await getRecordPasswordMeta(env.DB, id)) });
  }

  // 檢查記錄組密碼（不寫入任何資料）
  if (route === 'record-check') {
    if (param !== undefined) return json({ error: 'not_found' }, 404);
    if (method !== 'GET') return json({ error: 'method_not_allowed' }, 405);
    if (!(await recordPasswordOk(request, env, id))) {
      return json({ error: 'unauthorized', message: '記錄組密碼不對，或管理者還沒有設定' }, 401);
    }
    return json({ ok: true });
  }

  // 照片：/photos/:photoId
  if (route === 'photos') {
    if (!param || action || !PHOTO_ID_RE.test(param)) return json({ error: 'not_found' }, 404);
    if (method === 'GET') {
      const photo = await readPhoto(env.DB, id, param);
      // 還沒公布的照片：不是記錄組就當作不存在
      if (!photo || (photo.status !== 'published' && !(await hasAnyJob(request, env, id, DRAFT_JOBS)))) return json({ error: 'not_found' }, 404);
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

  // 全部成績：一般人只拿到已公布的，而且只到設定的名次（settings.resultsPublicPlaces；見 shared/publicResults.ts）
  if (param === undefined) {
    if (method !== 'GET') return json({ error: 'method_not_allowed' }, 405);
    // ?since=上次拿到的 version：成績沒變只回 { unchanged: true }（讀 1 列）；有變從 Worker 暫存或 D1 讀（results.ts readResultsCached）
    const since = new URL(request.url).searchParams.get('since');
    return json(await readResultsCached(env.DB, id, await hasAnyJob(request, env, id, DRAFT_JOBS), since));
  }

  const unit = unitIdFromPath(param);
  if (!unit) return json({ error: 'not_found' }, 404);

  // 公布／取消公布：管理者、負責「成績公布・頒獎」的組別
  if (action === 'publish') {
    if (method !== 'POST') return json({ error: 'method_not_allowed' }, 405);
    if (!(await canDoJob(request, env, id, 'awards'))) return json({ error: 'unauthorized' }, 401);
    const parsed = await parseJsonBody(request, publishSchema, BODY_LIMITS.small, 'published 要是 true 或 false');
    if (parsed instanceof Response) return parsed;
    const { published } = parsed.data;
    const publishedUnit = await publishUnit(env.DB, id, unit.unitId, published);
    await logChange(env.DB, id, await changeActorOf(request, env, id), { type: 'results-publish', unitId: unit.unitId, published });
    notifyData(env, ctx, id, 'results');
    return json({ ok: true, unit: publishedUnit });
  }

  // 公布／取消公布決賽道次：管理者、負責「成績公布・頒獎」的組別（決賽抽籤、確認後才讓導師看到組道；見 docs/results.md）
  if (action === 'lanes') {
    if (method !== 'POST') return json({ error: 'method_not_allowed' }, 405);
    if (!(await canDoJob(request, env, id, 'awards'))) return json({ error: 'unauthorized' }, 401);
    const parsed = await parseJsonBody(request, publishSchema, BODY_LIMITS.small, 'published 要是 true 或 false');
    if (parsed instanceof Response) return parsed;
    const { published } = parsed.data;
    const res = await publishFinalLanes(env.DB, id, unit.unitId, published);
    if (!res.ok) {
      return res.error === 'not_final'
        ? json({ error: 'not_final', message: '只有決賽可以公布道次' }, 400)
        : json({ error: 'not_found', message: '這個決賽還沒有名單，請先抽籤並儲存' }, 404);
    }
    await logChange(env.DB, id, await changeActorOf(request, env, id), { type: 'final-lanes', unitId: unit.unitId, published });
    // 預賽已公布：導師的年級賽程（finalLanes）會變，一般人也要重新讀取；不然只通知記錄組、管理者
    notifyData(env, ctx, id, 'results', !res.affectsPublic);
    return json({ ok: true, unit: res.unit });
  }

  // 寫成績、上傳照片：記錄組；已公布只有管理者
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
    // 記錄組只能傳到未公布的單位；管理者可能傳到已公布的，當作一般人也要更新
    notifyData(env, ctx, id, 'results', !admin);
    return json({ ok: true, id: result.id, unitUpdatedAt: result.unitUpdatedAt });
  }

  const parsed = await parseJsonBody(request, resultPutSchema(unit.grade), BODY_LIMITS.results);
  if (parsed instanceof Response) return parsed;
  // X-Base-Version：裝置看到的單位版本（updatedAt；沒有這個單位 = none）。沒帶 = 舊版前端，不檢查
  const base = parseUnitBaseVersion(request.headers.get(BASE_VERSION_HEADER));
  if (base === 'invalid') return json({ error: 'bad_base_version', message: 'X-Base-Version 格式不對' }, 400);
  const written = await writeUnit(env.DB, id, unit.unitId, parsed.data, by, base);
  if (written.ok) {
    // 草稿只通知記錄組、管理者；但預賽已公布、道次也已公布的決賽（組道公開在 finalLanes）一般人也要更新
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
