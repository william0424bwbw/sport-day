// API 測試：驗證權限、輸入檢查，以及「寫進資料表再讀出來」與原始 JSON 相同
import { readFileSync } from 'node:fs';
import { canonical, createReporter, firstDiff, loadWriteSchema, openSocket, sleep } from './lib.mjs';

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
  // 讀回檢查：GET 讀回來的資料也要符合寫入規則（不然前端原封不動存回去會被擋下）；回傳 '' = 符合
  const schemaIssues = await loadWriteSchema();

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
  // 寫入規則（src/shared/schema.ts）：時間範圍、參照、長度；錯誤訊息寫出是哪一項
  const withEvent = (patch) => ({ ...fixture, events: [...fixture.events, { id: 'ev-bad', dateId: 'd1', venueIds: ['A'], startMin: 600, endMin: 630, title: '壞資料', ...patch }] });
  const badTime = await put('t-bad', withEvent({ endMin: 590 }));
  const badTimeMsg = (await badTime.json()).message;
  t.check('結束早於開始 → 400，訊息寫出賽程名稱', badTime.status === 400 && badTimeMsg.includes('「壞資料」的結束時間') && badTimeMsg.includes('結束時間早於開始時間'), badTimeMsg);
  t.check('時間超過 24:00 → 400', (await put('t-bad', withEvent({ endMin: 2000 }))).status === 400);
  const badRef = await put('t-bad', withEvent({ dateId: 'deleted-day', venueIds: ['Z'] }));
  const badRefMsg = (await badRef.json()).message;
  t.check('指到不存在的比賽日、場地 → 400', badRef.status === 400 && badRefMsg.includes('比賽日不存在') && badRefMsg.includes('場地不存在'), badRefMsg);
  t.check('標題太長 → 400', (await put('t-bad', withEvent({ title: '長'.repeat(81) }))).status === 400);
  t.check('附件不是 data URL → 400', (await put('t-bad', withEvent({ attachments: [{ name: 'a', type: 'image', dataUrl: 'https://x' }] }))).status === 400);
  t.check('t-bad 被擋下時沒有寫入任何資料', (await get('t-bad')) === null);
  // 請求大小上限（src/worker/body.ts）：整份賽程 2MB，超過回 413，不寫入
  const huge = await put('t-bad', { ...fixture, padding: 'x'.repeat(2_100_000) });
  const hugeBody = await huge.json();
  t.check('整份賽程超過 2MB → 413', huge.status === 413 && hugeBody.error === 'too_large' && hugeBody.message.includes('2.0 MB'), JSON.stringify(hugeBody));
  const bigExtra = await put('t-bad', withEvent({ customNote: 'x'.repeat(5000) }));
  const bigExtraMsg = (await bigExtra.json()).message;
  t.check('賽程的未知欄位太大 → 400', bigExtra.status === 400 && bigExtraMsg.includes('其他欄位太大'), bigExtraMsg);
  t.check('未知欄位不大時照常保留（舊版欄位）', (await put('t-bad', withEvent({ customNote: '舊版' }))).ok);
  t.check('不合法的專案代碼 → 404', (await api('/api/projects/bad%20id')).status === 404);
  t.check('不存在的專案 → null', (await get('t-not-exist')) === null);

  // 來回測試
  const putRes = await put('t-fixture', fixture);
  const putBody = await putRes.json();
  t.check('PUT 測試資料 → 200', putRes.ok, JSON.stringify(putBody));
  const back = await get('t-fixture');
  const diff = firstDiff(canonical(fixture), canonical(back));
  t.check('讀回的資料與原始 JSON 相同（含 extra 欄位、跨場地、特殊字元）', !diff, diff || '');
  t.check('讀回檢查：測試資料讀回後符合寫入規則', !schemaIssues(back), schemaIssues(back));
  t.check('/version 與 PUT 回傳的 updatedAt 一致',
    (await (await api('/api/projects/t-fixture/version')).json()).updatedAt === putBody.updatedAt);

  // 第二次寫入要完全取代（不殘留舊資料）、保留新順序
  const edited = structuredClone(fixture);
  edited.events = [edited.events[2], edited.events[0]];      // 刪掉兩筆並調換順序
  edited.events[1].referees = [{ role: '新職稱', name: '新老師' }];
  edited.venues = edited.venues.slice(0, 1);
  for (const ev of edited.events) ev.venueIds = [edited.venues[0].id]; // 刪掉的場地不能再被賽程指到（寫入規則）
  edited.dates[1].commandSlots = [];
  await put('t-fixture', edited);
  const back2 = await get('t-fixture');
  const diff2 = firstDiff(canonical(edited), canonical(back2));
  t.check('第二次 PUT 完整取代舊資料、順序正確', !diff2, diff2 || '');
  t.check('讀回檢查：刪資料、換順序後讀回符合寫入規則', !schemaIssues(back2), schemaIssues(back2));

  // 專案設定（聯絡窗口）：有帶就寫入；沒帶 settings（舊版裝置）時保留原值；帶空物件則清除
  const withSettings = { ...structuredClone(fixture), settings: { contact: '體育組 楊合萍老師', note: '其他設定' } };
  await put('t-settings', withSettings);
  const s1 = await get('t-settings');
  t.check('讀回檢查：有設定的專案讀回符合寫入規則', !schemaIssues(s1), schemaIssues(s1));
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
  // 賽前準備的組別（名稱、組長、權責）：存得進去、讀回相同；名稱超過 20 字擋下
  const prepGroups = [{ id: 'competition', name: '競賽組', leader: '王老師', duty: '賽程與場地' }, { id: 'grp-1', name: '獎狀組' }];
  await put('t-settings', { ...fixture, settings: { prepGroups } });
  const s4 = await get('t-settings');
  t.check('賽前準備組別寫入後讀回相同', !firstDiff(prepGroups, s4.settings?.prepGroups ?? null), JSON.stringify(s4.settings));
  const longGroup = await put('t-settings', { ...fixture, settings: { prepGroups: [{ id: 'g', name: 'x'.repeat(21) }] } });
  t.check('賽前準備組別名稱超過 20 字 → 400', longGroup.status === 400);

  // 不同專案互不影響
  await put('t-other', { venues: [], dates: [], events: [{ id: 'only', title: '另一個專案' }] });
  const stillEdited = await get('t-fixture');
  t.check('寫入其他專案不影響原專案', !firstDiff(canonical(edited), canonical(stillEdited)));

  // 空專案
  await put('t-empty', { events: [] });
  const empty = await get('t-empty');
  t.check('空專案可以存取', empty && empty.events.length === 0 && empty.venues.length === 0);

  // ---- 資料完整性檢查（GET /api/projects/:id/integrity，讀 v_integrity_issues；賽前檢查清單用）----
  {
    const integrity = (project, auth = token) => api(`/api/projects/${project}/integrity`, auth ? { headers: { Authorization: `Bearer ${auth}` } } : {});
    t.check('資料完整性檢查：沒帶密碼 → 401', (await integrity('t-fixture', null)).status === 401);
    t.check('資料完整性檢查：只能 GET', (await api('/api/projects/t-fixture/integrity', { method: 'POST', headers: { Authorization: `Bearer ${token}` } })).status === 405);
    const okRes = await integrity('t-fixture');
    const okBody = await okRes.json();
    t.check('資料完整性檢查：正常資料 → issues 是空陣列', okRes.ok && Array.isArray(okBody.issues) && okBody.issues.length === 0, JSON.stringify(okBody));
    const emptyBody = await (await integrity('t-not-exist')).json();
    t.check('資料完整性檢查：不存在的專案 → issues 是空陣列', Array.isArray(emptyBody.issues) && emptyBody.issues.length === 0, JSON.stringify(emptyBody));
    // t-integrity 由 run.mjs 在啟動前直接寫進資料庫：賽程指到不存在的比賽日、場地（現在的寫入規則存不進去）
    const broken = await get('t-integrity');
    const seeded = broken?.events?.[0]?.dateId === 'gone-day' && broken.events[0].venueIds?.includes('gone-venue');
    if (!seeded) console.log('  （略過：資料庫規則擋下了 t-integrity 的壞資料，沒辦法建立）');
    else {
      const body = await (await integrity('t-integrity')).json();
      const kinds = (body.issues ?? []).map((i) => `${i.kind}:${i.eventId}:${i.eventTitle}:${i.missingId}`).sort();
      t.check('資料完整性檢查：列出指到已刪除比賽日、場地的賽程',
        JSON.stringify(kinds) === JSON.stringify(['missing_day:ev-x:壞掉的賽程:gone-day', 'missing_venue:ev-x:壞掉的賽程:gone-venue']), JSON.stringify(body));
      t.check('讀回檢查：抓得到壞資料（確認檢查有作用）', schemaIssues(broken).includes('比賽日不存在') && schemaIssues(broken).includes('場地不存在'), schemaIssues(broken));
    }
  }

  // ---- 防覆蓋：存檔時帶 X-Base-Version，雲端版本不同就拒絕（409），被拒絕的資料另存成版本紀錄 ----
  const putV = (project, body, baseVersion) => api(`/api/projects/${project}`, {
    method: 'PUT',
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}`, 'X-Base-Version': String(baseVersion) },
    body: JSON.stringify(body),
  });
  const authed = { headers: { Authorization: `Bearer ${token}` } };
  const snaps = async (project) => (await (await api(`/api/projects/${project}/snapshots`, authed)).json()).snapshots;

  // ---- 只寫有變動的部分：帶 X-Base-Version 存檔時，每一種修改讀回來都要和送出的完全相同 ----
  {
    let cur = structuredClone(fixture);
    // 下面的步驟要 4 筆賽程；第 4 筆的分鐘有小數（舊資料曾經出現過）
    cur.events.push({ id: 'ev-4', dateId: 'd1', venueIds: ['A'], startMin: 700, endMin: 730.5, title: '第四筆' });
    let ver = (await (await putV('t-diff', cur, 'none')).json()).updatedAt;
    const schemaFailures = [];
    const steps = [
      ['改一個賽程的標題', (p) => { p.events[1].title = '只改這筆'; }],
      ['改裁判與器材', (p) => { p.events[0].referees = [{ role: '檢錄', name: '甲' }, { role: '終點', name: '乙', note: 'extra' }]; p.events[0].equipment = ['碼錶']; }],
      ['器材分位置（含全形冒號、同名器材在不同位置）', (p) => { p.events[0].equipment = ['發令：發令槍', '發令：旗子', '終點：旗子', '自訂：大聲公', '終點：碼錶×3']; p.settings = { ...(p.settings || {}), equipmentLocations: ['發令', '起點', '終點'] }; }],
      ['刪掉欄位', (p) => { delete p.events[0].laneNote; delete p.events[1].customNote; }],
      ['欄位改成空字串', (p) => { p.events[2].studentTask = ''; }],
      ['新增 extra 欄位', (p) => { p.events[3].audiences = ['g1', 'g2']; }],
      ['調換順序', (p) => { p.events = [p.events[3], p.events[0], p.events[2], p.events[1]]; }],
      ['刪掉一筆、新增一筆', (p) => { p.events.splice(1, 1); p.events.push({ id: 'ev-new', dateId: 'd1', venueIds: ['A', 'B'], startMin: 600, endMin: 630, title: '新的' }); }],
      ['刪掉後再加回同一個 id', (p) => { p.events.push({ id: 'ev-1', dateId: 'd2', venueIds: ['S'], startMin: 700, endMin: 720, title: '加回來' }); p.events = p.events.filter((e, i, a) => a.findIndex((x) => x.id === e.id) === i); }],
      ['改場地', (p) => { p.venues[1].name = '新場地名'; p.venues[1].mapMarker = { mapId: 'm1', x: 0.2, y: 0.3, r: 0.05 }; }],
      ['刪場地、場地換順序', (p) => { const gone = p.venues[1].id; p.venues = [p.venues[2], p.venues[0]]; for (const e of p.events) e.venueIds = (e.venueIds || []).map((v) => (v === gone ? p.venues[1].id : v)); }],
      ['改司令台', (p) => { p.dates[1].commandSlots = [p.dates[1].commandSlots[1]]; p.dates[0].commandSlots = [{ id: 'slot-x', type: 'speech', startMin: 480, endMin: 490, content: '新增' }]; }],
      ['改比賽日與工作人員', (p) => { p.dates[2].label = '改名'; p.dates[2].generalStaff = { hosts: '主持人' }; }],
      ['只改設定', (p) => { p.settings = { contact: '聯絡人', meetName: '測試' }; }],
      ['什麼都沒改', () => {}],
      ['全部清空', (p) => { p.events = []; p.venues = []; p.dates = []; }],
      ['再整份放回來', (p) => { Object.assign(p, structuredClone(fixture)); }],
    ];
    for (const [name, mutate] of steps) {
      const next = structuredClone(cur);
      mutate(next);
      const res = await putV('t-diff', next, ver);
      const body = await res.json();
      const back = await get('t-diff');
      const d = firstDiff(canonical({ ...next, updatedAt: 0 }), canonical({ ...back, updatedAt: 0 }));
      t.check(`只寫變動：${name} → 讀回相同`, res.ok && !d, `${res.status} ${JSON.stringify(body).slice(0, 200)} ${d || ""}`);
      const bad = schemaIssues(back);
      if (bad) schemaFailures.push(`${name}：${bad}`);
      cur = next;
      ver = body.updatedAt;
    }
    // 不帶版本號（整份重寫）存同樣內容，結果也一樣
    await put('t-diff-full', cur);
    const full = await get('t-diff-full');
    const back = await get('t-diff');
    const d = firstDiff(canonical({ ...full, updatedAt: 0 }), canonical({ ...back, updatedAt: 0 }));
    t.check('只寫變動的結果和整份重寫相同', !d, d || '');
    t.check('讀回檢查：只寫變動的每一步讀回都符合寫入規則', !schemaFailures.length, schemaFailures.join(' ／ '));
  }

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

  // 附件存在 R2（docs/attachments-r2.md；wrangler dev 用本機模擬的 R2）
  {
    const png = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==', 'base64');
    const attPath = (attId, project = 't-r2') => `/api/projects/${project}/attachments/${attId}`;
    const upload = (attId, body, headers = { Authorization: `Bearer ${token}` }, type = 'image/png') =>
      api(`${attPath(attId)}?name=${encodeURIComponent('道次表.png')}`, { method: 'PUT', headers: { 'Content-Type': type, ...headers }, body });
    t.check('附件：沒登入上傳 → 401', (await upload('r2-noauth', png, {})).status === 401);
    const up = await upload('r2-att-0001', png);
    const upBody = await up.json();
    t.check('附件：管理者上傳 → 200，回傳 key 與網址', up.ok && upBody.key === 't-r2/r2-att-0001' && upBody.url === attPath('r2-att-0001'), JSON.stringify(upBody));
    const read = await api(attPath('r2-att-0001'));
    const readBytes = Buffer.from(await read.arrayBuffer());
    t.check('附件：沒登入也讀得到，內容與類型正確、可以長期快取',
      read.ok && readBytes.equals(png) && read.headers.get('content-type') === 'image/png' && (read.headers.get('cache-control') || '').includes('immutable'),
      `${read.status} ${read.headers.get('content-type')} ${readBytes.length}`);
    t.check('附件：同一個 id 不能覆蓋 → 409', (await upload('r2-att-0001', Buffer.from('%PDF-1.4\n'), undefined, 'application/pdf')).status === 409);
    t.check('附件：HTML 假裝成圖片 → 415', (await upload('r2-att-html', Buffer.from('<html><script>1</script></html>'))).status === 415);
    t.check('附件：找不到 → 404', (await api(attPath('r2-missing-1'))).status === 404);
    t.check('附件：id 格式不對 → 404', (await api(attPath('a.b'))).status === 404);
    t.check('附件：PDF 可以上傳', (await upload('r2-att-pdf1', Buffer.from('%PDF-1.4\n%%EOF\n'), undefined, 'application/pdf')).ok);

    // 賽程裡只存 { name, type, key }：存檔、讀回、版本紀錄都保留 key
    const withKey = { venues: [], dates: [], events: [{ id: 'r2ev', title: '60M', attachments: [{ name: '道次表.png', type: 'image', key: upBody.key }] }] };
    const saved = await put('t-r2', withKey);
    t.check('附件：只有 key 的附件可以存檔', saved.ok, saved.ok ? '' : await saved.text());
    const r2back = await get('t-r2');
    const r2diff = firstDiff(canonical(withKey), canonical(r2back));
    t.check('附件：讀回的附件是 { name, type, key }', !r2diff, r2diff || '');
    t.check('附件：讀回後符合寫入規則', !schemaIssues(r2back), schemaIssues(r2back));
    const r2snaps = await snaps('t-r2');
    const r2snap = (await (await api(`/api/projects/t-r2/snapshots/${r2snaps[0].id}`, authed)).json()).data;
    t.check('附件：版本紀錄保留 key', r2snap.events[0].attachments[0].key === upBody.key, JSON.stringify(r2snap.events[0].attachments));
    t.check('附件：key 格式不對 → 400', (await put('t-r2', { ...withKey, events: [{ id: 'r2ev', attachments: [{ name: 'x', key: '../x' }] }] })).status === 400);

    // 管理者的清單與清理（剛上傳的都不到 30 天，不會被刪）
    t.check('附件清單：沒登入 → 401', (await api('/api/attachments')).status === 401);
    const listed = await (await api('/api/attachments', authed)).json();
    const byKey = Object.fromEntries((listed.objects || []).map((o) => [o.key, o]));
    t.check('附件清單：賽程用到的標為 referenced，沒用到的還不算可以刪', byKey['t-r2/r2-att-0001']?.referenced === true
      && byKey['t-r2/r2-att-pdf1']?.referenced === false && byKey['t-r2/r2-att-pdf1']?.orphan === false, JSON.stringify(listed));
    const cleanupRes = (body) => api('/api/attachments/cleanup', { method: 'POST', headers: { ...authed.headers, 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
    t.check('附件清理：沒有確認文字 → 400', (await cleanupRes({ confirm: 'x' })).status === 400);
    const cleaned = await (await cleanupRes({ confirm: '刪除沒有用到的附件' })).json();
    t.check('附件清理：剛上傳的不刪', Array.isArray(cleaned.deleted) && cleaned.deleted.length === 0, JSON.stringify(cleaned));
    t.check('附件清理後還讀得到', (await api(attPath('r2-att-pdf1'))).ok);

    // 一鍵備份（src/worker/fullBackup.ts）：存到 R2 的 backup~/，附件清單、清理都不碰
    const backupPost = (body, auth = authed.headers) =>
      api('/api/projects/t-r2/backups', { method: 'POST', headers: { ...auth, 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
    t.check('一鍵備份：沒登入 → 401', (await backupPost({}, {})).status === 401);
    t.check('一鍵備份：原因不對 → 400', (await backupPost({ reason: 'x' })).status === 400);
    const bk = await (await backupPost({ reason: 'clear-all' })).json();
    t.check('一鍵備份：回傳名稱、原因、筆數', /^\d{8}-\d{6}-\d{3}-clear-all$/.test(bk.backup?.name) && bk.backup.reason === 'clear-all' && bk.backup.summary?.events >= 1, JSON.stringify(bk));
    const bkList = await (await api('/api/projects/t-r2/backups', authed)).json();
    t.check('一鍵備份：清單有剛剛那一份', bkList.backups?.[0]?.name === bk.backup.name && bkList.backups[0].reason === 'clear-all', JSON.stringify(bkList));
    t.check('一鍵備份：沒登入看不到清單', (await api('/api/projects/t-r2/backups')).status === 401);
    const bkFile = await api(`/api/projects/t-r2/backups/${bk.backup.name}`, authed);
    const bkBody = bkFile.ok ? await bkFile.json() : null;
    t.check('一鍵備份：下載的檔案有賽程、名單、抽籤、成績', bkBody?.format === 'sport-day-full-backup' && Array.isArray(bkBody.project?.events)
      && Array.isArray(bkBody.roster?.entries) && typeof bkBody.draws?.codes === 'object' && Array.isArray(bkBody.results?.units), JSON.stringify(bkBody)?.slice(0, 300));
    t.check('一鍵備份：沒登入不能下載', (await api(`/api/projects/t-r2/backups/${bk.backup.name}`)).status === 401);
    t.check('一鍵備份：名稱格式不對 → 404', (await api('/api/projects/t-r2/backups/..%2Fx', authed)).status === 404);
    const listed2 = await (await api('/api/attachments', authed)).json();
    t.check('一鍵備份：附件清單不包含備份檔', !(listed2.objects || []).some((o) => o.key.startsWith('backup~/')), JSON.stringify(listed2.objects?.map((o) => o.key)));
  }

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

  // ---- 命名版本：取名後永久保留、可以改名或取消 ----
  {
    const nameIt = (project, sid, name, auth = token) => api(`/api/projects/${project}/snapshots/${sid}`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json', ...(auth ? { Authorization: `Bearer ${auth}` } : {}) },
      body: JSON.stringify({ name }),
    });
    let v = (await (await putV('t-named', fixture, 'none')).json()).updatedAt;
    const first = (await snaps('t-named')).find((s) => s.reason === 'write');
    t.check('命名版本：沒帶密碼 → 401', (await nameIt('t-named', first.id, '定稿', null)).status === 401);
    t.check('命名版本：空白名稱 → 400', (await nameIt('t-named', first.id, '  ')).status === 400);
    t.check('命名版本：名稱太長 → 400', (await nameIt('t-named', first.id, 'x'.repeat(61))).status === 400);
    t.check('命名版本：不存在的版本 → 404', (await nameIt('t-named', 999999, '定稿')).status === 404);
    t.check('命名版本：別的專案的版本 → 404', (await nameIt('t-other', first.id, '定稿')).status === 404);
    t.check('命名版本：取名 → 200', (await nameIt('t-named', first.id, ' 11/20 賽程定稿 ')).ok);
    const afterName = (await snaps('t-named')).find((s) => s.id === first.id);
    t.check('命名版本：清單有名字（前後空白去掉）', afterName?.name === '11/20 賽程定稿' && afterName?.namedAt > 0, JSON.stringify(afterName));
    // 存很多次：沒命名的舊版本被清掉，命名的留著
    for (let i = 0; i < 105; i++) {
      const next = structuredClone(fixture);
      next.events[0].title = `第 ${i} 次`;
      v = (await (await putV('t-named', next, v)).json()).updatedAt;
    }
    const many = await snaps('t-named');
    t.check('命名版本：存 105 次後命名的版本還在', many.some((s) => s.id === first.id && s.name === '11/20 賽程定稿'));
    t.check('命名版本：沒命名的舊版本照規則清掉', many.filter((s) => s.reason === 'write' && !s.name).length <= 100, String(many.length));
    const restored = await (await api(`/api/projects/t-named/snapshots/${first.id}`, authed)).json();
    t.check('命名版本：內容可以讀回', !firstDiff(canonical(fixture), canonical(restored.data)));
    t.check('命名版本：取消命名 → 200', (await nameIt('t-named', first.id, null)).ok);
    t.check('命名版本：取消後沒有名字', (await snaps('t-named')).find((s) => s.id === first.id)?.name === null);
  }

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
    t.check('名單：寫入後讀回 3 筆（沒設定時預設遮名）', r1.entries?.length === 3 && r1.entries[0].name === '王○明', JSON.stringify(r1.entries));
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
    {
      // 版本號（migration 0022）：since 一樣只回 unchanged；身分或姓名顯示方式不同 → 整份（不會拿錯人的版本）
      const get = async (since, tk) => (await api(`/api/projects/t-roster/roster?since=${encodeURIComponent(since)}`, tk ? { headers: { Authorization: `Bearer ${tk}` } } : {})).json();
      const same = await get(r3.version, token);
      t.check('名單版本：沒變 → unchanged', same.unchanged === true && same.entries === undefined, JSON.stringify(same).slice(0, 200));
      const pub = await get(r3.version, null);
      t.check('名單版本：沒登入拿管理者的標記 → 整份、已遮名、沒有匯入紀錄', Array.isArray(pub.entries) && pub.version !== r3.version
        && !('lastImport' in pub) && !JSON.stringify(pub).includes('王小明'), JSON.stringify(pub).slice(0, 300));
      await put('t-roster', { ...fixture, settings: { rosterNameMode: 'full' } });
      const shown = await get(pub.version, null);
      t.check('名單版本：改姓名顯示方式 → 重新下載', Array.isArray(shown.entries) && shown.version !== pub.version, JSON.stringify(shown).slice(0, 200));
      await put('t-roster', { ...fixture, settings: { rosterNameMode: 'mask' } });
    }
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
    const d0 = await (await drawApi('GET', null, null)).json();
    t.check('抽籤：還沒公布，導師（沒登入）讀不到組道', Object.keys(d0.codes ?? {}).length === 0 && JSON.stringify(d0.published) === '{}', JSON.stringify(d0));
    const pubApi = (body, auth = token) =>
      api('/api/projects/t-draws/draws/publish', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', ...(auth ? { Authorization: `Bearer ${auth}` } : {}) },
        body: JSON.stringify(body),
      });
    t.check('抽籤：沒帶密碼公布 → 401', (await pubApi({ grade: 6, published: true }, null)).status === 401);
    t.check('抽籤：公布年級不對 → 400', (await pubApi({ grade: 7, published: true })).status === 400);
    await pubApi({ grade: 6, published: true });
    const dp = await (await drawApi('GET', null, null)).json();
    t.check('抽籤：只公布六年級，導師只讀到六年級', Object.keys(dp.codes).sort().join() === '601-60M-男-1,602-大隊接力-全-1' && dp.published?.[6] > 0, JSON.stringify(dp));
    await pubApi({ grade: 5, published: true });
    const d1 = await (await drawApi('GET', null, null)).json();
    t.check('抽籤：公布後沒登入也讀得到（只有組別道次）', d1.codes?.['601-60M-男-1'] === '1-5' && d1.codes?.['501-4×100接力-女-1'] === '1-3', JSON.stringify(d1));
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
    await pubApi({ grade: 5, published: false });
    const d4 = await (await drawApi('GET', null, null)).json();
    t.check('抽籤：取消公布五年級，導師讀不到五年級', !('501-4×100接力-女-1' in d4.codes) && d4.codes['601-60M-男-1'] === '1-5', JSON.stringify(d4.codes));
  }

  // 成績登錄：記錄組密碼、寫入、公布、照片、權限（姓名都是假的）
  {
    const P = 't-results';
    const RPW = '記錄組pw1';
    const hdr = ({ admin, record } = {}) => ({
      ...(admin ? { Authorization: `Bearer ${admin}` } : {}),
      ...(record ? { 'X-Record-Password': encodeURIComponent(record) } : {}),
    });
    const asAdmin = { admin: token };
    const asRec = { record: RPW };
    const resApi = (path, method, body, auth) => api(`/api/projects/${P}/${path}`, {
      method,
      headers: { 'Content-Type': 'application/json', ...hdr(auth) },
      ...(body !== undefined ? { body: JSON.stringify(body) } : {}),
    });
    const unit = (id) => `results/${encodeURIComponent(id)}`;
    const U = '6-60M-男-heat';
    const row = (key, classCode, mark, extra = {}) => ({ key, classCode, heat: 1, lane: 3, mark, status: '', place: null, ...extra });
    await put(P, fixture);

    // 記錄組密碼
    t.check('成績：沒帶管理者密碼看記錄組密碼 → 401', (await resApi('record-password', 'GET')).status === 401);
    t.check('成績：記錄組密碼太短 → 400', (await resApi('record-password', 'PUT', { password: '12' }, asAdmin)).status === 400);
    const meta0 = await (await resApi('record-password', 'GET', undefined, asAdmin)).json();
    t.check('成績：一開始沒有記錄組密碼', meta0.set === false && meta0.updatedAt === null, JSON.stringify(meta0));
    t.check('成績：沒設定密碼時檢查 → 401', (await resApi('record-check', 'GET', undefined, asRec)).status === 401);
    t.check('成績：記錄組不能設定密碼 → 401', (await resApi('record-password', 'PUT', { password: 'abcd' }, asRec)).status === 401);
    await resApi('record-password', 'PUT', { password: RPW }, asAdmin);
    const meta1 = await (await resApi('record-password', 'GET', undefined, asAdmin)).json();
    t.check('成績：設定後 set = true', meta1.set === true && typeof meta1.updatedAt === 'number', JSON.stringify(meta1));
    t.check('成績：記錄組密碼正確 → 200', (await resApi('record-check', 'GET', undefined, asRec)).status === 200);
    t.check('成績：記錄組密碼錯誤 → 401', (await resApi('record-check', 'GET', undefined, { record: 'wrong' })).status === 401);
    t.check('成績：別的專案用同一個密碼 → 401',
      (await api('/api/projects/t-results-other/record-check', { headers: hdr(asRec) })).status === 401);

    // 寫入
    const body1 = { rows: [row('601-60M-男-1', '601', '8.53'), row('602-60M-男-1', '602', '', { status: 'DNS', lane: 4 })], qualifyN: 4 };
    t.check('成績：沒帶密碼 PUT → 401', (await resApi(unit(U), 'PUT', body1)).status === 401);
    t.check('成績：錯誤的記錄組密碼 PUT → 401', (await resApi(unit(U), 'PUT', body1, { record: 'wrong' })).status === 401);
    t.check('成績：單位編號不對 → 404', (await resApi(unit('6-鉛球-男-final'), 'PUT', body1, asRec)).status === 404);
    t.check('成績：輪次不對 → 404', (await resApi(unit('6-60M-男-semi'), 'PUT', body1, asRec)).status === 404);
    t.check('成績：內容不對 → 400', (await resApi(unit(U), 'PUT', { rows: [{ key: 'x' }] }, asRec)).status === 400);
    t.check('成績：rows 不是陣列 → 400', (await resApi(unit(U), 'PUT', { rows: {} }, asRec)).status === 400);
    t.check('成績：班級和單位年級不同 → 400', (await resApi(unit(U), 'PUT', { rows: [row('501-60M-男-1', '501', '9.1')] }, asRec)).status === 400);
    t.check('成績：key 重複 → 400',
      (await resApi(unit(U), 'PUT', { rows: [row('601-60M-男-1', '601', '9'), row('601-60M-男-1', '601', '8')] }, asRec)).status === 400);
    const w1 = await resApi(unit(U), 'PUT', body1, asRec);
    const w1Body = await w1.json();
    t.check('成績：記錄組 PUT → 200', w1.ok && w1Body.unit?.status === 'draft' && w1Body.unit?.updatedBy === 'record' && w1Body.unit?.qualifyN === 4,
      JSON.stringify(w1Body));
    // 沒帶 qualifyN 時保留原值
    const w2 = await (await resApi(unit(U), 'PUT', { rows: [row('601-60M-男-1', '601', '8.50')], ruleId: 'individual6' }, asRec)).json();
    t.check('成績：沒帶 qualifyN 時保留原值', w2.unit?.qualifyN === 4 && w2.unit?.ruleId === 'individual6' && w2.unit?.rows?.length === 1,
      JSON.stringify(w2.unit));
    await resApi(unit('3-大隊接力-全-final'), 'PUT', { rows: [row('301-大隊接力-全', '301', '3:05.2')] }, asRec);

    // 讀取：一般人看不到草稿
    const pub0 = await (await resApi('results', 'GET')).json();
    t.check('成績：一般人看不到草稿', Array.isArray(pub0.units) && pub0.units.length === 0, JSON.stringify(pub0));
    const rec0 = await (await resApi('results', 'GET', undefined, asRec)).json();
    t.check('成績：記錄組看得到草稿', rec0.units?.length === 2 && rec0.units.find((u) => u.id === U)?.rows?.[0]?.mark === '8.50',
      JSON.stringify(rec0));

    // 照片（假的 JPEG 內容）
    const jpeg = new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 1, 2, 3, 4, 0xff, 0xd9]);
    const upload = (u, data, type, auth) => api(`/api/projects/${P}/${unit(u)}/photos`, {
      method: 'POST', headers: { 'Content-Type': type, ...hdr(auth) }, body: data,
    });
    t.check('照片：沒帶密碼上傳 → 401', (await upload(U, jpeg, 'image/jpeg')).status === 401);
    t.check('照片：不是圖片 → 415', (await upload(U, jpeg, 'text/plain', asRec)).status === 415);
    t.check('照片：太大 → 413', (await upload(U, new Uint8Array(1_500_001), 'image/jpeg', asRec)).status === 413);
    const up = await upload(U, jpeg, 'image/jpeg', asRec);
    const photoId = (await up.json()).id;
    t.check('照片：記錄組上傳 → id', up.ok && typeof photoId === 'string', String(photoId));
    const photo = (auth) => api(`/api/projects/${P}/photos/${photoId}`, { headers: hdr(auth) });
    t.check('照片：公布前一般人讀 → 404', (await photo()).status === 404);
    const recPhoto = await photo(asRec);
    const recBytes = new Uint8Array(await recPhoto.arrayBuffer());
    t.check('照片：公布前記錄組讀得到原內容', recPhoto.ok && recPhoto.headers.get('Content-Type') === 'image/jpeg'
      && recBytes.length === jpeg.length && recBytes.every((b, i) => b === jpeg[i]));
    const rec1 = await (await resApi('results', 'GET', undefined, asRec)).json();
    t.check('照片：單位列出照片（沒有內容）', rec1.units.find((u) => u.id === U)?.photos?.[0]?.id === photoId
      && rec1.units.find((u) => u.id === U)?.photos?.[0]?.size === jpeg.length);

    // 公布
    t.check('公布：沒帶密碼 → 401', (await resApi(`${unit(U)}/publish`, 'POST', { published: true })).status === 401);
    t.check('公布：記錄組不能公布', [401, 403].includes((await resApi(`${unit(U)}/publish`, 'POST', { published: true }, asRec)).status));
    t.check('公布：內容不對 → 400', (await resApi(`${unit(U)}/publish`, 'POST', { published: 'yes' }, asAdmin)).status === 400);
    const pubRes = await (await resApi(`${unit(U)}/publish`, 'POST', { published: true }, asAdmin)).json();
    t.check('公布：管理者公布', pubRes.unit?.status === 'published' && typeof pubRes.unit?.publishedAt === 'number', JSON.stringify(pubRes));
    const pub1 = await (await resApi('results', 'GET')).json();

    // 成績版本號（migration 0021）：since 一樣 → 只回 unchanged；有變動 → 整份；記錄組的標記和一般人不同
    {
      const tag = pub1.version;
      t.check('版本：回應帶 version', typeof tag === 'string' && tag.endsWith('p'), String(tag));
      const same = await (await resApi(`results?since=${encodeURIComponent(tag)}`, 'GET')).json();
      t.check('版本：沒變 → unchanged', same.unchanged === true && same.version === tag && same.units === undefined, JSON.stringify(same));
      const recSame = await (await resApi(`results?since=${encodeURIComponent(tag)}`, 'GET', undefined, asRec)).json();
      t.check('版本：記錄組拿一般人的標記 → 整份', Array.isArray(recSame.units) && recSame.version?.endsWith('s'), JSON.stringify(recSame).slice(0, 200));
      await resApi(unit('3-大隊接力-全-final'), 'PUT', { rows: [row('301-大隊接力-全', '301', '3:05.1')] }, asRec);
      const after = await (await resApi(`results?since=${encodeURIComponent(tag)}`, 'GET')).json();
      t.check('版本：存過草稿 → 版本變了、一般人仍看不到草稿', after.unchanged === undefined && after.version !== tag
        && after.units?.length === 1 && after.units[0].id === U, JSON.stringify(after).slice(0, 300));
      const recAfter = await (await resApi('results', 'GET', undefined, asRec)).json();
      t.check('版本：暫存後記錄組讀到最新草稿', recAfter.units?.find((u) => u.id === '3-大隊接力-全-final')?.rows?.[0]?.mark === '3:05.1');
    }
    t.check('公布：一般人只看到已公布的單位', pub1.units?.length === 1 && pub1.units[0].id === U && pub1.units[0].rows[0].mark === '8.50',
      JSON.stringify(pub1));
    t.check('照片：公布後一般人讀得到', (await photo()).ok);

    const recPut = await resApi(unit(U), 'PUT', { rows: [] }, asRec);
    t.check('公布後：記錄組 PUT → 403 published', recPut.status === 403 && (await recPut.json()).error === 'published');
    t.check('公布後：記錄組上傳照片 → 403', (await upload(U, jpeg, 'image/jpeg', asRec)).status === 403);
    t.check('公布後：記錄組刪照片 → 403',
      (await api(`/api/projects/${P}/photos/${photoId}`, { method: 'DELETE', headers: hdr(asRec) })).status === 403);
    const adminPut = await (await resApi(unit(U), 'PUT', { rows: [row('601-60M-男-1', '601', '8.49')] }, asAdmin)).json();
    t.check('公布後：管理者可以改，仍是已公布', adminPut.unit?.status === 'published' && adminPut.unit?.updatedBy === 'admin'
      && adminPut.unit?.rows?.[0]?.mark === '8.49', JSON.stringify(adminPut));

    // 公布還沒有成績的單位（建立空的單位）、取消公布
    const pubEmpty = await (await resApi(`${unit('5-壘球擲遠-女-final')}/publish`, 'POST', { published: true }, asAdmin)).json();
    t.check('公布：沒有成績的單位也能公布', pubEmpty.unit?.status === 'published' && pubEmpty.unit?.rows?.length === 0, JSON.stringify(pubEmpty));
    const unpub = await (await resApi(`${unit(U)}/publish`, 'POST', { published: false }, asAdmin)).json();
    t.check('取消公布：回到草稿', unpub.unit?.status === 'draft' && unpub.unit?.publishedAt === null, JSON.stringify(unpub));
    t.check('取消公布後：照片一般人讀 → 404', (await photo()).status === 404);

    // 刪照片
    t.check('照片：沒帶密碼刪除 → 401', (await api(`/api/projects/${P}/photos/${photoId}`, { method: 'DELETE' })).status === 401);
    t.check('照片：記錄組刪除（未公布）', (await api(`/api/projects/${P}/photos/${photoId}`, { method: 'DELETE', headers: hdr(asRec) })).ok);
    t.check('照片：刪除後讀 → 404', (await photo(asAdmin)).status === 404);
    t.check('照片：不合法的照片編號 → 404', (await api(`/api/projects/${P}/photos/not-a-photo`, { headers: hdr(asAdmin) })).status === 404);

    // 存檔版本檢查（N3）：X-Base-Version = 裝置看到的單位 updatedAt（沒有這個單位 = none）；版本不同 → 409，不寫入
    {
      const V = '6-100M-男-final';
      const putV = (u, body, auth, base) => api(`/api/projects/${P}/${unit(u)}`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json', ...hdr(auth), ...(base !== undefined ? { 'X-Base-Version': String(base) } : {}) },
        body: JSON.stringify(body),
      });
      const markOfV = async () => (await (await resApi('results', 'GET', undefined, asRec)).json()).units?.find((u) => u.id === V)?.rows?.[0]?.mark;
      const v0 = await putV(V, { rows: [row('601-100M-男-1', '601', '14.1')] }, asRec);
      const v0Body = await v0.json();
      t.check('版本檢查：不帶 X-Base-Version 仍可存（舊版前端）', v0.status === 200 && typeof v0Body.unit?.updatedAt === 'number', JSON.stringify(v0Body));
      const ver1 = v0Body.unit.updatedAt;
      const v1 = await putV(V, { rows: [row('601-100M-男-1', '601', '14.2')] }, asRec, ver1);
      const v1Body = await v1.json();
      t.check('版本檢查：同版本存檔 → 200，版本變大', v1.status === 200 && v1Body.unit?.updatedAt > ver1 && v1Body.unit?.rows?.[0]?.mark === '14.2',
        JSON.stringify(v1Body));
      const ver2 = v1Body.unit.updatedAt;
      const stale = await putV(V, { rows: [row('601-100M-男-1', '601', '99.9')] }, asRec, ver1);
      const staleBody = await stale.json();
      t.check('版本檢查：舊版本 → 409 並回傳雲端目前的單位', stale.status === 409 && staleBody.error === 'conflict'
        && staleBody.unit?.updatedAt === ver2 && staleBody.unit?.rows?.[0]?.mark === '14.2', JSON.stringify(staleBody));
      t.check('版本檢查：409 時資料沒被蓋掉', (await markOfV()) === '14.2');
      t.check('版本檢查：已有單位但帶 none → 409', (await putV(V, { rows: [] }, asRec, 'none')).status === 409 && (await markOfV()) === '14.2');
      t.check('版本檢查：格式不對 → 400', (await putV(V, { rows: [] }, asRec, 'abc')).status === 400 && (await markOfV()) === '14.2');
      const absent = await putV('6-100M-女-final', { rows: [] }, asRec, 12345);
      const absentBody = await absent.json();
      t.check('版本檢查：帶版本但雲端沒有這個單位 → 409（unit = null）', absent.status === 409 && absentBody.unit === null, JSON.stringify(absentBody));
      t.check('版本檢查：新單位帶 none → 200',
        (await putV('6-100M-女-final', { rows: [row('601-100M-女-1', '601', '15.0')] }, asRec, 'none')).status === 200);
      // 上傳照片會建立空的單位，回傳它的版本；用這個版本存成績
      const upW = await (await upload('5-100M-男-final', jpeg, 'image/jpeg', asRec)).json();
      t.check('版本檢查：上傳照片回傳單位版本', typeof upW.unitUpdatedAt === 'number', JSON.stringify(upW));
      t.check('版本檢查：用照片回傳的版本存成績 → 200',
        (await putV('5-100M-男-final', { rows: [row('501-100M-男-1', '501', '15.5')] }, asRec, upW.unitUpdatedAt)).status === 200);
      // 公布後：記錄組帶正確版本也不能改（權限和版本在同一個寫入條件裡）；管理者可以
      await resApi(`${unit(V)}/publish`, 'POST', { published: true }, asAdmin);
      const recPub = await putV(V, { rows: [row('601-100M-男-1', '601', '13.0')] }, asRec, ver2);
      t.check('版本檢查：公布後記錄組帶正確版本 → 403 published', recPub.status === 403 && (await recPub.json()).error === 'published'
        && (await markOfV()) === '14.2');
      const adminPub = await putV(V, { rows: [row('601-100M-男-1', '601', '13.9')] }, asAdmin, ver2);
      t.check('版本檢查：公布後管理者帶正確版本 → 200', adminPub.status === 200 && (await markOfV()) === '13.9');
    }

    // 決賽抽籤後公布道次：導師（一般人）只有在管理者按「公布決賽道次」後才在 finalLanes 看到組道
    {
      const H = '5-60M-女-heat';
      const F = '5-60M-女-final';
      const lanesOf = async () => (await (await resApi('results', 'GET')).json()).finalLanes?.[F];
      const lanes = (published, auth = asAdmin) => resApi(`${unit(F)}/lanes`, 'POST', { published }, auth);
      await resApi(unit(H), 'PUT', { rows: [row('501-60M-女-1', '501', '9.1'), row('502-60M-女-1', '502', '9.4')], qualifyN: 2 }, asRec);
      await resApi(`${unit(H)}/publish`, 'POST', { published: true }, asAdmin);
      t.check('決賽道次：還沒有決賽單位時公布 → 404', (await lanes(true)).status === 404);
      const drawn = await (await resApi(unit(F), 'PUT', {
        rows: [row('501-60M-女-1', '501', '', { heat: null, lane: 2 }), row('502-60M-女-1', '502', '', { heat: null, lane: 5 })],
      }, asRec)).json();
      t.check('決賽道次：抽籤存檔後還沒公布', drawn.unit?.lanesPublishedAt === null, JSON.stringify(drawn));
      t.check('決賽道次：預賽已公布、道次還沒公布 → 一般人看不到組道', (await lanesOf()) === undefined);
      t.check('決賽道次：沒帶密碼公布 → 401', (await lanes(true, {})).status === 401);
      t.check('決賽道次：記錄組不能公布', [401, 403].includes((await lanes(true, asRec)).status));
      t.check('決賽道次：內容不對 → 400', (await resApi(`${unit(F)}/lanes`, 'POST', { published: 'yes' }, asAdmin)).status === 400);
      t.check('決賽道次：預賽單位不能公布道次 → 400', (await resApi(`${unit(H)}/lanes`, 'POST', { published: true }, asAdmin)).status === 400);
      t.check('決賽道次：GET → 405', (await resApi(`${unit(F)}/lanes`, 'GET', undefined, asAdmin)).status === 405);
      const on = await (await lanes(true)).json();
      t.check('決賽道次：管理者公布 → lanesPublishedAt，成績版本不變', typeof on.unit?.lanesPublishedAt === 'number'
        && on.unit?.updatedAt === drawn.unit.updatedAt && on.unit?.status === 'draft', JSON.stringify(on));
      t.check('決賽道次：公布後一般人看到 key、組、道', JSON.stringify(await lanesOf())
        === JSON.stringify([{ key: '501-60M-女-1', heat: null, lane: 2 }, { key: '502-60M-女-1', heat: null, lane: 5 }]));
      const again = await (await lanes(true)).json();
      t.check('決賽道次：再公布一次，公布時間不變', again.unit?.lanesPublishedAt === on.unit.lanesPublishedAt, JSON.stringify(again));
      // 公布後改道次（記錄組存檔）：一般人看到的跟著更新，公布狀態保留
      const moved = await (await resApi(unit(F), 'PUT', {
        rows: [row('501-60M-女-1', '501', '', { heat: null, lane: 4 }), row('502-60M-女-1', '502', '', { heat: null, lane: 5 })],
      }, asRec)).json();
      t.check('決賽道次：公布後改道次，公布狀態保留', moved.unit?.lanesPublishedAt === on.unit.lanesPublishedAt, JSON.stringify(moved));
      t.check('決賽道次：公布後改道次，一般人看到新的', (await lanesOf())?.[0]?.lane === 4);
      const off = await (await lanes(false)).json();
      t.check('決賽道次：取消公布 → null', off.unit?.lanesPublishedAt === null && off.unit?.rows?.[0]?.lane === 4, JSON.stringify(off));
      t.check('決賽道次：取消公布後一般人看不到組道', (await lanesOf()) === undefined);
      // 管理者、記錄組讀到的單位有道次與公布狀態（列印檢錄名單、成績記錄表用）
      const recUnit = (await (await resApi('results', 'GET', undefined, asRec)).json()).units?.find((u) => u.id === F);
      t.check('決賽道次：記錄組讀得到草稿決賽的道次', recUnit?.rows?.[0]?.lane === 4 && recUnit?.lanesPublishedAt === null, JSON.stringify(recUnit));
      // 決賽成績公布：整個單位公開，道次一起公開（不放在 finalLanes）
      await resApi(`${unit(F)}/publish`, 'POST', { published: true }, asAdmin);
      const pubAll = await (await resApi('results', 'GET')).json();
      t.check('決賽道次：決賽公布後一般人讀到整個單位（含道次）', pubAll.units?.find((u) => u.id === F)?.rows?.[0]?.lane === 4
        && pubAll.finalLanes?.[F] === undefined, JSON.stringify(pubAll.finalLanes));
      await resApi(`${unit(F)}/publish`, 'POST', { published: false }, asAdmin);
      await resApi(`${unit(H)}/publish`, 'POST', { published: false }, asAdmin);
    }

    // 老師看到的名次（settings.resultsPublicPlaces；沒設定 = 前 6 名）：伺服器先拿掉後面的成績，管理者、記錄組看全部
    {
      const F = '4-60M-男-final';
      const H = '4-60M-男-heat';
      const rows9 = Array.from({ length: 9 }, (_, i) => row(`40${i + 1}-60M-男-1`, `40${i + 1}`, `9.${i + 1}`, { heat: null, lane: i + 1 }));
      await resApi(unit(F), 'PUT', { rows: rows9 }, asRec);
      await resApi(`${unit(F)}/publish`, 'POST', { published: true }, asAdmin);
      await resApi(unit(H), 'PUT', { rows: rows9, qualifyN: 8 }, asRec);
      await resApi(`${unit(H)}/publish`, 'POST', { published: true }, asAdmin);
      const read = async (auth) => (await resApi('results', 'GET', undefined, auth)).json();
      const unitOf = (body, id) => body.units?.find((u) => u.id === id);
      const marks = (u) => (u?.rows ?? []).filter((r) => r.mark !== '').map((r) => r.mark);

      // 2026-11-23：導師要看得到每個學生的成績，名次只在畫面上標勾選的 → 伺服器原樣送出成績，另給 publicPlaces
      let pub = await read();
      let fin = unitOf(pub, F);
      t.check('公開名次：沒設定 → publicPlaces 是第 1～6 名', JSON.stringify(pub.publicPlaces) === '[1,2,3,4,5,6]', JSON.stringify(pub.publicPlaces));
      t.check('公開名次：導師也拿得到每個人的成績（9 人）', marks(fin).length === 9, JSON.stringify(fin?.rows));
      t.check('公開名次：預賽每個人的成績都拿得到', marks(unitOf(pub, H)).length === 9, JSON.stringify(unitOf(pub, H)?.rows));
      const adm = await read(asAdmin);
      t.check('公開名次：管理者看得到全部名次', adm.publicPlaces === null && marks(unitOf(adm, F)).length === 9);
      const rec = await read(asRec);
      t.check('公開名次：記錄組看得到全部名次', rec.publicPlaces === null && marks(unitOf(rec, F)).length === 9);

      await put(P, { ...fixture, settings: { resultsPublicPlaces: 3 } });
      pub = await read();
      t.check('公開名次：舊的「前 3 名」設定 → publicPlaces [1,2,3]、成績照樣都有', JSON.stringify(pub.publicPlaces) === '[1,2,3]' && marks(unitOf(pub, F)).length === 9);

      await put(P, { ...fixture, settings: { resultsPublicPlaces: 'all' } });
      pub = await read();
      t.check('公開名次：設全部 → publicPlaces null', pub.publicPlaces === null && marks(unitOf(pub, F)).length === 9);
      await put(P, { ...fixture, settings: { resultsPublicPlaces: [1, 2, 4] } });
      {
        const pick = await (await api(`/api/projects/${P}/results`)).json();
        t.check('公開名次：勾 1、2、4 → publicPlaces [1,2,4]', JSON.stringify(pick.publicPlaces) === '[1,2,4]');
      }
      t.check('公開名次：勾的名次重複 → 400', (await put(P, { ...fixture, settings: { resultsPublicPlaces: [1, 1] } })).status === 400);
      t.check('公開名次：不合格的設定 → 400', (await put(P, { ...fixture, settings: { resultsPublicPlaces: 0 } })).status === 400);
      t.check('排道規則：同一道用兩次 → 400', (await put(P, { ...fixture, settings: { finalLaneRule: { mode: 'rank', order: [3, 3] } } })).status === 400);
      t.check('排道規則：合格 → 200', (await put(P, { ...fixture, settings: { finalLaneRule: { mode: 'draw', order: [3, 4, 2, 5, 6, 1] } } })).ok);

      await resApi(`${unit(F)}/publish`, 'POST', { published: false }, asAdmin);
      await resApi(`${unit(H)}/publish`, 'POST', { published: false }, asAdmin);
    }

    // 名單：遮名模式下，記錄組拿到全名但沒有匯入紀錄
    await put(P, { ...fixture, settings: { rosterNameMode: 'mask' } });
    await api(`/api/projects/${P}/roster`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json', ...hdr(asAdmin) },
      body: JSON.stringify({ classes: ['601'], entries: [{
        id: '601-60M-男-1', classCode: '601', grade: 6, item: '60M', gender: '男', slot: 1, reserve: false, seat: '3', name: '林測試',
      }] }),
    });
    const rosterAnon = await (await api(`/api/projects/${P}/roster`)).json();
    const rosterRec = await (await api(`/api/projects/${P}/roster`, { headers: hdr(asRec) })).json();
    t.check('名單：遮名模式下一般人拿到遮好的名字', rosterAnon.entries?.[0]?.name === '林○試', JSON.stringify(rosterAnon.entries));
    t.check('名單：記錄組拿到全名、沒有匯入紀錄', rosterRec.entries?.[0]?.name === '林測試' && rosterRec.lastImport === undefined,
      JSON.stringify(rosterRec));

    // 停用記錄組密碼
    await resApi('record-password', 'PUT', { password: null }, asAdmin);
    t.check('成績：停用後記錄組密碼 → 401', (await resApi('record-check', 'GET', undefined, asRec)).status === 401);
    t.check('成績：停用後記錄組不能寫入', (await resApi(unit(U), 'PUT', body1, asRec)).status === 401);
  }

  // ---- 檢錄地點：獨立欄位（不進 extra）、長度限制 ----
  {
    t.check('檢錄地點：場地、賽程讀回相同', back.venues[0].checkInPlace === '司令台左側' && back.events[0].checkInPlace === '穿堂前「集合區」',
      JSON.stringify([back.venues[0], back.events[0]?.checkInPlace]));
    const tooLongPlace = structuredClone(fixture);
    tooLongPlace.venues[0].checkInPlace = '長'.repeat(41);
    t.check('檢錄地點超過 40 字 → 400', (await put('t-checkin', tooLongPlace)).status === 400);
    t.check('地圖上的圈：場地、賽程讀回相同（含圈裡的其他屬性）',
      back.venues[0].mapMarker?.x === 0.25 && back.venues[0].checkInMarker?.note === '圈裡的其他屬性也保留' && back.events[0].checkInMarker?.r === 0.5,
      JSON.stringify([back.venues[0], back.events[0]?.checkInMarker]));
    for (const [label, bad] of [
      ['x 超過 1', { mapId: 'm', x: 1.5, y: 0.5, r: 0.1 }],
      ['半徑 0', { mapId: 'm', x: 0.5, y: 0.5, r: 0 }],
      ['沒有 mapId', { x: 0.5, y: 0.5, r: 0.1 }],
      ['不是物件', 'A1'],
    ]) {
      const badMarker = structuredClone(fixture);
      badMarker.events[0].checkInMarker = bad;
      t.check(`地圖上的圈不合法（${label}）→ 400`, (await put('t-checkin', badMarker)).status === 400);
    }
    const cleared = structuredClone(fixture);
    delete cleared.venues[0].checkInPlace;
    delete cleared.venues[0].mapMarker;
    delete cleared.events[0].checkInMarker;
    cleared.events[0].checkInPlace = '';
    await put('t-checkin', cleared);
    const c1 = await get('t-checkin');
    t.check('檢錄地點、圈：拿掉後讀回沒有這個屬性、空字串讀回空字串',
      !('checkInPlace' in c1.venues[0]) && !('mapMarker' in c1.venues[0]) && !('checkInMarker' in c1.events[0]) && c1.events[0].checkInPlace === '',
      JSON.stringify([c1.venues[0], c1.events[0]?.checkInPlace]));
  }

  // ---- 場地地圖：所有人都能看；上傳、刪除限管理者 ----
  {
    const P = 't-venue-maps';
    await put(P, fixture);
    const png = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 1, 2, 3]);
    const path = (venueId, kind) => `/api/projects/${P}/venue-images/${encodeURIComponent(venueId)}/${kind}`;
    const upload = (venueId, kind, data, type, auth = token) => api(path(venueId, kind), {
      method: 'PUT', headers: { 'Content-Type': type, ...(auth ? { Authorization: `Bearer ${auth}` } : {}) }, body: data,
    });
    const list = async () => (await (await api(`/api/projects/${P}/venue-images`)).json()).images;
    t.check('地圖：一開始沒有', Array.isArray(await list()) && (await list()).length === 0);
    t.check('地圖：沒帶密碼上傳 → 401', (await upload('A', 'venue', png, 'image/png', null)).status === 401);
    t.check('地圖：錯誤密碼上傳 → 401', (await upload('A', 'venue', png, 'image/png', 'wrong')).status === 401);
    t.check('地圖：不是圖片 → 415', (await upload('A', 'venue', png, 'text/html')).status === 415);
    t.check('地圖：SVG 不接受 → 415', (await upload('A', 'venue', png, 'image/svg+xml')).status === 415);
    t.check('地圖：太大 → 413', (await upload('A', 'venue', new Uint8Array(1_500_001), 'image/jpeg')).status === 413);
    t.check('地圖：空的 → 400', (await upload('A', 'venue', new Uint8Array(0), 'image/png')).status === 400);
    t.check('地圖：不存在的場地 → 404', (await upload('nope', 'venue', png, 'image/png')).status === 404);
    t.check('地圖：種類不對 → 404', (await upload('A', 'other', png, 'image/png')).status === 404);
    const up = await upload('A', 'venue', png, 'image/png');
    const upBody = await up.json();
    t.check('地圖：管理者上傳 → 200', up.ok && upBody.image?.venueId === 'A' && upBody.image?.kind === 'venue' && upBody.image?.size === png.length,
      JSON.stringify(upBody));
    const got = await api(path('A', 'venue'));
    const bytes = new Uint8Array(await got.arrayBuffer());
    t.check('地圖：一般人讀得到原內容', got.ok && got.headers.get('Content-Type') === 'image/png'
      && bytes.length === png.length && bytes.every((b, i) => b === png[i]));
    t.check('地圖：快取 5 分鐘、nosniff', got.headers.get('Cache-Control') === 'public, max-age=300'
      && got.headers.get('X-Content-Type-Options') === 'nosniff');
    t.check('地圖：還沒上傳的檢錄處地圖 → 404', (await api(path('A', 'checkin'))).status === 404);
    await upload('A', 'checkin', png, 'image/jpeg');
    const l1 = await list();
    t.check('地圖：清單列出兩張（不含內容）', l1.length === 2 && l1.every((m) => m.venueId === 'A' && typeof m.updatedAt === 'number' && !('data' in m)),
      JSON.stringify(l1));
    // 取代
    const png2 = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 9, 9]);
    await upload('A', 'venue', png2, 'image/webp');
    const got2 = await api(path('A', 'venue'));
    t.check('地圖：再上傳就取代', got2.headers.get('Content-Type') === 'image/webp' && (await got2.arrayBuffer()).byteLength === png2.length);
    t.check('地圖：取代後清單仍是兩張', (await list()).length === 2);
    // 存賽程不會清掉地圖
    await put(P, fixture);
    t.check('地圖：存賽程後地圖還在', (await list()).length === 2);
    t.check('地圖：GET 清單以外的方法 → 405', (await api(`/api/projects/${P}/venue-images`, { method: 'POST' })).status === 405);
    // 刪除
    t.check('地圖：沒帶密碼刪除 → 401', (await api(path('A', 'checkin'), { method: 'DELETE' })).status === 401);
    t.check('地圖：管理者刪除', (await api(path('A', 'checkin'), { method: 'DELETE', headers: { Authorization: `Bearer ${token}` } })).ok);
    t.check('地圖：刪除後讀 → 404', (await api(path('A', 'checkin'))).status === 404);
    t.check('地圖：刪除不存在的 → 404',
      (await api(path('A', 'checkin'), { method: 'DELETE', headers: { Authorization: `Bearer ${token}` } })).status === 404);
    t.check('地圖：其他專案看不到', (await (await api('/api/projects/t-fixture/venue-images')).json()).images.length === 0);

    // 賽程的檢錄處地圖（覆蓋場地的）
    const evPath = (eventId, kind = 'checkin') => `/api/projects/${P}/event-images/${encodeURIComponent(eventId)}/${kind}`;
    const evUpload = (eventId, data, type, auth = token, kind) => api(evPath(eventId, kind), {
      method: 'PUT', headers: { 'Content-Type': type, ...(auth ? { Authorization: `Bearer ${auth}` } : {}) }, body: data,
    });
    const full = async () => (await api(`/api/projects/${P}/venue-images`)).json();
    t.check('賽程地圖：一開始清單是空的', Array.isArray((await full()).eventImages) && (await full()).eventImages.length === 0);
    t.check('賽程地圖：沒帶密碼上傳 → 401', (await evUpload('ev-1', png, 'image/png', null)).status === 401);
    t.check('賽程地圖：不是圖片 → 415', (await evUpload('ev-1', png, 'application/pdf')).status === 415);
    t.check('賽程地圖：太大 → 413', (await evUpload('ev-1', new Uint8Array(1_500_001), 'image/png')).status === 413);
    t.check('賽程地圖：不存在的賽程 → 404', (await evUpload('nope', png, 'image/png')).status === 404);
    t.check('賽程地圖：只有 checkin 種類', (await evUpload('ev-1', png, 'image/png', token, 'venue')).status === 404);
    const evUp = await evUpload('ev-1', png2, 'image/jpeg');
    const evUpBody = await evUp.json();
    t.check('賽程地圖：管理者上傳 → 200', evUp.ok && evUpBody.image?.eventId === 'ev-1' && evUpBody.image?.kind === 'checkin', JSON.stringify(evUpBody));
    const evGot = await api(evPath('ev-1'));
    t.check('賽程地圖：一般人讀得到、快取 5 分鐘、nosniff', evGot.ok && evGot.headers.get('Content-Type') === 'image/jpeg'
      && (await evGot.arrayBuffer()).byteLength === png2.length && evGot.headers.get('Cache-Control') === 'public, max-age=300'
      && evGot.headers.get('X-Content-Type-Options') === 'nosniff');
    const f1 = await full();
    t.check('賽程地圖：清單列出（不含內容）', f1.eventImages.length === 1 && f1.eventImages[0].eventId === 'ev-1' && !('data' in f1.eventImages[0]),
      JSON.stringify(f1.eventImages));
    // 存賽程時拿掉這個賽程：清單不列出，但圖片保留（從版本紀錄還原後再出現）
    await put(P, { ...fixture, events: fixture.events.filter((e) => e.id !== 'ev-1') });
    t.check('賽程地圖：賽程刪除後清單不列出', (await full()).eventImages.length === 0);
    await put(P, fixture);
    t.check('賽程地圖：賽程還原後又出現', (await full()).eventImages.length === 1);
    t.check('賽程地圖：沒帶密碼刪除 → 401', (await api(evPath('ev-1'), { method: 'DELETE' })).status === 401);
    t.check('賽程地圖：管理者刪除', (await api(evPath('ev-1'), { method: 'DELETE', headers: { Authorization: `Bearer ${token}` } })).ok);
    t.check('賽程地圖：刪除後讀 → 404', (await api(evPath('ev-1'))).status === 404);
  }

  // ---- 校園地圖（底圖）：所有人都能看；上傳、改名、刪除限管理者 ----
  {
    const P = 't-base-maps';
    await put(P, fixture);
    const auth = { Authorization: `Bearer ${token}` };
    const jpeg = new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 5, 6, 7, 0xff, 0xd9]);
    const path = (mapId, q = '') => `/api/projects/${P}/base-maps/${mapId}${q}`;
    const up = (mapId, data, type, q = '', headers = auth) => api(path(mapId, q), { method: 'PUT', headers: { 'Content-Type': type, ...headers }, body: data });
    const maps = async () => (await (await api(`/api/projects/${P}/base-maps`)).json()).maps;
    t.check('校園地圖：一開始沒有', (await maps()).length === 0);
    t.check('校園地圖：沒帶密碼上傳 → 401', (await up('map-1', jpeg, 'image/jpeg', '', {})).status === 401);
    t.check('校園地圖：不是圖片 → 415', (await up('map-1', jpeg, 'text/plain')).status === 415);
    t.check('校園地圖：太大 → 413', (await up('map-1', new Uint8Array(1_500_001), 'image/jpeg')).status === 413);
    t.check('校園地圖：名稱太長 → 400', (await up('map-1', jpeg, 'image/jpeg', `?name=${'長'.repeat(41)}`)).status === 400);
    t.check('校園地圖：不合法的 id → 404', (await up('bad%20id', jpeg, 'image/jpeg')).status === 404);
    const u1 = await up('map-1', jpeg, 'image/jpeg', `?name=${encodeURIComponent('全校配置圖')}`);
    const u1Body = await u1.json();
    t.check('校園地圖：管理者上傳 → 200', u1.ok && u1Body.map?.id === 'map-1' && u1Body.map?.name === '全校配置圖', JSON.stringify(u1Body));
    const got = await api(path('map-1'));
    t.check('校園地圖：一般人讀得到、快取 5 分鐘、nosniff', got.ok && got.headers.get('Content-Type') === 'image/jpeg'
      && (await got.arrayBuffer()).byteLength === jpeg.length && got.headers.get('Cache-Control') === 'public, max-age=300'
      && got.headers.get('X-Content-Type-Options') === 'nosniff');
    // 更換圖片：沒帶 name 時保留名稱，id 不變
    await up('map-1', new Uint8Array([0x89, 0x50, 0x4e, 0x47, 1]), 'image/png');
    const m1 = await maps();
    t.check('校園地圖：更換圖片保留名稱與 id', m1.length === 1 && m1[0].id === 'map-1' && m1[0].name === '全校配置圖' && m1[0].size === 5,
      JSON.stringify(m1));
    const patch = (body, headers = auth) => api(path('map-1'), { method: 'PATCH', headers: { 'Content-Type': 'application/json', ...headers }, body: JSON.stringify(body) });
    t.check('校園地圖：沒帶密碼改名 → 401', (await patch({ name: '操場' }, {})).status === 401);
    t.check('校園地圖：空白名稱 → 400', (await patch({ name: '  ' })).status === 400);
    t.check('校園地圖：改名', (await patch({ name: '操場' })).ok && (await maps())[0].name === '操場');
    const listAll = await (await api(`/api/projects/${P}/venue-images`)).json();
    t.check('校園地圖：也列在地圖清單裡', listAll.baseMaps?.length === 1 && listAll.baseMaps[0].id === 'map-1', JSON.stringify(listAll));
    t.check('校園地圖：其他專案看不到', (await (await api('/api/projects/t-fixture/base-maps')).json()).maps.length === 0);
    t.check('校園地圖：清單只能 GET', (await api(`/api/projects/${P}/base-maps`, { method: 'POST', headers: auth })).status === 405);
    t.check('校園地圖：沒帶密碼刪除 → 401', (await api(path('map-1'), { method: 'DELETE' })).status === 401);
    t.check('校園地圖：管理者刪除', (await api(path('map-1'), { method: 'DELETE', headers: auth })).ok);
    t.check('校園地圖：刪除後讀 → 404', (await api(path('map-1'))).status === 404);
    t.check('校園地圖：賽程的圈不受影響', (await get(P)).venues[0].mapMarker?.mapId === 'map-fixture');
  }

  // ---- 清除全部成績：限管理者、要輸入確認文字、清除前封存、可以復原；名單、抽籤不動（姓名都是假的） ----
  {
    const P = 't-clear';
    const PP = `${P}-practice`;
    const RPW = '清除pw12';
    const auth = { Authorization: `Bearer ${token}` };
    const json = { 'Content-Type': 'application/json', ...auth };
    const asRec = { 'Content-Type': 'application/json', 'X-Record-Password': encodeURIComponent(RPW) };
    const row = (key, classCode, mark) => ({ key, classCode, heat: 1, lane: 3, mark, status: '', place: null });
    const A = encodeURIComponent('6-60M-男-heat');
    const B = encodeURIComponent('6-60M-男-final');
    const C = encodeURIComponent('5-60M-女-final');
    const putUnit = (id, u, rows, headers = json) => api(`/api/projects/${id}/results/${u}`, { method: 'PUT', headers, body: JSON.stringify({ rows }) });
    const results = async (id = P, headers = auth) => (await (await api(`/api/projects/${id}/results`, { headers })).json()).units ?? [];
    const status = async (id = P) => (await api(`/api/projects/${id}/results/clear`, { headers: auth })).json();
    const clear = (id = P, body = { confirm: '清除全部成績' }, headers = json) =>
      api(`/api/projects/${id}/results/clear`, { method: 'POST', headers, ...(body === undefined ? {} : { body: JSON.stringify(body) }) });
    const undo = (id = P, headers = auth) => api(`/api/projects/${id}/results/clear/undo`, { method: 'POST', headers });
    const markOf = (units, u) => units.find((x) => x.id === decodeURIComponent(u))?.rows?.[0]?.mark;
    const jpeg = new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 7, 7, 7, 0xff, 0xd9]);

    await put(P, fixture);
    await api(`/api/projects/${P}/roster`, { method: 'PUT', headers: json, body: JSON.stringify({ classes: ['601'],
      entries: [{ id: '601-60M-男-1', classCode: '601', grade: 6, item: '60M', gender: '男', slot: 1, reserve: false, seat: '3', name: '林清除' }] }) });
    await api(`/api/projects/${P}/draws`, { method: 'PUT', headers: json, body: JSON.stringify({ grade: 6, codes: { '601-60M-男-1': '1-5' } }) });
    await api(`/api/projects/${P}/record-password`, { method: 'PUT', headers: json, body: JSON.stringify({ password: RPW }) });
    await putUnit(P, A, [row('601-60M-男-1', '601', '8.53')], asRec);
    await putUnit(P, B, [row('601-60M-男-1', '601', '8.21')]);
    await api(`/api/projects/${P}/results/${B}/publish`, { method: 'POST', headers: json, body: JSON.stringify({ published: true }) });
    // 決賽道次公布狀態（lanes_published_at）也要跟著封存、復原
    await api(`/api/projects/${P}/results/${B}/lanes`, { method: 'POST', headers: json, body: JSON.stringify({ published: true }) });
    const up = await (await api(`/api/projects/${P}/results/${B}/photos`, { method: 'POST', headers: { ...auth, 'Content-Type': 'image/jpeg' }, body: jpeg })).json();
    const before = await results();

    // 權限
    t.check('清除成績：沒帶密碼查詢 → 401', (await api(`/api/projects/${P}/results/clear`)).status === 401);
    t.check('清除成績：記錄組查詢 → 401', (await api(`/api/projects/${P}/results/clear`, { headers: asRec })).status === 401);
    t.check('清除成績：沒帶密碼清除 → 401', (await clear(P, { confirm: '清除全部成績' }, { 'Content-Type': 'application/json' })).status === 401);
    t.check('清除成績：記錄組清除 → 401', (await clear(P, { confirm: '清除全部成績' }, asRec)).status === 401);
    t.check('清除成績：記錄組復原 → 401', (await undo(P, asRec)).status === 401);
    t.check('清除成績：只能 GET、POST', (await api(`/api/projects/${P}/results/clear`, { method: 'DELETE', headers: auth })).status === 405
      && (await api(`/api/projects/${P}/results/clear/undo`, { headers: auth })).status === 405);

    const s0 = await status();
    t.check('清除成績：目前筆數', s0.units === 2 && s0.published === 1 && s0.withMarks === 2 && s0.photos === 1 && s0.lastClear === null, JSON.stringify(s0));
    t.check('清除成績：還沒清除過，復原 → 404', (await undo()).status === 404);

    // 確認文字
    t.check('清除成績：確認文字不對 → 400', (await clear(P, { confirm: '清除成績' })).status === 400);
    t.check('清除成績：沒帶確認文字 → 400', (await clear(P, {})).status === 400);
    t.check('清除成績：不是 JSON → 400', (await api(`/api/projects/${P}/results/clear`, { method: 'POST', headers: json, body: '{x' })).status === 400);
    t.check('清除成績：確認文字不對時沒有清掉', (await results()).length === 2);

    // 清除
    const c1 = await clear();
    const c1Body = await c1.json();
    t.check('清除成績：清除 → 200、回傳筆數', c1.ok && typeof c1Body.clearId === 'number' && c1Body.units === 2 && c1Body.photos === 1, JSON.stringify(c1Body));
    t.check('清除成績：成績清空（管理者也看不到）', (await results()).length === 0 && (await results(P, {})).length === 0);
    t.check('清除成績：照片也清掉', (await api(`/api/projects/${P}/photos/${up.id}`, { headers: auth })).status === 404);
    const s1 = await status();
    t.check('清除成績：清除後筆數歸零、記下上一次清除',
      s1.units === 0 && s1.photos === 0 && s1.lastClear?.id === c1Body.clearId && s1.lastClear.unitCount === 2
      && s1.lastClear.photoCount === 1 && s1.lastClear.restoredAt === null && s1.lastClear.kind === 'clear', JSON.stringify(s1));
    t.check('清除成績：名單不動',
      (await (await api(`/api/projects/${P}/roster`, { headers: auth })).json()).entries?.[0]?.name === '林清除');
    t.check('清除成績：抽籤不動', (await (await api(`/api/projects/${P}/draws`, { headers: auth })).json()).codes?.['601-60M-男-1'] === '1-5');
    t.check('清除成績：賽程不動', (await get(P)).events.length === fixture.events.length);
    const c0 = await (await clear()).json();
    t.check('清除成績：沒有東西可以清 → 0 筆、不新增封存', c0.clearId === null && c0.units === 0 && c0.photos === 0
      && (await status()).lastClear?.id === c1Body.clearId, JSON.stringify(c0));

    // 復原
    const u1 = await undo();
    const u1Body = await u1.json();
    t.check('清除成績：復原 → 200', u1.ok && u1Body.restoredId === c1Body.clearId && u1Body.units === 2 && u1Body.photos === 1 && u1Body.setAside === null,
      JSON.stringify(u1Body));
    t.check('清除成績：復原後成績、公布狀態、照片都回來', JSON.stringify(await results()) === JSON.stringify(before));
    t.check('清除成績：復原後決賽道次的公布狀態也回來',
      typeof (await results()).find((u) => u.id === decodeURIComponent(B))?.lanesPublishedAt === 'number');
    t.check('清除成績：復原後公布的照片大家看得到', (await api(`/api/projects/${P}/photos/${up.id}`)).status === 200);
    const s2 = await status();
    t.check('清除成績：復原後標記已復原', typeof s2.lastClear?.restoredAt === 'number' && s2.units === 2, JSON.stringify(s2));
    t.check('清除成績：已經復原過，再復原 → 404', (await undo()).status === 404);

    // 清除後又輸入了新成績，再復原：新成績先另外封存，再按一次復原可以拿回來
    const c2 = await (await clear()).json();
    await putUnit(P, A, [row('601-60M-男-1', '601', '9.99')], asRec);
    await putUnit(P, C, [row('501-60M-女-1', '501', '10.1')], asRec);
    const u2 = await (await undo()).json();
    t.check('清除成績：復原時清除後才輸入的同一個項目先另外封存', u2.restoredId === c2.clearId && u2.setAside?.units === 1 && u2.units === 2,
      JSON.stringify(u2));
    const r2 = await results();
    t.check('清除成績：復原後是清除前的成績、其他新項目留著', markOf(r2, A) === '8.53' && markOf(r2, B) === '8.21' && markOf(r2, C) === '10.1',
      JSON.stringify(r2.map((u) => [u.id, u.rows[0]?.mark])));
    const s3 = await status();
    t.check('清除成績：另外封存的可以再復原', s3.lastClear?.id === u2.setAside?.id && s3.lastClear?.kind === 'undo' && s3.lastClear?.restoredAt === null,
      JSON.stringify(s3.lastClear));
    const u3 = await (await undo()).json();
    t.check('清除成績：再按一次復原拿回清除後輸入的成績', u3.restoredId === u2.setAside?.id && markOf(await results(), A) === '9.99', JSON.stringify(u3));

    // 練習場：清除只影響練習場
    await api(`/api/projects/${P}/practice`, { method: 'POST', headers: auth });
    await putUnit(PP, A, [row('601-60M-男-1', '601', '7.00')]);
    const officialBefore = await results();
    const cp = await (await clear(PP)).json();
    t.check('清除成績：練習場可以清除', cp.units === 1 && (await results(PP)).length === 0, JSON.stringify(cp));
    t.check('清除成績：清除練習場不影響正式版', JSON.stringify(await results()) === JSON.stringify(officialBefore));
    t.check('清除成績：練習場的清除紀錄和正式版分開', (await status(PP)).lastClear?.id === cp.clearId && (await status()).lastClear?.id !== cp.clearId);
    t.check('清除成績：練習場可以復原', (await undo(PP)).ok && markOf(await results(PP), A) === '7.00');
    await clear(PP);
    await api(`/api/projects/${P}/practice`, { method: 'POST', headers: auth });
    t.check('清除成績：重設練習場會清掉練習場的封存', (await status(PP)).lastClear === null && (await undo(PP)).status === 404);
  }

  // ---- 練習場：把正式專案複製到 <id>-practice（取代練習場原本的資料；成績不複製；正式專案完全不變） ----
  {
    const P = 't-official';
    const PP = `${P}-practice`;
    const auth = { Authorization: `Bearer ${token}` };
    const json = { 'Content-Type': 'application/json', ...auth };
    const RPW = '練習pw12';
    const practice = (id = P, headers = auth, method = 'POST') => api(`/api/projects/${id}/practice`, { method, headers });
    const png = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 9, 9]);
    const results = async (id) => (await (await api(`/api/projects/${id}/results`, { headers: auth })).json()).units ?? [];
    const row = (key, classCode, mark) => ({ key, classCode, heat: 1, lane: 3, mark, status: '', place: null });
    const U = encodeURIComponent('6-60M-男-heat');

    t.check('練習場：正式專案還不存在 → 404', (await practice()).status === 404);
    await put(P, { ...fixture, settings: { contact: '正式窗口', meetName: '測試運動會', classCounts: { 6: 2 }, rosterNameMode: 'mask' } });
    // 正式專案的附屬資料
    await api(`/api/projects/${P}/roster`, { method: 'PUT', headers: json, body: JSON.stringify({ classes: ['601'],
      entries: [{ id: '601-60M-男-1', classCode: '601', grade: 6, item: '60M', gender: '男', slot: 1, reserve: false, seat: '3', name: '林練習' }] }) });
    await api(`/api/projects/${P}/draws`, { method: 'PUT', headers: json, body: JSON.stringify({ grade: 6, codes: { '601-60M-男-1': '1-5' } }) });
    await api(`/api/projects/${P}/record-password`, { method: 'PUT', headers: json, body: JSON.stringify({ password: RPW }) });
    await api(`/api/projects/${P}/base-maps/map-1?name=${encodeURIComponent('校園')}`, { method: 'PUT', headers: { ...auth, 'Content-Type': 'image/png' }, body: png });
    await api(`/api/projects/${P}/venue-images/A/venue`, { method: 'PUT', headers: { ...auth, 'Content-Type': 'image/png' }, body: png });
    await api(`/api/projects/${P}/event-images/ev-1/checkin`, { method: 'PUT', headers: { ...auth, 'Content-Type': 'image/png' }, body: png });
    await api(`/api/projects/${P}/results/${U}`, { method: 'PUT', headers: json, body: JSON.stringify({ rows: [row('601-60M-男-1', '601', '8.11')] }) });
    const officialBefore = await get(P);
    const officialResultsBefore = await results(P);

    t.check('練習場：沒帶密碼 → 401', (await practice(P, {})).status === 401);
    t.check('練習場：錯誤密碼 → 401', (await practice(P, { Authorization: 'Bearer wrong' })).status === 401);
    t.check('練習場：只能 GET、POST', (await practice(P, auth, 'PUT')).status === 405);
    const info0 = await (await practice(P, auth, 'GET')).json();
    t.check('練習場：還沒建立', info0.exists === false && info0.copiedAt === null && info0.practiceId === PP, JSON.stringify(info0));
    t.check('練習場：沒帶密碼查詢 → 401', (await practice(P, {}, 'GET')).status === 401);
    t.check('練習場：不能從練習場再建練習場（沒有練習場 → 正式的路）', (await practice(PP)).status === 400);
    t.check('練習場：代碼太長 → 400', (await practice('a'.repeat(56))).status === 400);

    const c1 = await practice();
    const c1Body = await c1.json();
    t.check('練習場：管理者建立 → 200、回傳筆數', c1.ok && c1Body.practiceId === PP && c1Body.counts?.events === fixture.events.length
      && c1Body.counts.rosterEntries === 1 && c1Body.counts.drawCodes === 1 && c1Body.counts.baseMaps === 1
      && c1Body.counts.venueImages === 1 && c1Body.counts.eventImages === 1 && c1Body.counts.secrets >= 1, JSON.stringify(c1Body));
    const p1 = await get(PP);
    const { practiceCopiedAt, ...p1Settings } = p1.settings ?? {};
    const sameSchedule = !firstDiff(canonical({ ...officialBefore, updatedAt: 0 }), canonical({ ...p1, settings: p1Settings, updatedAt: 0 }));
    t.check('練習場：賽程、設定和正式專案相同', sameSchedule, firstDiff(canonical({ ...officialBefore, updatedAt: 0 }), canonical({ ...p1, settings: p1Settings, updatedAt: 0 })) || '');
    t.check('練習場：記下複製時間', practiceCopiedAt === c1Body.copiedAt);
    const info1 = await (await practice(P, auth, 'GET')).json();
    t.check('練習場：查詢建立時間', info1.exists === true && info1.copiedAt === c1Body.copiedAt, JSON.stringify(info1));
    const roster = await (await api(`/api/projects/${PP}/roster`, { headers: auth })).json();
    t.check('練習場：選手名單複製過去、沒有匯入紀錄', roster.entries?.[0]?.name === '林練習' && !roster.lastImport, JSON.stringify(roster));
    const draws = await (await api(`/api/projects/${PP}/draws`, { headers: auth })).json();
    t.check('練習場：抽籤結果複製過去、沒有儲存紀錄', draws.codes?.['601-60M-男-1'] === '1-5' && !draws.lastSave, JSON.stringify(draws));
    t.check('練習場：記錄組密碼相同', (await api(`/api/projects/${PP}/record-check`, { headers: { 'X-Record-Password': encodeURIComponent(RPW) } })).ok);
    const mapGot = await api(`/api/projects/${PP}/base-maps/map-1`);
    t.check('練習場：校園地圖複製過去', mapGot.ok && (await mapGot.arrayBuffer()).byteLength === png.length);
    t.check('練習場：場地、賽程地圖複製過去', (await api(`/api/projects/${PP}/venue-images/A/venue`)).ok
      && (await api(`/api/projects/${PP}/event-images/ev-1/checkin`)).ok);
    t.check('練習場：成績沒有複製', (await results(PP)).length === 0);
    const snaps = (await (await api(`/api/projects/${PP}/snapshots`, { headers: auth })).json()).snapshots;
    t.check('練習場：版本紀錄只有複製這一筆', snaps.length === 1, JSON.stringify(snaps));

    // 在練習場登錄成績、改賽程，再重設
    await api(`/api/projects/${PP}/results/${U}`, { method: 'PUT', headers: json, body: JSON.stringify({ rows: [row('601-60M-男-1', '601', '7.77')] }) });
    await put(PP, { ...p1, events: [], settings: p1.settings });
    t.check('練習場：可以在練習場登錄成績', (await results(PP)).length === 1);
    const c2 = await (await practice()).json();
    const p2 = await get(PP);
    t.check('練習場：重設後賽程回到正式版', p2.events.length === fixture.events.length && p2.updatedAt > p1.updatedAt);
    t.check('練習場：重設後練習的成績清掉', (await results(PP)).length === 0);
    t.check('練習場：重設時間更新', p2.settings.practiceCopiedAt === c2.copiedAt && c2.copiedAt >= c1Body.copiedAt);
    t.check('練習場：練習場的記錄組密碼可以另外設定', (await api(`/api/projects/${PP}/record-password`, { method: 'PUT', headers: json, body: JSON.stringify({ password: '另一組pw1' }) })).ok
      && (await api(`/api/projects/${PP}/record-check`, { headers: { 'X-Record-Password': encodeURIComponent('另一組pw1') } })).ok);
    t.check('練習場：之前的正式密碼在練習場不能用了（另外設定後）', (await api(`/api/projects/${PP}/record-check`, { headers: { 'X-Record-Password': encodeURIComponent(RPW) } })).status === 401);

    // 正式專案完全不變
    const officialAfter = await get(P);
    t.check('練習場：正式專案的賽程不變', !firstDiff(canonical(officialBefore), canonical(officialAfter)));
    t.check('練習場：正式專案的成績不變', JSON.stringify(await results(P)) === JSON.stringify(officialResultsBefore)
      && officialResultsBefore.length === 1);
    t.check('練習場：正式專案的名單不變',
      (await (await api(`/api/projects/${P}/roster`, { headers: auth })).json()).entries?.[0]?.name === '林練習');
  }

  // 選用：用正式資料快照做來回測試（不進版控）
  if (snapshotFile) {
    const snap = JSON.parse(readFileSync(snapshotFile, 'utf8'));
    await put('t-snapshot', snap);
    const snapBack = await get('t-snapshot');
    const d = firstDiff(canonical(snap), canonical(snapBack));
    t.check(`正式資料快照來回相同（${snap.events.length} 筆賽程）`, !d, d || '');
    t.check('讀回檢查：正式資料快照讀回符合寫入規則', !schemaIssues(snapBack), schemaIssues(snapBack));
    // 寫入列數：整份重寫 vs 只改一個賽程
    const full = await (await put('t-snap-rows', snap)).json();
    const one = structuredClone(snap);
    one.events[Math.floor(one.events.length / 2)].title += '（改）';
    const diffRes = await (await putV('t-snap-rows', one, full.updatedAt)).json();
    const same = await (await putV('t-snap-rows', one, diffRes.updatedAt)).json();
    const backOne = await get('t-snap-rows');
    const d2 = firstDiff(canonical({ ...one, updatedAt: 0 }), canonical({ ...backOne, updatedAt: 0 }));
    t.check(`正式資料：只改一個賽程讀回相同；寫入列數 整份 ${full.rowsWritten} → 只改一筆 ${diffRes.rowsWritten} → 沒改 ${same.rowsWritten}`,
      !d2 && diffRes.rowsWritten < full.rowsWritten / 5, d2 || '');
  }

  // N6 密碼猜測限制：IP＋專案計算記錄組密碼錯誤次數，10 分鐘內錯 20 次鎖 10 分鐘（429）。
  // 只鎖這個測試自己的專案代碼；管理者密碼（全站一組、範圍 admin）不在這裡連錯，避免鎖住其他測試。
  {
    const P = `t-guard-${Date.now()}`;
    const PW = 'guard-pw-1';
    const adminJson = { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` };
    const setPw = (password) => api(`/api/projects/${P}/record-password`, { method: 'PUT', headers: adminJson, body: JSON.stringify({ password }) });
    const check = (pw, project = P) => api(`/api/projects/${project}/record-check`, { headers: { 'X-Record-Password': encodeURIComponent(pw) } });

    t.check('密碼限制：記錄組密碼 5 個字 → 400（至少 6 個字）', (await setPw('12345')).status === 400);
    t.check('密碼限制：記錄組密碼 6 個字 → 200', (await setPw('123456')).ok);
    t.check('密碼限制：設定測試用密碼', (await setPw(PW)).ok);

    const wrong9 = [];
    for (let i = 0; i < 19; i++) wrong9.push((await check(`wrong-${i}`)).status);
    t.check('密碼限制：連錯 19 次都是 401（還沒鎖）', wrong9.every((s) => s === 401), wrong9.join(','));
    t.check('密碼限制：鎖定前正確密碼仍可用', (await check(PW)).status === 200);
    t.check('密碼限制：成功不會清除計數（正確密碼前後都一樣）', (await check(PW)).status === 200);

    const locked = await check('wrong-19');
    const lockedBody = await locked.json().catch(() => null);
    t.check('密碼限制：第 20 次錯 → 429 too_many_attempts', locked.status === 429 && lockedBody?.error === 'too_many_attempts', `${locked.status} ${JSON.stringify(lockedBody)}`);
    t.check('密碼限制：429 帶 retryAfter（秒，≤ 10 分鐘）與 Retry-After 標頭',
      typeof lockedBody?.retryAfter === 'number' && lockedBody.retryAfter > 0 && lockedBody.retryAfter <= 900 && Number(locked.headers.get('Retry-After')) === lockedBody.retryAfter);
    t.check('密碼限制：鎖定中正確密碼也 429（不能藉回應判斷猜對）', (await check(PW)).status === 429);
    t.check('密碼限制：鎖定中帶記錄組密碼讀成績也 429',
      (await api(`/api/projects/${P}/results`, { headers: { 'X-Record-Password': encodeURIComponent(PW) } })).status === 429);
    t.check('密碼限制：沒帶密碼的一般讀取不受影響', (await api(`/api/projects/${P}/results`)).status === 200);
    t.check('密碼限制：管理者密碼不受記錄組鎖定影響', (await api(`/api/projects/${P}/record-password`, { headers: adminJson })).status === 200);
    t.check('密碼限制：/api/auth 不受專案鎖定影響',
      (await (await api('/api/auth', { headers: { Authorization: `Bearer ${token}` } })).json()).admin === true);
    t.check('密碼限制：其他專案不受影響（錯誤 → 401 不是 429）', (await check('wrong', `${P}-other`)).status === 401);

    // 裝置記住了錯密碼、每次自動更新都帶著它：同一個錯密碼只算一次，不會把同一個網路的人都鎖住
    const same = [];
    for (let i = 0; i < 30; i++) same.push((await check('stale-pw', `${P}-same`)).status);
    t.check('密碼限制：同一個錯密碼重複 30 次都是 401（不會鎖）', same.every((x) => x === 401), same.join(','));
  }

  // 賽前準備：各組待辦（一次一個動作）與組別密碼。各組只能勾、加自己這一組；管理者全部都可以；記錄組密碼 = 記錄組
  {
    const P = `t-prep-${Date.now()}`;
    const adminJson = { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` };
    const RPW = 'record-prep-1';
    const CPW = 'competition-1';
    const SPW = 'results-pw-1';
    const asGroup = (groupId, pw) => ({ 'X-Prep-Group': groupId, 'X-Prep-Password': encodeURIComponent(pw) });
    const asRecord = { 'X-Record-Password': encodeURIComponent(RPW) };
    const todos = (headers = {}) => api(`/api/projects/${P}/prep-todos`, { headers });
    const op = (body, headers) => api(`/api/projects/${P}/prep-todos`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json', ...headers },
      body: JSON.stringify(body),
    });
    const setGroupPw = (groupId, password, headers = adminJson) =>
      api(`/api/projects/${P}/prep-passwords/${groupId}`, { method: 'PUT', headers, body: JSON.stringify({ password }) });

    await put(P, fixture);
    await api(`/api/projects/${P}/record-password`, { method: 'PUT', headers: adminJson, body: JSON.stringify({ password: RPW }) });

    // 組別密碼：只有管理者能設定、查看
    t.check('賽前準備：沒帶密碼設定組別密碼 → 401', (await setGroupPw('competition', CPW, { 'Content-Type': 'application/json' })).status === 401);
    t.check('賽前準備：記錄組不能設定組別密碼 → 401', (await setGroupPw('competition', CPW, { 'Content-Type': 'application/json', ...asRecord })).status === 401);
    t.check('賽前準備：組別密碼太短 → 400', (await setGroupPw('competition', '123')).status === 400);
    t.check('賽前準備：管理者設定競賽組、成績組密碼', (await setGroupPw('competition', CPW)).ok && (await setGroupPw('results', SPW)).ok);
    const meta = await (await api(`/api/projects/${P}/prep-passwords`, { headers: adminJson })).json();
    t.check('賽前準備：管理者看得到哪幾組設了密碼', meta.groups?.competition?.set === true && meta.groups?.results?.set === true && meta.groups?.record?.set === true);
    t.check('賽前準備：各組看不到密碼狀態 → 401', (await api(`/api/projects/${P}/prep-passwords`, { headers: asGroup('competition', CPW) })).status === 401);

    // 讀取：導師、工作人員（沒帶密碼）看不到
    t.check('賽前準備：沒帶密碼讀待辦 → 401', (await todos()).status === 401);
    t.check('賽前準備：組別密碼錯 → 401', (await todos(asGroup('competition', 'wrong-pw-1'))).status === 401);
    t.check('賽前準備：密碼對但組別不對 → 401', (await todos(asGroup('results', CPW))).status === 401);
    const asComp = await (await todos(asGroup('competition', CPW))).json();
    t.check('賽前準備：競賽組密碼讀得到，身分是競賽組', Array.isArray(asComp.todos) && asComp.who === 'competition', JSON.stringify(asComp));
    t.check('賽前準備：記錄組密碼 = 記錄組', (await (await todos(asRecord)).json()).who === 'record');
    t.check('賽前準備：管理者 = admin', (await (await todos(adminJson)).json()).who === 'admin');

    // 動作
    t.check('賽前準備：沒帶密碼做動作 → 401', (await op({ op: 'add', id: 'x1', text: '借發令槍', groupId: 'competition' }, {})).status === 401);
    t.check('賽前準備：不認得的動作 → 400', (await op({ op: 'move', id: 'x1' }, adminJson)).status === 400);
    t.check('賽前準備：文字超過 100 字 → 400', (await op({ op: 'add', id: 'x1', text: 'x'.repeat(101), groupId: null }, adminJson)).status === 400);
    t.check('賽前準備：競賽組加自己這一組 → 200', (await op({ op: 'add', id: 'c1', text: '借發令槍', groupId: 'competition' }, asGroup('competition', CPW))).ok);
    const crossAdd = await op({ op: 'add', id: 'c2', text: '幫成績組加', groupId: 'results' }, asGroup('competition', CPW));
    t.check('賽前準備：競賽組加到成績組 → 403', crossAdd.status === 403 && (await crossAdd.json()).message === '只能勾自己這一組的項目');
    t.check('賽前準備：各組不能加到管理組 → 403', (await op({ op: 'add', id: 'c3', text: '管理組的', groupId: null }, asGroup('competition', CPW))).status === 403);
    t.check('賽前準備：管理者加到記錄組、成績組、管理組',
      (await op({ op: 'add', id: 'r1', text: '匯入名單', groupId: 'record' }, adminJson)).ok &&
      (await op({ op: 'add', id: 's1', text: '確認積分規則', groupId: 'results' }, adminJson)).ok &&
      (await op({ op: 'add', id: 'm1', text: '存一份正式版本', groupId: null }, adminJson)).ok);

    const crossTick = await op({ op: 'toggle', id: 'r1', done: true }, asGroup('results', SPW));
    t.check('賽前準備：成績組不能勾記錄組 → 403', crossTick.status === 403);
    t.check('賽前準備：記錄組密碼不能勾成績組 → 403', (await op({ op: 'toggle', id: 's1', done: true }, asRecord)).status === 403);
    t.check('賽前準備：記錄組密碼勾記錄組 → 200', (await op({ op: 'toggle', id: 'r1', done: true }, asRecord)).ok);
    t.check('賽前準備：管理組只有管理者能勾 → 403', (await op({ op: 'toggle', id: 'm1', done: true }, asGroup('competition', CPW))).status === 403);
    t.check('賽前準備：各組不能刪管理者加的 → 403', (await op({ op: 'delete', id: 's1' }, asGroup('results', SPW))).status === 403);
    t.check('賽前準備：不存在的項目打勾 → 404', (await op({ op: 'toggle', id: 'nope', done: true }, adminJson)).status === 404);

    // 兩組同時打勾：各改各的一列，兩個勾都在
    const [a, b] = await Promise.all([
      op({ op: 'toggle', id: 'c1', done: true }, asGroup('competition', CPW)),
      op({ op: 'toggle', id: 's1', done: true }, asGroup('results', SPW)),
    ]);
    const after = (await (await todos(adminJson)).json()).todos;
    const doneOf = (id) => after.find((x) => x.id === id);
    t.check('賽前準備：兩組同時打勾，兩個都保留', a.ok && b.ok && doneOf('c1')?.done && doneOf('s1')?.done && doneOf('r1')?.done,
      JSON.stringify(after));
    t.check('賽前準備：記下誰勾的', doneOf('c1')?.doneBy === 'competition' && doneOf('s1')?.doneBy === 'results' && doneOf('r1')?.doneBy === 'record');
    t.check('賽前準備：競賽組刪自己加的 → 200', (await op({ op: 'delete', id: 'c1' }, asGroup('competition', CPW))).ok);
    t.check('賽前準備：管理者刪別組的 → 200', (await op({ op: 'delete', id: 's1' }, adminJson)).ok);

    // 停用組別密碼後就不能登入
    t.check('賽前準備：停用成績組密碼', (await setGroupPw('results', null)).ok);
    t.check('賽前準備：停用後成績組密碼 → 401', (await todos(asGroup('results', SPW))).status === 401);

    // 組別密碼錯的次數有自己的限制（prep:<專案>），同一個錯密碼只算一次。用另一個專案，前面錯的次數不算進來
    const L = `${P}-lock`;
    const lockTodos = (headers) => api(`/api/projects/${L}/prep-todos`, { headers });
    await put(L, fixture);
    await api(`/api/projects/${L}/prep-passwords/competition`, { method: 'PUT', headers: adminJson, body: JSON.stringify({ password: CPW }) });
    await api(`/api/projects/${L}/record-password`, { method: 'PUT', headers: adminJson, body: JSON.stringify({ password: RPW }) });
    const same = [];
    for (let i = 0; i < 25; i++) same.push((await lockTodos(asGroup('competition', 'stale-pw-1'))).status);
    t.check('賽前準備：同一個錯的組別密碼重複 25 次都是 401（不會鎖）', same.every((x) => x === 401), same.join(','));
    const wrong = [];
    for (let i = 0; i < 18; i++) wrong.push((await lockTodos(asGroup('competition', `bad-${i}-pw`))).status);
    t.check('賽前準備：組別密碼再連錯 18 次（共 19 次）都是 401', wrong.every((x) => x === 401), wrong.join(','));
    t.check('賽前準備：鎖定前正確的組別密碼可以用', (await lockTodos(asGroup('competition', CPW))).status === 200);
    t.check('賽前準備：組別密碼第 20 次錯 → 429', (await lockTodos(asGroup('competition', 'bad-19-pw'))).status === 429);
    t.check('賽前準備：鎖定中正確的組別密碼也 429', (await lockTodos(asGroup('competition', CPW))).status === 429);
    t.check('賽前準備：組別密碼鎖定不影響記錄組密碼', (await lockTodos(asRecord)).status === 200);
  }

  // P6 分工：各組依分工設定使用後台的工作（shared/staffJobs.ts）。預設：選手名單、抽籤、表格 → 競賽組；成績登錄 → 記錄組；成績公布 → 成績組
  {
    const P = `t-staff-${Date.now()}`;
    const adminJson = { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` };
    const RPW = 'staff-record-1';
    const RPW2 = 'staff-record-2';
    const CPW = 'staff-comp-1';
    const SPW = 'staff-results-1';
    const group = (groupId, pw) => ({ 'Content-Type': 'application/json', 'X-Prep-Group': groupId, 'X-Prep-Password': encodeURIComponent(pw) });
    const asRecord = { 'Content-Type': 'application/json', 'X-Record-Password': encodeURIComponent(RPW) };
    const comp = group('competition', CPW);
    const results = group('results', SPW);
    const drawsPut = (headers) => api(`/api/projects/${P}/draws`, { method: 'PUT', headers, body: JSON.stringify({ grade: 6, codes: {} }) });
    const patch = (headers, settings) => api(`/api/projects/${P}/settings`, { method: 'PATCH', headers, body: JSON.stringify({ settings }) });
    const publish = (headers) => api(`/api/projects/${P}/results/${encodeURIComponent('6-60M-男-heat')}/publish`, {
      method: 'POST', headers, body: JSON.stringify({ published: false }),
    });

    await put(P, fixture);
    await api(`/api/projects/${P}/record-password`, { method: 'PUT', headers: adminJson, body: JSON.stringify({ password: RPW }) });
    for (const [g, pw] of [['competition', CPW], ['results', SPW]]) {
      await api(`/api/projects/${P}/prep-passwords/${g}`, { method: 'PUT', headers: adminJson, body: JSON.stringify({ password: pw }) });
    }

    // 記錄組密碼 = 記錄組的組別密碼
    const meta = await (await api(`/api/projects/${P}/prep-passwords`, { headers: adminJson })).json();
    t.check('分工：記錄組密碼算記錄組的組別密碼（管理組別顯示已設定）', meta.groups?.record?.set === true, JSON.stringify(meta));
    t.check('分工：用組別密碼方式帶記錄組密碼 → 記錄組',
      (await (await api(`/api/projects/${P}/prep-todos`, { headers: group('record', RPW) })).json()).who === 'record');
    await api(`/api/projects/${P}/prep-passwords/record`, { method: 'PUT', headers: adminJson, body: JSON.stringify({ password: RPW2 }) });
    t.check('分工：在管理組別改記錄組密碼 → 記錄組密碼也換了',
      (await api(`/api/projects/${P}/record-check`, { headers: { 'X-Record-Password': encodeURIComponent(RPW2) } })).ok &&
      (await api(`/api/projects/${P}/record-check`, { headers: { 'X-Record-Password': encodeURIComponent(RPW) } })).status === 401);
    await api(`/api/projects/${P}/record-password`, { method: 'PUT', headers: adminJson, body: JSON.stringify({ password: RPW }) });

    // 抽籤分組：預設競賽組
    t.check('分工：競賽組可以存抽籤（預設負責抽籤）', (await drawsPut(comp)).ok);
    {
      const get = async (since, headers) => (await api(`/api/projects/${P}/draws${since ? `?since=${encodeURIComponent(since)}` : ''}`, headers ? { headers } : {})).json();
      const d = await get('', comp);
      t.check('抽籤版本：沒變 → unchanged', (await get(d.version, comp)).unchanged === true);
      const p = await get(d.version, null);
      t.check('抽籤版本：沒登入拿組別的標記 → 整份、沒有「上一次儲存」', p.codes !== undefined && !('lastSave' in p));
    }
    t.check('分工：競賽組讀抽籤有「上一次儲存」', 'lastSave' in (await (await api(`/api/projects/${P}/draws`, { headers: comp })).json()));
    t.check('分工：記錄組不能存抽籤 → 401', (await drawsPut(asRecord)).status === 401);
    t.check('分工：成績組不能存抽籤 → 401', (await drawsPut(results)).status === 401);
    t.check('分工：沒帶密碼不能存抽籤 → 401', (await drawsPut({ 'Content-Type': 'application/json' })).status === 401);

    // 成績公布：預設成績組
    t.check('分工：成績組可以公布成績（不是 401／403）', ![401, 403].includes((await publish(results)).status));
    t.check('分工：競賽組不能公布 → 401', (await publish(comp)).status === 401);

    // 各組改自己頁面上的設定
    t.check('分工：沒帶密碼改設定 → 401', (await patch({ 'Content-Type': 'application/json' }, { drawLanes: 6 })).status === 401);
    t.check('分工：競賽組改每組幾道 → 200', (await patch(comp, { drawLanes: 6 })).ok);
    const afterPatch = await (await api(`/api/projects/${P}`)).json();
    t.check('分工：改的設定存進去了，其他賽程不變', afterPatch.settings?.drawLanes === 6 && afterPatch.events?.length === fixture.events.length);
    t.check('分工：競賽組不能改班級數 → 403', (await patch(comp, { classCounts: { 6: 3 } })).status === 403);
    t.check('分工：競賽組不能改分工 → 403', (await patch(comp, { staffJobs: { draw: 'competition' } })).status === 403);
    t.check('分工：記錄組不能改抽籤設定 → 403', (await patch(asRecord, { drawLanes: 5 })).status === 403);
    t.check('分工：設定內容不對 → 400', (await patch(comp, { drawLanes: 99 })).status === 400);
    t.check('分工：聯絡窗口不能用這個方式改 → 400', (await patch(adminJson, { contact: 'x' })).status === 400);
    t.check('分工：null = 清掉設定', (await patch(comp, { drawLanes: null })).ok &&
      (await (await api(`/api/projects/${P}`)).json()).settings?.drawLanes === undefined);

    // 管理者改分工：抽籤改給成績組 → 競賽組不能存、成績組可以
    t.check('分工：管理者把抽籤改給成績組', (await patch(adminJson, { staffJobs: { draw: 'results' } })).ok);
    t.check('分工：改了以後競賽組不能存抽籤 → 401', (await drawsPut(comp)).status === 401);
    t.check('分工：改了以後成績組可以存抽籤', (await drawsPut(results)).ok);
    t.check('分工：改成只有管理者 → 成績組也不能存', (await patch(adminJson, { staffJobs: { draw: null } })).ok && (await drawsPut(results)).status === 401);
    // P11 頒獎進度：預設公告組（司令台）負責頒獎；成績組（成績公布）也可以按
    const APW = 'staff-announce-1';
    await api(`/api/projects/${P}/prep-passwords/announce`, { method: 'PUT', headers: adminJson, body: JSON.stringify({ password: APW }) });
    const announce = group('announce', APW);
    const award = (headers, body) => api(`/api/projects/${P}/award-progress`, { method: 'PUT', headers, body: JSON.stringify(body) });
    t.check('頒獎進度：沒帶密碼讀 → 401', (await api(`/api/projects/${P}/award-progress`)).status === 401);
    t.check('頒獎進度：公告組開始頒一項 → 200', (await award(announce, { op: 'call', unitId: '6-60M-男-final' })).ok);
    t.check('頒獎進度：成績組也可以點名', (await award(results, { op: 'arrived', unitId: '6-60M-男-final', rowKey: 'k1', arrived: true })).ok);
    t.check('頒獎進度：競賽組不能按 → 401', (await award(comp, { op: 'call', unitId: '6-60M-男-final' })).status === 401);
    t.check('頒獎進度：動作不對 → 400', (await award(announce, { op: 'jump' })).status === 400);
    const prog = await (await api(`/api/projects/${P}/award-progress`, { headers: comp })).json();
    t.check('頒獎進度：讀回頒獎中、點名與誰改的', prog.units?.['6-60M-男-final']?.status === 'calling' &&
      prog.units['6-60M-男-final'].arrived.join() === 'k1' && prog.units['6-60M-男-final'].updatedBy === 'results', JSON.stringify(prog));
    // 三區：點名確定 → 待頒（排在最後）；排順序；開始頒後離開待頒；退回只對待頒有用
    t.check('頒獎進度：點名確定放進待頒', (await award(results, { op: 'ready', unitId: '5-60M-男-final', ready: true })).ok);
    await award(results, { op: 'ready', unitId: '4-60M-男-final', ready: true });
    t.check('頒獎進度：沒帶密碼不能排待頒 → 401', (await award({ 'Content-Type': 'application/json' }, { op: 'queue', unitIds: ['4-60M-男-final'] })).status === 401);
    t.check('頒獎進度：競賽組（預設負責頒獎點名）可以放進待頒', (await award(comp, { op: 'ready', unitId: '3-60M-男-final', ready: false })).ok);
    const q1 = (await (await api(`/api/projects/${P}/award-progress`, { headers: comp })).json()).units;
    t.check('頒獎進度：待頒依確定的先後排', q1['5-60M-男-final']?.status === 'ready' && q1['5-60M-男-final'].queuePos === 1 && q1['4-60M-男-final']?.queuePos === 2, JSON.stringify(q1));
    await award(results, { op: 'queue', unitIds: ['4-60M-男-final', '5-60M-男-final'] });
    await award(announce, { op: 'call', unitId: '4-60M-男-final' });
    await award(results, { op: 'ready', unitId: '6-60M-男-final', ready: true });
    const q2 = (await (await api(`/api/projects/${P}/award-progress`, { headers: comp })).json()).units;
    t.check('頒獎進度：排順序、開始頒後離開待頒；已頒的不能再放進待頒',
      q2['4-60M-男-final']?.status === 'calling' && q2['4-60M-男-final'].queuePos === null && q2['5-60M-男-final']?.queuePos === 2
      && q2['6-60M-男-final']?.status === 'done', JSON.stringify(q2));
    await award(results, { op: 'ready', unitId: '5-60M-男-final', ready: false });
    await award(results, { op: 'ready', unitId: '4-60M-男-final', ready: false });
    const q3 = (await (await api(`/api/projects/${P}/award-progress`, { headers: comp })).json()).units;
    t.check('頒獎進度：退回還沒頒（頒獎中的不受影響）', q3['5-60M-男-final']?.status === '' && q3['5-60M-男-final'].queuePos === null && q3['4-60M-男-final']?.status === 'calling', JSON.stringify(q3));
    t.check('頒獎進度：公告組可以改頒獎順序', (await patch(announce, { awardOrder: { other: ['6-60M-男-final'] } })).ok);
    t.check('頒獎進度：公告組可以填頒獎人、換梯次', (await patch(announce, { awardPresenters: { other: '校長' }, awardSlots: { '6-60M-男-final': 'other' } })).ok);
    t.check('大會紀錄：成績組可以改', (await patch(results, { meetRecords: { '6-60M-男': { mark: '8.2' } } })).ok);
    t.check('大會紀錄：競賽組不能改 → 403', (await patch(comp, { meetRecords: {} })).status === 403);
    t.check('頒獎進度：公告組不能改積分規則 → 403', (await patch(announce, { scoringRules: [] })).status === 403);

    const changes = await (await api(`/api/projects/${P}/changes`, { headers: adminJson })).json();
    t.check('分工：異動紀錄記下哪一組存的', changes.changes?.some((c) => c.actor === 'prep:results' && c.summary?.type === 'draws-save'));
  }

  // 獎狀名單連結：管理者產生／換新／停用；拿到連結的人只看得到已公布決賽的頒獎名單（全名）。姓名都是假的
  {
    const P = `t-award-${Date.now()}`;
    const RPW = 'award-record-1';
    const adminJson = { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` };
    const linkApi = (method, headers = adminJson, project = P) => api(`/api/projects/${project}/award-link`, { method, headers });
    const list = (awardToken, project = P) =>
      api(`/api/projects/${project}/award-list`, { headers: awardToken ? { 'X-Award-Token': awardToken } : {} });
    const entry = (classCode, name) => ({
      id: `${classCode}-立定跳遠-男-1`, classCode, grade: Number(classCode[0]), item: '立定跳遠', gender: '男', slot: 1, reserve: false, seat: '1', name,
    });
    const row = (classCode, mark) => ({ key: `${classCode}-立定跳遠-男-1`, classCode, heat: null, lane: null, mark, status: '', place: null });
    const unitApi = (unitId, path, method, body) => api(`/api/projects/${P}/results/${encodeURIComponent(unitId)}${path}`, {
      method, headers: adminJson, body: JSON.stringify(body),
    });

    await put(P, {
      venues: [{ id: 'S', name: '司令台' }],
      dates: [{ id: 'd1', label: '12/14 (一)' }],
      events: [
        { id: 'e1', dateId: 'd1', venueIds: ['S'], startMin: 480, endMin: 500, title: '六年級立定跳遠' },
        { id: 'e2', dateId: 'd1', venueIds: ['S'], startMin: 500, endMin: 520, title: '五年級立定跳遠' },
        { id: 'e3', dateId: 'd1', venueIds: ['S'], startMin: 600, endMin: 620, title: '頒獎：六年級田賽' },
      ],
      settings: { meetName: '獎狀測試運動會' },
    });
    await api(`/api/projects/${P}/roster`, {
      method: 'PUT', headers: adminJson,
      body: JSON.stringify({ classes: ['501', '601', '602'], entries: [entry('601', '王獎狀'), entry('602', '李獎狀'), entry('501', '陳未公布')] }),
    });
    await unitApi('6-立定跳遠-男-final', '', 'PUT', { rows: [row('601', '1.85'), row('602', '1.92')] });
    await unitApi('6-立定跳遠-男-final', '/publish', 'POST', { published: true });
    await unitApi('5-立定跳遠-男-final', '', 'PUT', { rows: [row('501', '1.77')] });
    await api(`/api/projects/${P}/record-password`, { method: 'PUT', headers: adminJson, body: JSON.stringify({ password: RPW }) });

    // 管理者才能產生、看狀態
    t.check('獎狀連結：沒帶密碼看狀態 → 401', (await linkApi('GET', {})).status === 401);
    t.check('獎狀連結：沒帶密碼產生 → 401', (await linkApi('POST', {})).status === 401);
    t.check('獎狀連結：記錄組不能產生 → 401', (await linkApi('POST', { 'X-Record-Password': encodeURIComponent(RPW) })).status === 401);
    t.check('獎狀連結：一開始沒有連結', (await (await linkApi('GET')).json()).enabled === false);
    t.check('獎狀連結：PUT → 405', (await linkApi('PUT')).status === 405);

    // 沒有連結時：不帶代碼、亂帶代碼都是 404（不透露專案存不存在）
    t.check('獎狀名單：沒帶代碼 → 404', (await list('')).status === 404);
    t.check('獎狀名單：還沒產生連結時亂帶代碼 → 404', (await list('abcdefghijklmnopqrstuvwx')).status === 404);
    t.check('獎狀名單：不存在的專案 → 404', (await list('abcdefghijklmnopqrstuvwx', `${P}-nope`)).status === 404);

    const created = await (await linkApi('POST')).json();
    t.check('獎狀連結：產生 → 回傳代碼（至少 22 個字）', created.ok && typeof created.token === 'string' && created.token.length >= 22 && created.enabled === true,
      JSON.stringify({ ...created, token: created.token ? '***' : created.token }));
    const meta = await (await linkApi('GET')).json();
    t.check('獎狀連結：狀態不含代碼', meta.enabled === true && typeof meta.updatedAt === 'number' && meta.token === undefined);

    const okRes = await list(created.token);
    const body = await okRes.json();
    const text = JSON.stringify(body);
    t.check('獎狀名單：正確代碼 → 200', okRes.status === 200 && Array.isArray(body.batches), `${okRes.status} ${text.slice(0, 200)}`);
    t.check('獎狀名單：有已公布決賽的全名與名次', text.includes('王獎狀') && text.includes('李獎狀') && body.meetName === '獎狀測試運動會', text.slice(0, 400));
    const units = (body.batches ?? []).flatMap((b) => b.units);
    t.check('獎狀名單：還沒公布的決賽只有項目名稱、沒有成績',
      units.some((u) => u.unitId === '5-立定跳遠-男-final' && u.published === false && u.rows.length === 0) && !text.includes('陳未公布') && !text.includes('1.77'),
      JSON.stringify(units));
    t.check('獎狀名單：不帶賽程、名單等其他資料', body.events === undefined && body.entries === undefined && body.units === undefined);
    t.check('獎狀名單：網址參數 ?t= 也可以', (await api(`/api/projects/${P}/award-list?t=${created.token}`)).status === 200);
    t.check('獎狀名單：代碼不能拿去別的專案用', (await list(created.token, `${P}-other`)).status === 404);
    t.check('獎狀名單：POST → 405', (await api(`/api/projects/${P}/award-list`, { method: 'POST', headers: { 'X-Award-Token': created.token } })).status === 405);

    // 換一個連結：舊的失效
    const rotated = await (await linkApi('POST')).json();
    t.check('獎狀連結：換新後代碼不同', rotated.token && rotated.token !== created.token);
    t.check('獎狀連結：換新後舊代碼 → 404', (await list(created.token)).status === 404);
    t.check('獎狀連結：換新後新代碼 → 200', (await list(rotated.token)).status === 200);

    // 停用
    const disabled = await (await linkApi('DELETE')).json();
    t.check('獎狀連結：停用', disabled.ok && disabled.enabled === false);
    t.check('獎狀連結：停用後代碼 → 404', (await list(rotated.token)).status === 404);
    t.check('獎狀連結：記錄組不能停用 → 401', (await linkApi('DELETE', { 'X-Record-Password': encodeURIComponent(RPW) })).status === 401);

    // 亂猜代碼有自己的限制（award:<專案>）：用另一個專案，同一個錯代碼只算一次
    const L = `${P}-lock`;
    await put(L, { venues: [], dates: [], events: [] });
    const good = (await (await linkApi('POST', adminJson, L)).json()).token;
    const same = [];
    for (let i = 0; i < 25; i++) same.push((await list('stale-token-stale-token-1', L)).status);
    t.check('獎狀名單：同一個錯代碼重複 25 次都是 404（不會鎖）', same.every((x) => x === 404), same.join(','));
    const wrong = [];
    for (let i = 0; i < 18; i++) wrong.push((await list(`wrong-token-${String(i).padStart(2, '0')}-xxxxxxxxx`, L)).status);
    t.check('獎狀名單：再連錯 18 次（共 19 次）都是 404', wrong.every((x) => x === 404), wrong.join(','));
    t.check('獎狀名單：鎖定前正確代碼可以用', (await list(good, L)).status === 200);
    t.check('獎狀名單：第 20 次錯 → 429', (await list('wrong-token-19-xxxxxxxxx', L)).status === 429);
    t.check('獎狀名單：鎖定中正確代碼也 429', (await list(good, L)).status === 429);
    t.check('獎狀名單：鎖定不影響其他專案', (await list('abcdefghijklmnopqrstuvwx', P)).status === 404);
  }

  // ---- 異動紀錄（change_log，migration 0016）：有變動的存檔、公布成績等各記 1 筆；沒變動不記 ----
  {
    const C = 't-changes';
    const device = '體育組長的手機';
    const headers = (extra = {}) => ({
      'Content-Type': 'application/json',
      Authorization: `Bearer ${token}`,
      'X-Device-Name': encodeURIComponent(device),
      ...extra,
    });
    const save = (body, base, extra) =>
      api(`/api/projects/${C}`, { method: 'PUT', headers: headers({ 'X-Base-Version': String(base), ...extra }), body: JSON.stringify(body) });
    const changes = (query = '', auth = token) =>
      api(`/api/projects/${C}/changes${query}`, { headers: auth ? { Authorization: `Bearer ${auth}` } : {} });
    const list = async (query = '') => (await (await changes(query)).json()).changes ?? [];

    t.check('異動紀錄：沒帶密碼 → 401', (await changes('', null)).status === 401);
    t.check('異動紀錄：還沒有紀錄 → 空陣列', (await list()).length === 0);
    let ver = (await (await save(fixture, 'none')).json()).updatedAt;
    const first = await list();
    t.check('異動紀錄：第一次存檔記 1 筆（建立賽程）',
      first.length === 1 && first[0].summary?.created?.events === fixture.events.length && first[0].actor === 'admin' && first[0].device === device,
      JSON.stringify(first));

    const edited = structuredClone(fixture);
    edited.events[0].startMin += 20;
    edited.events[0].endMin += 20;
    edited.events[0].venueIds = ['B'];
    ver = (await (await save(edited, ver)).json()).updatedAt;
    const second = await list();
    const entry = second[0]?.summary?.entries?.[0];
    t.check('異動紀錄：改賽程記下哪一筆、哪些欄位、時間改前改後',
      second.length === 2 && entry?.id === fixture.events[0].id && entry?.action === 'edit'
        && ['startMin', 'endMin', 'venueIds'].every((f) => entry.fields.includes(f))
        && entry.values?.startMin?.[0] === fixture.events[0].startMin && entry.values?.startMin?.[1] === fixture.events[0].startMin + 20,
      JSON.stringify(second[0]));

    const noop = await save(edited, ver);
    ver = (await noop.json()).updatedAt;
    t.check('異動紀錄：沒有變動的存檔不記', noop.ok && (await list()).length === 2);

    // 舊版前端（不帶版本號）也會記
    const legacy = structuredClone(edited);
    legacy.events[1].title = '舊版前端改的';
    await api(`/api/projects/${C}`, { method: 'PUT', headers: headers(), body: JSON.stringify(legacy) });
    ver = (await (await api(`/api/projects/${C}/version`)).json()).updatedAt;
    t.check('異動紀錄：不帶版本號的存檔也記', (await list())[0]?.summary?.entries?.[0]?.title === '舊版前端改的');

    // 還原版本：前端帶 X-Restore-From
    await save(fixture, ver, { 'X-Restore-From': encodeURIComponent('11/20 賽程定稿') });
    t.check('異動紀錄：還原版本記下版本名稱', (await list())[0]?.summary?.restoredFrom === '11/20 賽程定稿');

    // 公布成績：記 1 筆
    await api(`/api/projects/${C}/results/${encodeURIComponent('6-60M-男-final')}/publish`, { method: 'POST', headers: headers(), body: JSON.stringify({ published: true }) });
    const pub = (await list())[0]?.summary;
    t.check('異動紀錄：公布成績記 1 筆', pub?.type === 'results-publish' && pub.unitId === '6-60M-男-final' && pub.published === true, JSON.stringify(pub));

    // 抽籤儲存：記 1 筆
    const drawRes = await api(`/api/projects/${C}/draws`, { method: 'PUT', headers: headers(), body: JSON.stringify({ grade: 6, codes: {} }) });
    t.check('異動紀錄：儲存抽籤記 1 筆', drawRes.ok && (await list())[0]?.summary?.type === 'draws-save', String(drawRes.status));

    // 分頁：before、limit
    const all = await list();
    const page1 = await (await changes('?limit=2')).json();
    const page2 = await (await changes(`?before=${page1.next}&limit=2`)).json();
    t.check('異動紀錄：新的在前，分頁不重複',
      all.length === 6 && page1.changes.length === 2 && page1.next === page1.changes[1].id
        && page2.changes[0].id < page1.changes[1].id && page1.changes[0].id === all[0].id,
      JSON.stringify({ n: all.length, page1: page1.changes.map((c) => c.id), next: page1.next, page2: page2.changes.map((c) => c.id) }));
    t.check('異動紀錄：before 不是數字 → 400', (await changes('?before=abc')).status === 400);
    t.check('異動紀錄：只能 GET', (await api(`/api/projects/${C}/changes`, { method: 'POST', headers: headers() })).status === 405);
    const other = await (await api('/api/projects/t-changes-other/changes', { headers: { Authorization: `Bearer ${token}` } })).json();
    t.check('異動紀錄：別的專案看不到', Array.isArray(other.changes) && other.changes.length === 0);
    // 裝置名稱有換行、太長：整理後最多 30 字
    const messy = structuredClone(fixture);
    messy.events[0].title = '裝置名稱測試';
    await api(`/api/projects/${C}`, { method: 'PUT', headers: headers({ 'X-Device-Name': encodeURIComponent(`手機\n${'長'.repeat(40)}`) }), body: JSON.stringify(messy) });
    const dev = (await list())[0]?.device;
    t.check('異動紀錄：裝置名稱去掉換行、最多 30 字', dev === `手機 ${'長'.repeat(27)}`, String(dev));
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

    // N5：名單、抽籤寫入後也推送（kind），updatedAt 是目前的賽程版本號（舊版前端比對相同就不會重新下載）
    const rosterPut = await fetch(`${base}/api/projects/${project}/roster`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
      body: JSON.stringify({ classes: ['601'], entries: [{ id: '601-60M-男-1', classCode: '601', grade: 6, item: '60M', gender: '男', slot: 1, reserve: false, seat: '3', name: '推送測試' }] }),
    });
    t.check('名單 PUT → 200', rosterPut.ok, String(rosterPut.status));
    const rosterMsg = await a.next((m) => isType('updated')(m) && m.kind === 'roster');
    t.check('名單 PUT 後收到 updated kind:roster（updatedAt = 賽程版本號）',
      rosterMsg && rosterMsg.updatedAt === putRes.updatedAt, JSON.stringify(rosterMsg));
    const rosterGet = await fetch(`${base}/api/projects/${project}/roster`);
    t.check('一般讀取名單不會推送', rosterGet.ok && (await a.next(isType('updated'), 1000)) === null);
  } catch (err) {
    t.check(`即時同步測試執行錯誤：${err.message}`, false);
  } finally {
    await Promise.all(sockets.map((s) => s.close()));
    await sleep(100);
  }

  return t.summary();
}
