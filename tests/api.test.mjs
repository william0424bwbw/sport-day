// API 測試：驗證權限、輸入檢查，以及「寫進資料表再讀出來」與原始 JSON 相同
import { readFileSync } from 'node:fs';
import { canonical, createReporter, firstDiff, openSocket, sleep } from './lib.mjs';

export async function runApiTests({ base, token, snapshotFile }) {
  console.log('▶ API 測試');
  const t = createReporter('API');
  const fixture = JSON.parse(readFileSync(new URL('./fixtures/sample-project.json', import.meta.url), 'utf8'));

  const api = (path, init = {}) => fetch(`${base}${path}`, init);
  const put = (project, body, auth = token) => api(`/api/projects/${project}`, {
    method: 'PUT',
    headers: { 'Content-Type': 'application/json', ...(auth ? { Authorization: `Bearer ${auth}` } : {}) },
    body: typeof body === 'string' ? body : JSON.stringify(body),
  });
  const get = async (project) => (await api(`/api/projects/${project}`)).json();

  // 權限
  t.check('沒帶密碼 PUT → 401', (await put('t-auth', fixture, null)).status === 401);
  t.check('錯誤密碼 PUT → 401', (await put('t-auth', fixture, 'wrong')).status === 401);
  t.check('/api/auth 正確密碼 → admin:true',
    (await (await api('/api/auth', { headers: { Authorization: `Bearer ${token}` } })).json()).admin === true);
  t.check('/api/auth 無密碼 → admin:false', (await (await api('/api/auth')).json()).admin === false);

  // 輸入檢查
  t.check('非 JSON → 400', (await put('t-bad', '{not json')).status === 400);
  t.check('events 不是陣列 → 400', (await put('t-bad', { events: {} })).status === 400);
  const dup = await put('t-bad', { events: [{ id: 'x' }, { id: 'x' }] });
  t.check('events id 重複 → 400', dup.status === 400, (await dup.json()).message);
  t.check('不合法的專案代碼 → 404', (await api('/api/projects/bad%20id')).status === 404);
  t.check('不存在的專案 → null', (await get('t-not-exist')) === null);

  // 來回測試
  const putRes = await put('t-fixture', fixture);
  const putBody = await putRes.json();
  t.check('PUT 測試資料 → 200', putRes.ok, JSON.stringify(putBody));
  const back = await get('t-fixture');
  const diff = firstDiff(canonical(fixture), canonical(back));
  t.check('讀回的資料與原始 JSON 相同（含 extra 欄位、跨場地、特殊字元）', !diff, diff || '');
  t.check('/version 與 PUT 回傳的 updatedAt 一致',
    (await (await api('/api/projects/t-fixture/version')).json()).updatedAt === putBody.updatedAt);

  // 第二次寫入要完全取代（不殘留舊資料）、保留新順序
  const edited = structuredClone(fixture);
  edited.events = [edited.events[2], edited.events[0]];      // 刪掉兩筆並調換順序
  edited.events[1].referees = [{ role: '新職稱', name: '新老師' }];
  edited.venues = edited.venues.slice(0, 1);
  edited.dates[1].commandSlots = [];
  await put('t-fixture', edited);
  const back2 = await get('t-fixture');
  const diff2 = firstDiff(canonical(edited), canonical(back2));
  t.check('第二次 PUT 完整取代舊資料、順序正確', !diff2, diff2 || '');

  // 專案設定（聯絡窗口）：有帶就寫入；沒帶 settings（舊版裝置）時保留原值；帶空物件則清除
  const withSettings = { ...structuredClone(fixture), settings: { contact: '體育組 楊合萍老師', note: '其他設定' } };
  await put('t-settings', withSettings);
  const s1 = await get('t-settings');
  t.check('settings 寫入後讀回相同（含 extra）', !firstDiff(canonical(withSettings), canonical(s1)), firstDiff(canonical(withSettings), canonical(s1)) || '');
  await put('t-settings', fixture);
  const s2 = await get('t-settings');
  t.check('PUT 沒帶 settings 時保留原本的聯絡窗口', s2.settings?.contact === '體育組 楊合萍老師' && s2.settings?.note === '其他設定',
    JSON.stringify(s2.settings));
  await put('t-settings', { ...fixture, settings: {} });
  const s3 = await get('t-settings');
  t.check('PUT 帶空的 settings 時清除設定', s3.settings === undefined, JSON.stringify(s3.settings));
  const tooLong = await put('t-settings', { ...fixture, settings: { contact: 'x'.repeat(201) } });
  t.check('聯絡窗口超過 200 字 → 400', tooLong.status === 400);

  // 不同專案互不影響
  await put('t-other', { venues: [], dates: [], events: [{ id: 'only', title: '另一個專案' }] });
  const stillEdited = await get('t-fixture');
  t.check('寫入其他專案不影響原專案', !firstDiff(canonical(edited), canonical(stillEdited)));

  // 空專案
  await put('t-empty', { events: [] });
  const empty = await get('t-empty');
  t.check('空專案可以存取', empty && empty.events.length === 0 && empty.venues.length === 0);

  // ---- 防覆蓋：存檔時帶 X-Base-Version，雲端版本不同就拒絕（409），被拒絕的資料另存成版本紀錄 ----
  const putV = (project, body, baseVersion) => api(`/api/projects/${project}`, {
    method: 'PUT',
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}`, 'X-Base-Version': String(baseVersion) },
    body: JSON.stringify(body),
  });
  const authed = { headers: { Authorization: `Bearer ${token}` } };
  const snaps = async (project) => (await (await api(`/api/projects/${project}/snapshots`, authed)).json()).snapshots;

  const v0 = await putV('t-guard', fixture, 'none');
  const v0Body = await v0.json();
  t.check('新專案帶 none → 200', v0.ok, JSON.stringify(v0Body));
  const again = await putV('t-guard', fixture, 'none');
  t.check('專案已存在還帶 none → 409', again.status === 409);

  const mine = structuredClone(fixture);
  mine.events[0].title = '裝置 A 的修改';
  const v1 = await (await putV('t-guard', mine, v0Body.updatedAt)).json();
  t.check('版本相符 → 寫入，版本號變大', v1.ok && v1.updatedAt > v0Body.updatedAt, JSON.stringify(v1));

  const stale = structuredClone(fixture);
  stale.events[0].title = '裝置 B 用舊版本存檔';
  const conflict = await putV('t-guard', stale, v0Body.updatedAt);
  const conflictBody = await conflict.json();
  t.check('用舊版本號存檔 → 409', conflict.status === 409, JSON.stringify(conflictBody));
  t.check('409 回傳目前的雲端版本號', conflictBody.updatedAt === v1.updatedAt);
  t.check('409 時雲端資料沒有被蓋掉', (await get('t-guard')).events[0].title === '裝置 A 的修改');
  t.check('X-Base-Version 格式錯誤 → 400', (await putV('t-guard', mine, 'abc')).status === 400);

  // 版本紀錄的附件：圖片沒變的版本共用一份；圖片換了，舊版本仍是舊圖、新版本是新圖
  const withImage = (dataUrl, title) => ({
    venues: [], dates: [],
    events: [{ id: 'img', title, attachments: [{ name: '道次表.png', type: 'image', dataUrl }] }],
  });
  const imgA = `data:image/png;base64,${'A'.repeat(5000)}`;
  const imgB = `data:image/png;base64,${'B'.repeat(5000)}`;
  await put('t-img', withImage(imgA, '第一版'));
  await put('t-img', withImage(imgA, '只改標題'));
  await put('t-img', withImage(imgB, '換了圖片'));
  const imgSnaps = (await snaps('t-img')).reverse(); // 舊 → 新
  const imgData = [];
  for (const s of imgSnaps) imgData.push((await (await api(`/api/projects/t-img/snapshots/${s.id}`, authed)).json()).data);
  const urls = imgData.map((d) => d.events[0].attachments[0].dataUrl);
  t.check('每個版本的附件都能完整讀回，換圖前是舊圖、換圖後是新圖',
    urls.length === 3 && urls[0] === imgA && urls[1] === imgA && urls[2] === imgB,
    JSON.stringify(urls.map((u) => u?.slice(22, 26))));
  t.check('版本紀錄讀回的附件不含內部欄位 dataRef', imgData.every((d) => !('dataRef' in d.events[0].attachments[0])));

  // 版本紀錄
  t.check('沒帶密碼讀版本紀錄 → 401', (await api('/api/projects/t-guard/snapshots')).status === 401);
  const list = await snaps('t-guard');
  t.check('每次存檔都有版本紀錄，被拒絕的也另存（2 筆存檔 + 2 筆 conflict）',
    list.map((s) => s.reason).join() === 'conflict,write,conflict,write',
    JSON.stringify(list.map((s) => s.reason)));
  t.check('版本紀錄的筆數摘要正確', list[1].events === mine.events.length && list[1].venues === mine.venues.length);
  const rejected = await (await api(`/api/projects/t-guard/snapshots/${conflictBody.snapshotId}`, authed)).json();
  t.check('被拒絕的資料可以完整讀回', rejected.data?.events?.[0]?.title === '裝置 B 用舊版本存檔');
  const firstSnap = await (await api(`/api/projects/t-guard/snapshots/${list[3].id}`, authed)).json();
  const firstDiffSnap = firstDiff(canonical(fixture), canonical(firstSnap.data));
  t.check('最早的版本與當時存的資料相同', !firstDiffSnap, firstDiffSnap || '');
  t.check('不存在的版本 → 404', (await api('/api/projects/t-guard/snapshots/999999', authed)).status === 404);
  t.check('其他專案看不到這個專案的版本', (await api(`/api/projects/t-other/snapshots/${list[0].id}`, authed)).status === 404);

  // 舊版前端（不帶 X-Base-Version）仍可存檔，而且會先保存啟用前的原始資料（initial）
  //   t-legacy 由 run.mjs 在啟動前直接寫進資料庫，模擬「啟用版本紀錄之前就有的資料」
  const legacyRes = await put('t-legacy', fixture);
  t.check('不帶版本號的存檔仍可寫入（相容舊版）', legacyRes.ok);
  const legacySnaps = await snaps('t-legacy');
  const initial = legacySnaps.find((s) => s.reason === 'initial');
  t.check('第一次存檔前先保存原本的資料（initial）', initial && initial.venues === 1 && legacySnaps.length === 2,
    JSON.stringify(legacySnaps));
  if (initial) {
    const initialData = (await (await api(`/api/projects/t-legacy/snapshots/${initial.id}`, authed)).json()).data;
    t.check('initial 版本內容是原本的資料', initialData?.venues?.[0]?.name === '啟用前的場地', JSON.stringify(initialData));
  }

  // 選手名單：依班級整份取代、遮名、復原、權限、輸入檢查（姓名都是假的）
  {
    const rosterApi = (project, method, body, auth = token) =>
      api(`/api/projects/${project}/roster${method === 'POST' ? '/undo' : ''}`, {
        method,
        headers: { 'Content-Type': 'application/json', ...(auth ? { Authorization: `Bearer ${auth}` } : {}) },
        ...(body ? { body: JSON.stringify(body) } : {}),
      });
    const entry = (classCode, name, slot = 1) => ({
      id: `${classCode}-60M-男-${slot}`, classCode, grade: Number(classCode[0]), item: '60M', gender: '男', slot, reserve: false, seat: '3', name,
    });
    await put('t-roster', fixture);
    t.check('名單：沒帶密碼 PUT → 401', (await rosterApi('t-roster', 'PUT', { classes: [], entries: [] }, null)).status === 401);
    const bad = await rosterApi('t-roster', 'PUT', { classes: ['601'], entries: [{ ...entry('601', '王小明'), id: 'wrong' }] });
    t.check('名單：id 不符 → 400', bad.status === 400);
    const badClass = await rosterApi('t-roster', 'PUT', { classes: ['601'], entries: [entry('602', '王小明')] });
    t.check('名單：班級不在 classes → 400', badClass.status === 400);

    await rosterApi('t-roster', 'PUT', { classes: ['601', '602'], entries: [entry('601', '王小明'), entry('601', '李大華', 2), entry('602', '陳美美')] });
    const r1 = await (await rosterApi('t-roster', 'GET', null, null)).json();
    t.check('名單：寫入後讀回 3 筆（全名）', r1.entries?.length === 3 && r1.entries[0].name === '王小明', JSON.stringify(r1.entries));
    t.check('名單：沒登入讀不到匯入紀錄', r1.lastImport === undefined);

    // 只重新匯入 601：601 整份取代，602 不動
    await rosterApi('t-roster', 'PUT', { classes: ['601'], entries: [entry('601', '張新新')] });
    const r2 = await (await rosterApi('t-roster', 'GET', null, token)).json();
    t.check('名單：重新匯入 601 只取代 601', r2.entries.map((e) => e.name).join() === '張新新,陳美美', JSON.stringify(r2.entries));
    t.check('名單：管理者看得到最近一次匯入', r2.lastImport?.classes?.join() === '601');

    // 遮名：一般使用者拿到的是遮好的名字；管理者仍是全名
    await put('t-roster', { ...fixture, settings: { rosterNameMode: 'mask' } });
    const masked = await (await rosterApi('t-roster', 'GET', null, null)).json();
    t.check('名單：遮名模式下一般使用者拿到 張○新', masked.entries[0].name === '張○新', JSON.stringify(masked.entries[0]));
    const adminView = await (await rosterApi('t-roster', 'GET', null, token)).json();
    t.check('名單：管理者仍看到全名', adminView.entries[0].name === '張新新');

    // 復原上一次匯入：601 換回匯入前的兩位
    t.check('名單：沒帶密碼復原 → 401', (await rosterApi('t-roster', 'POST', null, null)).status === 401);
    await rosterApi('t-roster', 'POST', null);
    const r3 = await (await rosterApi('t-roster', 'GET', null, token)).json();
    t.check('名單：復原後 601 回到王小明、李大華', r3.entries.map((e) => e.name).join() === '王小明,李大華,陳美美', JSON.stringify(r3.entries));

    t.check('試算表：沒帶密碼 → 401', (await api('/api/sheet?url=x')).status === 401);
    const badSheet = await api('/api/sheet?url=https://example.com/a.csv', { headers: { Authorization: `Bearer ${token}` } });
    t.check('試算表：不是 Google 試算表網址 → 400', badSheet.status === 400);
  }

  // 抽籤分組：依年級整份取代、復原、權限、輸入檢查
  {
    const drawApi = (method, body, auth = token) =>
      api(`/api/projects/t-draws/draws${method === 'POST' ? '/undo' : ''}`, {
        method,
        headers: { 'Content-Type': 'application/json', ...(auth ? { Authorization: `Bearer ${auth}` } : {}) },
        ...(body ? { body: JSON.stringify(body) } : {}),
      });
    await put('t-draws', fixture);
    t.check('抽籤：沒帶密碼 PUT → 401', (await drawApi('PUT', { grade: 6, codes: {} }, null)).status === 401);
    t.check('抽籤：格子編號不對 → 400', (await drawApi('PUT', { grade: 6, codes: { '601-跳高-男-1': '1-1' } })).status === 400);
    t.check('抽籤：別的年級 → 400', (await drawApi('PUT', { grade: 6, codes: { '501-60M-男-1': '1-1' } })).status === 400);
    t.check('抽籤：寫法不對 → 400', (await drawApi('PUT', { grade: 6, codes: { '601-60M-男-1': 'a' } })).status === 400);

    await drawApi('PUT', { grade: 6, codes: { '601-60M-男-1': '1-5', '602-大隊接力-全-1': '2' } });
    await drawApi('PUT', { grade: 5, codes: { '501-4×100接力-女-1': '1-3' } });
    const d1 = await (await drawApi('GET', null, null)).json();
    t.check('抽籤：沒登入也讀得到（只有組別道次）', d1.codes?.['601-60M-男-1'] === '1-5' && d1.codes?.['501-4×100接力-女-1'] === '1-3', JSON.stringify(d1));
    t.check('抽籤：沒登入讀不到儲存紀錄', d1.lastSave === undefined);

    // 重新儲存六年級：只取代六年級，五年級不動
    await drawApi('PUT', { grade: 6, codes: { '601-60M-男-1': '2-4' } });
    const d2 = await (await drawApi('GET', null, token)).json();
    t.check('抽籤：重新儲存六年級只取代六年級', Object.keys(d2.codes).sort().join() === '501-4×100接力-女-1,601-60M-男-1' && d2.codes['601-60M-男-1'] === '2-4', JSON.stringify(d2.codes));
    t.check('抽籤：管理者看得到最近一次儲存', d2.lastSave?.grade === 6);

    t.check('抽籤：沒帶密碼復原 → 401', (await drawApi('POST', null, null)).status === 401);
    await drawApi('POST', null);
    const d3 = await (await drawApi('GET', null, null)).json();
    t.check('抽籤：復原後六年級回到上一次', d3.codes['601-60M-男-1'] === '1-5' && d3.codes['602-大隊接力-全-1'] === '2', JSON.stringify(d3.codes));
  }

  // 選用：用正式資料快照做來回測試（不進版控）
  if (snapshotFile) {
    const snap = JSON.parse(readFileSync(snapshotFile, 'utf8'));
    await put('t-snapshot', snap);
    const snapBack = await get('t-snapshot');
    const d = firstDiff(canonical(snap), canonical(snapBack));
    t.check(`正式資料快照來回相同（${snap.events.length} 筆賽程）`, !d, d || '');
  }

  return t.summary();
}

// 即時同步測試（§J）：Durable Object ProjectRoom 透過 WebSocket 推送
export async function runRealtimeTests({ base, token }) {
  console.log('▶ 即時同步（WebSocket）測試');
  const t = createReporter('即時同步');
  const wsBase = base.replace(/^http/, 'ws');
  const project = `t-ws-${Date.now()}`;
  const sample = { venues: [], dates: [], events: [{ id: 'ws-1', title: '即時同步測試' }] };
  const put = (body, auth = token) => fetch(`${base}/api/projects/${project}`, {
    method: 'PUT',
    headers: { 'Content-Type': 'application/json', ...(auth ? { Authorization: `Bearer ${auth}` } : {}) },
    body: JSON.stringify(body),
  });
  const isType = (type) => (m) => m && typeof m === 'object' && m.type === type;
  const sockets = [];
  const open = async () => {
    const s = await openSocket(`${wsBase}/api/projects/${project}/ws`);
    sockets.push(s);
    return s;
  };

  try {
    // 非 WebSocket 請求、不合法的專案代碼
    t.check('一般 GET /ws（非升級）→ 426', (await fetch(`${base}/api/projects/${project}/ws`)).status === 426);
    t.check('不合法的專案代碼 /ws → 404', (await fetch(`${base}/api/projects/bad%20id/ws`)).status === 404);
    let badRejected = false;
    try {
      const s = await openSocket(`${wsBase}/api/projects/bad%20id/ws`);
      await s.close();
    } catch {
      badRejected = true;
    }
    t.check('不合法的專案代碼無法建立 WebSocket', badRejected);

    // 尚未存在的專案：hello 的 updatedAt 為 null
    const ghost = await openSocket(`${wsBase}/api/projects/${project}-none/ws`);
    sockets.push(ghost);
    const ghostHello = await ghost.next(isType('hello'));
    t.check('不存在的專案 hello.updatedAt 為 null', ghostHello && ghostHello.updatedAt === null, JSON.stringify(ghostHello));
    await ghost.close();

    // 先寫入一次，連線後 hello 要帶目前版本號
    const first = await (await put(sample)).json();
    const a = await open();
    const helloA = await a.next(isType('hello'));
    t.check('連線後收到 hello，updatedAt 與 D1 一致',
      helloA && helloA.updatedAt === first.updatedAt, JSON.stringify(helloA));
    t.check('hello.online 為 1', helloA && helloA.online === 1, JSON.stringify(helloA));

    // 心跳：ping → pong（由 setWebSocketAutoResponse 自動回覆）
    a.ws.send('ping');
    t.check('送出 ping 收到 pong', (await a.next((m) => m === 'pong')) === 'pong');

    // 第二個裝置連線：線上人數變 2
    const b = await open();
    const helloB = await b.next(isType('hello'));
    t.check('第二個連線 hello.online 為 2', helloB && helloB.online === 2, JSON.stringify(helloB));
    const presence2 = await a.next((m) => isType('presence')(m) && m.online === 2);
    t.check('第二個連線加入時，原連線收到 presence online=2', Boolean(presence2));

    // 管理者 PUT：兩個裝置都收到 updated，版本號與 PUT 回傳相同
    const putRes = await (await put({ ...sample, events: [{ id: 'ws-2', title: '更新後' }] })).json();
    const [updA, updB] = await Promise.all([a.next(isType('updated')), b.next(isType('updated'))]);
    t.check('PUT 後第一個連線收到 updated（版本號相同）',
      updA && updA.updatedAt === putRes.updatedAt, JSON.stringify(updA));
    t.check('PUT 後第二個連線收到 updated（版本號相同）',
      updB && updB.updatedAt === putRes.updatedAt, JSON.stringify(updB));

    // 沒有密碼的 PUT：不廣播
    const unauth = await put(sample, null);
    t.check('沒帶密碼 PUT → 401', unauth.status === 401);
    const wrong = await put(sample, 'wrong');
    t.check('錯誤密碼 PUT → 401', wrong.status === 401);
    const bad = await put({ events: {} });
    t.check('不合法的資料 PUT → 400', bad.status === 400);
    t.check('未授權或不合法的 PUT 不會廣播', (await a.next(isType('updated'), 1000)) === null);

    // 第二個裝置離線：線上人數變回 1
    await b.close();
    const presence1 = await a.next((m) => isType('presence')(m) && m.online === 1, 5000);
    t.check('第二個連線離開後，原連線收到 presence online=1', Boolean(presence1));
  } catch (err) {
    t.check(`即時同步測試執行錯誤：${err.message}`, false);
  } finally {
    await Promise.all(sockets.map((s) => s.close()));
    await sleep(100);
  }

  return t.summary();
}
