import { expect, test, type Page } from '@playwright/test';
import { ADMIN_TOKEN, fixture, PROJECT_ID, seedProject } from './helpers';

// 成績登錄：管理者設定紀錄組密碼 → 紀錄組在後台「成績登錄」登入、照道次輸入 60M 預賽成績（自動排名、同分、晉級）→ 儲存
// → 管理者公布 → 紀錄組只能看。姓名都是假的。

const UNIT = '6-60M-男-heat';
const RECORD_PASSWORD = 'track-2026';
const admin = { Authorization: `Bearer ${ADMIN_TOKEN}`, 'Content-Type': 'application/json' };
const api = (path: string) => `/api/projects/${PROJECT_ID}${path}`;

const entry = (classCode: string, slot: number, name: string) => ({
  id: `${classCode}-60M-男-${slot}`, classCode, grade: 6, item: '60M', gender: '男', slot, reserve: false, seat: null, name,
});
// 依道次排好的順序：1-1、1-2、1-3、3-1、3-2、3-3
const RUNNERS = [
  { e: entry('601', 1, '王跑一'), code: '1-1' },
  { e: entry('602', 1, '李跑二'), code: '1-2' },
  { e: entry('603', 1, '陳跑三'), code: '1-3' },
  { e: entry('601', 2, '林跑四'), code: '3-1' },
  { e: entry('602', 2, '張跑五'), code: '3-2' },
  { e: entry('603', 2, '黃跑六'), code: '3-3' },
];

test.beforeEach(async ({ page }) => {
  const data = fixture();
  data.events.push(
    { id: 'ev-60h', dateId: 'd1', venueIds: ['A'], startMin: 480, endMin: 510, title: '六年級 60M 預賽', audienceIds: ['六年級'] },
    { id: 'ev-60f', dateId: 'd1', venueIds: ['A'], startMin: 600, endMin: 620, title: '六年級 60M 決賽', audienceIds: ['六年級'] },
  );
  await seedProject(page, { ...data, settings: { classCounts: { 6: 3 } } });
  // 名單：清掉其他測試留下的班，再放這次的
  const left = (await (await page.request.get(api('/roster'))).json()) as { entries: { classCode: string }[] };
  expect(
    (
      await page.request.put(api('/roster'), {
        headers: admin,
        data: { classes: [...new Set(['601', '602', '603', ...left.entries.map((e) => e.classCode)])], entries: RUNNERS.map((r) => r.e) },
      })
    ).ok(),
  ).toBe(true);
  const codes = Object.fromEntries(RUNNERS.map((r) => [r.e.id, r.code]));
  expect((await page.request.put(api('/draws'), { headers: admin, data: { grade: 6, codes } })).ok()).toBe(true);

  // 成績：取消公布、清空、刪照片；紀錄組密碼停用
  const res = (await (await page.request.get(api('/results'), { headers: admin })).json()) as {
    units: { id: string; status: string; photos: { id: string }[] }[];
  };
  for (const u of res.units) {
    if (!u.id.startsWith('6-60M-男-')) continue;
    if (u.status === 'published') await page.request.post(api(`/results/${encodeURIComponent(u.id)}/publish`), { headers: admin, data: { published: false } });
    await page.request.put(api(`/results/${encodeURIComponent(u.id)}`), { headers: admin, data: { rows: [], qualifyN: null } });
    for (const p of u.photos) await page.request.delete(api(`/photos/${p.id}`), { headers: admin });
  }
  expect((await page.request.put(api('/record-password'), { headers: admin, data: { password: null } })).ok()).toBe(true);
});

/**
 * 用管理者身分打開後台的某個區塊。
 * 不用 openAsAdmin（addInitScript 每次換頁都會再寫入密碼），之後才能拿掉密碼、改用紀錄組身分。
 */
async function openAdminSection(page: Page, section: 'awards' | 'settings') {
  await page.goto(`/admin/${section}?role=admin`);
  await page.evaluate((t) => localStorage.setItem('sport-day:v1:adminToken', t), ADMIN_TOKEN);
  await page.reload();
  const app = page.getByTestId('admin-app');
  await expect(app.getByTestId('admin-section-title')).toBeVisible({ timeout: 15_000 });
  await expect(app).toHaveAttribute('data-section', section);
  return app;
}

async function openResultsAdmin(page: Page) {
  const results = (await openAdminSection(page, 'awards')).getByTestId('results-admin');
  await expect(results).toBeVisible();
  return results;
}

test('紀錄組登錄 60M 預賽成績、自動排名與晉級，管理者公布後紀錄組只能看', async ({ page }) => {
  // 1. 管理者在後台「設定」設定紀錄組密碼
  const settings = await openAdminSection(page, 'settings');
  const card = settings.getByTestId('record-password-card');
  await expect(card.getByTestId('record-password-status')).toHaveText('未設定');
  await card.getByLabel('紀錄組密碼').fill(RECORD_PASSWORD);
  await card.getByRole('button', { name: '儲存', exact: true }).click();
  await expect(card.getByTestId('record-password-status')).toContainText('已設定');
  await expect(card.getByTestId('record-url')).toContainText('/admin/record?project=');

  // 2. 紀錄組（這台裝置沒有管理者密碼）打開舊網址 /record → 轉到後台「成績登錄」登入
  await page.evaluate(() => localStorage.removeItem('sport-day:v1:adminToken'));
  await page.goto('/record');
  await expect(page).toHaveURL(/\/admin\/record$/);
  await page.locator('[data-testid="login-identity"][data-id="record"]').click();
  const login = page.getByTestId('group-login');
  await expect(login).toContainText('紀錄組登入');
  await login.getByLabel('紀錄組的密碼').fill('wrong-pass');
  await login.getByRole('button', { name: '登入' }).click();
  await expect(login.getByRole('alert')).toContainText('密碼不對');
  await login.getByLabel('紀錄組的密碼').fill(RECORD_PASSWORD);
  await login.getByRole('button', { name: '登入' }).click();

  const list = page.getByTestId('record-list');
  await list.getByRole('button', { name: '六年級', exact: true }).click();
  const heat = list.locator(`[data-unit-id="${UNIT}"]`);
  await expect(heat).toContainText('六男 60M 預賽');
  await expect(heat.getByTestId('unit-status')).toHaveText('未登錄');
  await expect(list.locator('[data-unit-id="6-60M-男-final"]')).toContainText('六男 60M 決賽');
  await heat.click();

  // 3. 照道次排好；打成績 Enter 跳下一格
  const editor = page.getByTestId('unit-editor');
  await expect(editor.getByTestId('unit-title')).toHaveText('六男 60M 預賽');
  const rows = editor.getByTestId('result-row');
  await expect(rows).toHaveCount(6);
  await expect(rows.first()).toContainText('1-1');
  await expect(rows.first()).toContainText('王跑一');
  await expect(rows.nth(3)).toContainText('3-1');

  const marks = ['8.10', '8.30', '8"30', '8.50', 'abc', '9.00'];
  const first = editor.getByTestId(`mark-${RUNNERS[0].e.id}`);
  await first.fill(marks[0]);
  await first.press('Enter');
  await expect(editor.getByTestId(`mark-${RUNNERS[1].e.id}`)).toBeFocused();
  for (let i = 1; i < 6; i++) await editor.getByTestId(`mark-${RUNNERS[i].e.id}`).fill(marks[i]);

  // 看不懂的成績標紅
  const bad = editor.getByTestId(`mark-${RUNNERS[4].e.id}`);
  await expect(bad).toHaveAttribute('aria-invalid', 'true');
  await expect(editor.getByTestId('unit-summary')).toContainText('1 格看不懂');
  await bad.fill('8.70');
  await expect(bad).not.toHaveAttribute('aria-invalid', 'true');

  // 自動排名：8.30 和 8"30 同分（2、2、4）
  const place = (i: number) => rows.nth(i).getByTestId('place-value');
  await expect(place(0)).toHaveText('1');
  await expect(place(1)).toHaveText('2');
  await expect(place(2)).toHaveText('2');
  await expect(place(3)).toHaveText('4');
  await expect(place(5)).toHaveText('6');
  await expect(rows.nth(1).getByTestId('tie-badge')).toHaveText('同分');
  await expect(rows.nth(2).getByTestId('tie-badge')).toHaveText('同分');
  await expect(editor.getByTestId('tie-badge')).toHaveCount(2);

  // 預設取前 6 名：全部晉級；改成取前 2 名：第 2 名同分，依競賽規則「依分組先後順序排定」補滿 2 人並提醒；取前 3 名：三人晉級
  await expect(editor.getByTestId('qualified-badge')).toHaveCount(6);
  await editor.getByLabel('晉級人數').fill('2');
  await expect(editor.getByTestId('qualified-badge')).toHaveCount(2);
  await expect(editor.getByTestId('cutoff-badge')).toHaveCount(0);
  await expect(editor.getByTestId('tie-by-heat')).toContainText('依分組先後順序排定');
  await editor.getByLabel('晉級人數').fill('3');
  await expect(editor.getByTestId('cutoff-badge')).toHaveCount(0);
  await expect(editor.getByTestId('qualified-badge')).toHaveCount(3);
  await expect(rows.nth(3).getByTestId('qualified-badge')).toHaveCount(0);

  // 棄權不排名
  await editor.getByTestId(`status-${RUNNERS[5].e.id}`).selectOption({ label: '棄權' });
  await expect(place(5)).toHaveText('');

  await expect(editor.getByTestId('unit-summary')).toContainText('還沒儲存');
  await editor.getByRole('button', { name: '儲存', exact: true }).click();
  await expect(editor.getByTestId('unit-summary')).not.toContainText('還沒儲存');
  await expect(editor.getByRole('button', { name: '儲存', exact: true })).toBeDisabled();
  await expect(editor.getByTestId('unit-status')).toHaveText('輸入中（6/6 有成績）');

  // 存到雲端的內容
  const saved = (await (await page.request.get(api('/results'), { headers: admin })).json()) as {
    units: { id: string; qualifyN: number; rows: { key: string; mark: string; status: string }[] }[];
  };
  const unit = saved.units.find((u) => u.id === UNIT)!;
  expect(unit.qualifyN).toBe(3);
  expect(unit.rows.map((r) => r.mark)).toEqual(['8.10', '8.30', '8"30', '8.50', '8.70', '9.00']);
  expect(unit.rows[5].status).toBe('DNS');

  // 4. 管理者公布
  const results = await openResultsAdmin(page);
  const adminUnit = results.locator(`[data-unit-id="${UNIT}"]`);
  await expect(adminUnit.getByTestId('unit-status')).toHaveText('輸入中（6/6 有成績）');
  await adminUnit.getByRole('button', { name: '公布', exact: true }).click();
  await expect(page.locator('[data-confirm-ok]')).toBeVisible();
  await page.locator('[data-confirm-ok]').click();
  await expect(adminUnit.getByTestId('unit-status')).toHaveText('已公布');
  await expect(adminUnit.getByRole('button', { name: '取消公布' })).toBeVisible();

  // 5. 紀錄組再打開：只能看
  await page.evaluate(() => localStorage.removeItem('sport-day:v1:adminToken'));
  await page.goto(`/record?unit=${encodeURIComponent(UNIT)}`);
  const view = page.getByTestId('unit-editor');
  await expect(view.getByTestId('published-notice')).toHaveText('已公布，要修改請找管理者', { timeout: 15_000 }); // 測試主機剛啟動時確認密碼較慢
  await expect(view.getByTestId(`mark-${RUNNERS[0].e.id}`)).toBeDisabled();
  await expect(view.getByRole('button', { name: '儲存', exact: true })).toHaveCount(0);
  await expect(view.getByRole('button', { name: /拍照上傳/ })).toHaveCount(0);
});

test('紀錄組上傳、刪除蓋章成績單照片（還沒打成績也可以）', async ({ page }) => {
  expect((await page.request.put(api('/record-password'), { headers: admin, data: { password: RECORD_PASSWORD } })).ok()).toBe(true);
  await page.addInitScript((pw) => localStorage.setItem('sport-day:v1:recordPassword:school-sports-115', pw), RECORD_PASSWORD);
  await page.goto(`/record?unit=${encodeURIComponent(UNIT)}`);
  const editor = page.getByTestId('unit-editor');
  const photos = editor.getByTestId('photo-section');
  await expect(photos).toContainText('（0 張）');

  // 一張 64×48 的 PNG（瀏覽器畫出來的），上傳前會縮成 JPEG
  const png = await page.evaluate(() => {
    const c = document.createElement('canvas');
    c.width = 64;
    c.height = 48;
    const ctx = c.getContext('2d')!;
    ctx.fillStyle = '#3366cc';
    ctx.fillRect(0, 0, 64, 48);
    return c.toDataURL('image/png').split(',')[1];
  });
  await photos.getByTestId('photo-input').setInputFiles({ name: 'sheet.png', mimeType: 'image/png', buffer: Buffer.from(png, 'base64') });
  await expect(photos).toContainText('（1 張）');
  await expect(photos.getByTestId('photo-thumb').locator('img')).toBeVisible();

  // 項目清單：只有照片
  await editor.getByRole('button', { name: '項目清單' }).click();
  await expect(page.locator(`[data-unit-id="${UNIT}"]`).getByTestId('unit-status')).toHaveText('輸入中（只有照片）');
  await page.locator(`[data-unit-id="${UNIT}"]`).click();

  await photos.getByRole('button', { name: '刪除照片' }).click();
  await page.locator('[data-confirm-ok]').click();
  await expect(photos).toContainText('（0 張）');
});

test('田賽：依班級順序編號、只填成績，名次自動算（越遠越前面）', async ({ page }) => {
  const FIELD = '6-跳遠-男-final';
  const jump = (classCode: string, slot: number, name: string) => ({
    id: `${classCode}-跳遠-男-${slot}`, classCode, grade: 6, item: '跳遠', gender: '男', slot, reserve: false, seat: null, name,
  });
  const jumpers = [jump('601', 1, '王跳一'), jump('601', 2, '李跳二'), jump('602', 1, '陳跳三'), jump('603', 2, '林跳四')];
  await page.request.put(api('/roster'), { headers: admin, data: { classes: ['601', '602', '603'], entries: [...RUNNERS.map((r) => r.e), ...jumpers] } });
  await page.request.put(api(`/results/${encodeURIComponent(FIELD)}`), { headers: admin, data: { rows: [] } });
  expect((await page.request.put(api('/record-password'), { headers: admin, data: { password: RECORD_PASSWORD } })).ok()).toBe(true);
  await page.addInitScript((pw) => localStorage.setItem('sport-day:v1:recordPassword:school-sports-115', pw), RECORD_PASSWORD);
  await page.goto(`/record?unit=${encodeURIComponent(FIELD)}`);

  const editor = page.getByTestId('unit-editor');
  const table = editor.getByTestId('result-table');
  await expect(table.locator('thead')).toContainText('編號');
  await expect(table.locator('thead')).not.toContainText('選填');
  // 編號：601 是 1、2 號，602 第 1 位是 3 號，603 第 2 位是 6 號
  const rows = table.locator('tbody tr');
  await expect(rows.nth(2)).toContainText('3');
  await expect(rows.nth(3)).toContainText('林跳四');
  await expect(rows.nth(3).locator('td').first()).toHaveText('6');

  // 只填成績，名次自動算（不用手填名次）；Enter 跳下一格成績
  await expect(table.getByRole('spinbutton')).toHaveCount(0);
  const markIn = (i: number) => rows.nth(i).locator('[data-mark-input]');
  await markIn(2).fill('3.20');
  await markIn(2).press('Enter');
  await expect(markIn(3)).toBeFocused();
  await markIn(3).fill('3m55');
  await expect(rows.nth(3).getByTestId('place-value')).toHaveText('1');
  await expect(rows.nth(2).getByTestId('place-value')).toHaveText('2');
  await expect(rows.nth(0).getByTestId('place-value')).toHaveText('');
  await expect(editor.getByTestId('unit-summary')).toContainText('2/4 有成績');
  await editor.getByRole('button', { name: '儲存', exact: true }).click();
  await expect(editor.getByTestId('unit-summary')).not.toContainText('還沒儲存');

  const saved = (await (await page.request.get(api('/results'), { headers: admin })).json()) as { units: { id: string; rows: { key: string; place: number | null; mark: string }[] }[] };
  const unit = saved.units.find((u) => u.id === FIELD)!;
  // 存的是成績；名次由成績算（不存手填名次）
  expect(unit.rows.find((r) => r.key === '602-跳遠-男-1')).toMatchObject({ place: null, mark: '3.20' });
  expect(unit.rows.find((r) => r.key === '603-跳遠-男-2')).toMatchObject({ place: null, mark: '3m55' });

  // 同分要由裁判判定時：勾「手動指定名次」才出現名次格，而且先填好系統算的名次（不是灰色提示）
  await editor.getByLabel('手動指定名次（同分由裁判判定時）').check();
  const placeOf = (cls: string) => editor.locator(`[data-place-input][aria-label^="${cls}"]`);
  await expect(placeOf('603')).toHaveValue('1');
  await expect(placeOf('602')).toHaveValue('2');
  // 只改要改的那一格；按上下鍵移到上下一格、不會改到數字
  await placeOf('602').fill('1');
  await placeOf('602').press('ArrowUp');
  await expect(placeOf('602')).toHaveValue('1');
  // 取消勾選：手填的名次清掉，回到依成績自動排
  await editor.getByLabel('手動指定名次（同分由裁判判定時）').uncheck();
  await expect(editor.locator('[data-place-input]')).toHaveCount(0);
  await expect(editor.getByTestId('place-value').filter({ hasText: /^2$/ })).toHaveCount(1);
});

test('決賽：預賽晉級者自動帶入，道次依預賽名次自動排好，也可以手動改', async ({ page }) => {
  const HEAT = '6-60M-男-heat';
  const FINAL = '6-60M-男-final';
  const row = (key: string, classCode: string, mark: string) => ({ key, classCode, heat: 1, lane: 1, mark, status: '', place: null });
  await page.request.put(api(`/results/${encodeURIComponent(HEAT)}`), {
    headers: admin,
    data: { rows: [row('601-60M-男-1', '601', '8.9'), row('602-60M-男-1', '602', '8.1'), row('603-60M-男-1', '603', '8.5')], qualifyN: 2 },
  });
  expect((await page.request.put(api('/record-password'), { headers: admin, data: { password: RECORD_PASSWORD } })).ok()).toBe(true);
  await page.addInitScript((pw) => localStorage.setItem('sport-day:v1:recordPassword:school-sports-115', pw), RECORD_PASSWORD);
  await page.goto(`/record?unit=${encodeURIComponent(FINAL)}`);

  const editor = page.getByTestId('unit-editor');
  const rows = editor.getByTestId('result-table').locator('tbody tr');
  await expect(rows).toHaveCount(2);
  await expect(rows.nth(0)).toContainText('李跑二'); // 預賽最快
  // 依預賽名次排道（預設規則）：第 1 名第 3 道、第 2 名第 4 道
  await expect(editor.getByTestId('lane-602-60M-男-1')).toHaveValue('3');
  await expect(editor.getByTestId('lane-603-60M-男-1')).toHaveValue('4');
  await editor.getByTestId('lane-602-60M-男-1').fill('13');
  await editor.getByTestId('lane-603-60M-男-1').fill('1-4');
  await editor.getByTestId('lane-603-60M-男-1').blur();
  await expect(editor.getByTestId('lane-602-60M-男-1')).toHaveValue('1-3');
  await editor.getByRole('button', { name: '儲存', exact: true }).click();
  await expect(editor.getByTestId('unit-summary')).not.toContainText('還沒儲存');

  const saved = (await (await page.request.get(api('/results'), { headers: admin })).json()) as { units: { id: string; rows: { key: string; heat: number | null; lane: number | null }[] }[] };
  const unit = saved.units.find((u) => u.id === FINAL)!;
  expect(unit.rows.find((r) => r.key === '602-60M-男-1')).toMatchObject({ heat: 1, lane: 3 });
  expect(unit.rows.find((r) => r.key === '603-60M-男-1')).toMatchObject({ heat: 1, lane: 4 });
});
