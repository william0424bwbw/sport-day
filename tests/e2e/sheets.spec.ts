import { readFileSync } from 'node:fs';
import { expect, test, type Page } from '@playwright/test';
import { ADMIN_TOKEN, fixture, openAdmin, openAsAdmin, PROJECT_ID, seedProject } from './helpers';

// 競賽表格：成績記錄表（60M 橫式一道一欄、決賽帶預賽成績；跳遠直式 三次距離＋最佳成績；大會名稱、田賽規則設定）、頒獎名單（已公布的名次＋還沒公布的提醒）、
// 自訂匯出「各班參賽名單」CSV。姓名都是假的。

const admin = { Authorization: `Bearer ${ADMIN_TOKEN}`, 'Content-Type': 'application/json' };
const api = (path: string) => `/api/projects/${PROJECT_ID}${path}`;

const entry = (classCode: string, item: string, gender: '男' | '女', slot: number, name: string, seat: string | null = null) => ({
  id: `${classCode}-${item}-${gender}-${slot}`, classCode, grade: 6, item, gender, slot, reserve: false, seat, name,
});
const ENTRIES = [
  entry('601', '60M', '男', 1, '王表一', '3'),
  entry('602', '60M', '男', 1, '李表二', '7'),
  entry('603', '60M', '男', 1, '陳表三', '12'),
  entry('601', '跳遠', '女', 1, '林跳一', '20'),
  entry('602', '跳遠', '女', 2, '張跳二', '18'),
];
const CODES = { '601-60M-男-1': '1-3', '602-60M-男-1': '1-1', '603-60M-男-1': '2-2' };
const OUR_UNITS = ['6-60M-男-heat', '6-60M-男-final', '6-跳遠-女-final'];

const row = (key: string, classCode: string, mark: string, lane: number | null = null) => ({ key, classCode, heat: null, lane, mark, status: '', place: null });

/** 取消公布、清空我們用到的單位 */
async function clearUnits(page: Page) {
  const res = (await (await page.request.get(api('/results'), { headers: admin })).json()) as { units: { id: string; status: string }[] };
  for (const u of res.units) {
    if (!OUR_UNITS.includes(u.id)) continue;
    const id = encodeURIComponent(u.id);
    if (u.status === 'published') await page.request.post(api(`/results/${id}/publish`), { headers: admin, data: { published: false } });
    await page.request.put(api(`/results/${id}`), { headers: admin, data: { rows: [], qualifyN: null } });
  }
}

test.beforeEach(async ({ page }) => {
  const data = fixture();
  data.events.push(
    { id: 'ev-60h', dateId: 'd1', venueIds: ['A'], startMin: 480, endMin: 510, checkInOffsetMin: 15, title: '六年級 60M 預賽', audienceIds: ['六年級'] },
    { id: 'ev-jump', dateId: 'd1', venueIds: ['B'], startMin: 540, endMin: 600, title: '六年級女子組 跳遠', audienceIds: ['六年級'] },
    { id: 'ev-60f', dateId: 'd2', venueIds: ['A'], startMin: 600, endMin: 620, title: '六年級 60M 決賽', audienceIds: ['六年級'] },
    { id: 'ev-award', dateId: 'd2', venueIds: ['S'], startMin: 700, endMin: 720, title: '頒獎：六年級 60M', audienceIds: ['六年級'] },
  );
  await seedProject(page, { ...data, settings: { classCounts: { 6: 3 } } });
  const left = (await (await page.request.get(api('/roster'))).json()) as { entries: { classCode: string }[] };
  expect(
    (
      await page.request.put(api('/roster'), {
        headers: admin,
        data: { classes: [...new Set(['601', '602', '603', ...left.entries.map((e) => e.classCode)])], entries: ENTRIES },
      })
    ).ok(),
  ).toBe(true);
  expect((await page.request.put(api('/draws'), { headers: admin, data: { grade: 6, codes: CODES } })).ok()).toBe(true);
  await clearUnits(page);
});

test.afterEach(async ({ page }) => {
  await clearUnits(page);
});

test('成績記錄表：60M 預賽橫式（欄 = 道次）、決賽帶出預賽成績，跳遠直式（三次距離）', async ({ page }) => {
  test.setTimeout(90_000);
  // 預賽成績（602 8.10、601 8.40、603 8.90，前 6 名晉級 = 全部）
  const heat = encodeURIComponent('6-60M-男-heat');
  const heatRows = [
    { ...row('601-60M-男-1', '601', '8.40', 3), heat: 1 },
    { ...row('602-60M-男-1', '602', '8.10', 1), heat: 1 },
    { ...row('603-60M-男-1', '603', '8.90', 2), heat: 2 },
  ];
  expect((await page.request.put(api(`/results/${heat}`), { headers: admin, data: { rows: heatRows } })).ok()).toBe(true);

  await openAdmin(page, 'record', `?unit=${encodeURIComponent('6-60M-男-heat')}`);
  const editor = page.getByTestId('unit-editor');
  await expect(editor.getByTestId('unit-title')).toHaveText('六男 60M 預賽', { timeout: 15_000 });
  await editor.getByRole('button', { name: '列印成績記錄表' }).click();
  const print = editor.getByTestId('record-sheet-print');
  const sheet = print.getByTestId('record-sheet');
  // 同一性別的組別放在同一張橫式 A4（一張表格，左邊標組別）
  await expect(sheet).toHaveCount(1);
  await expect(print.getByTestId('a4-page')).toHaveAttribute('data-orientation', 'landscape');
  await expect(sheet.getByTestId('record-sheet-title')).toHaveText('60公尺預賽記錄表');
  const blocks = sheet.getByTestId('record-track-block');
  await expect(sheet.getByTestId('record-sheet-heading')).toHaveText('六年級男生組60公尺 預賽');
  await expect(blocks.getByTestId('record-block-title')).toHaveText(['第1組', '第2組']);
  await expect(sheet.getByTestId('record-sheet-meta')).toContainText('08:00–08:30');
  await expect(sheet.getByTestId('record-sheet-meta')).toContainText('A 跑道區');
  // 欄 = 第 1～5 道（每組道數預設 5）；第 1 組：1 道 602 李表二、3 道 601 王表一
  await expect(sheet.getByTestId('record-lane-head')).toHaveText(['第1道', '第2道', '第3道', '第4道', '第5道']);
  const names = blocks.first().locator('[data-row="姓名"] td');
  await expect(names).toHaveText(['602李表二', '', '601王表一', '', '']);
  await expect(blocks.first().getByTestId('record-track-row')).toHaveCount(4);
  await expect(sheet.getByTestId('sign-footer')).toContainText('終點記錄');
  await expect(sheet.getByTestId('sign-footer')).toContainText('計時主任');
  await expect(sheet.getByTestId('sign-footer')).toContainText('大會章');
  // 填入已登錄的成績
  await print.getByRole('radio', { name: '填入已登錄的成績' }).click();
  await expect(blocks.first().locator('[data-row="成績"] td').first()).toHaveText('8.10');
  await expect(blocks.first().locator('[data-row="名次"] td').first()).toHaveText('1');

  // 決賽：預賽還沒公布 → 不能印，只有提醒（沒有空白道）
  await page.goto(`/admin/record?unit=${encodeURIComponent('6-60M-男-final')}`);
  await expect(editor.getByTestId('unit-title')).toHaveText('六男 60M 決賽', { timeout: 15_000 });
  await editor.getByRole('button', { name: '列印成績記錄表' }).click();
  await expect(editor.getByTestId('sheet-notice')).toHaveText('決賽名單要等預賽成績公布、排好道次後才能印。（預賽成績還沒公布）');
  await expect(editor.getByTestId('record-sheet')).toHaveCount(0);
  await expect(editor.getByTestId('a4-page')).toHaveCount(0);

  // 預賽公布、決賽排好道次（602 第 1 道、601 第 2 道、603 第 3 道）→ 預賽成績已經印好
  expect((await page.request.post(api(`/results/${heat}/publish`), { headers: admin, data: { published: true } })).ok()).toBe(true);
  const finRows = [row('602-60M-男-1', '602', '', 1), row('601-60M-男-1', '601', '', 2), row('603-60M-男-1', '603', '', 3)];
  expect((await page.request.put(api(`/results/${encodeURIComponent('6-60M-男-final')}`), { headers: admin, data: { rows: finRows } })).ok()).toBe(true);
  await page.reload();
  await expect(editor.getByTestId('unit-title')).toHaveText('六男 60M 決賽', { timeout: 15_000 });
  await editor.getByRole('button', { name: '列印成績記錄表' }).click();
  const fin = editor.getByTestId('record-track-block');
  await expect(editor.getByTestId('record-sheet-title')).toHaveText('60公尺決賽記錄表');
  await expect(editor.getByTestId('record-sheet-heading')).toHaveText('六年級男生組60公尺 決賽');
  await expect(fin.locator('[data-row="姓名"] td').first()).toHaveText('602李表二');
  await expect(fin.locator('[data-row="預賽成績"] td')).toHaveText(['8.10', '8.40', '8.90', '', '']);
  await expect(fin.locator('[data-row="決賽成績"] td').first()).toHaveText('');

  // 跳遠：直式，依編號（一班 2 名額：601 第 1 位 = 1 號、602 第 2 位 = 4 號），照學校紙本：參賽項目｜班級｜姓名｜編號｜第1～3次成績｜最佳成績（灰底）
  await page.goto(`/admin/record?unit=${encodeURIComponent('6-跳遠-女-final')}`);
  await expect(editor.getByTestId('unit-title')).toHaveText('六女 跳遠', { timeout: 15_000 });
  await editor.getByRole('button', { name: '列印成績記錄表' }).click();
  const jump = editor.getByTestId('record-sheet');
  await expect(editor.getByTestId('a4-page')).toHaveAttribute('data-orientation', 'portrait');
  await expect(jump.getByTestId('record-sheet-title')).toHaveText('跳遠項目競賽記錄表＿女童六年級組');
  await expect(jump.getByTestId('record-sheet-rules')).toHaveText('熱身試跳1次，正式比賽跳3次，取4名。　B 跳高/壘球');
  await expect(jump.getByRole('columnheader', { name: '編號' })).toBeVisible();
  await expect(jump.getByRole('columnheader', { name: '姓名', exact: true })).toBeVisible();
  await expect(jump.getByRole('columnheader', { name: /^第\d次成績$/ })).toHaveCount(3);
  await expect(jump.getByRole('columnheader', { name: '最佳成績' })).toBeVisible();
  await expect(jump.getByTestId('record-sheet-row').nth(0)).toContainText('跳遠601林跳一1');
  await expect(jump.getByTestId('record-sheet-row').nth(1)).toContainText('跳遠602張跳二4');
  await expect(jump.getByTestId('sign-footer')).toContainText('裁判簽名');
});

test('後台「設定」：活動名稱（網站標題、後台、表格抬頭）、田賽記錄表規則印在成績記錄表上', async ({ page }, testInfo) => {
  test.setTimeout(90_000);
  const app = await openAdmin(page, 'settings');
  await expect(page).toHaveTitle('後台｜運動會');
  const meet = app.getByTestId('meet-name-input');
  await expect(meet).toHaveAttribute('placeholder', '大灣國小107週年校慶運動會');
  await meet.fill('107週年校慶運動會');
  await meet.press('Enter');
  const jumpRule = app.locator('[data-testid="field-rule-input"][data-item="跳遠"]');
  await expect(jumpRule).toHaveAttribute('placeholder', '熱身試跳1次，正式比賽跳3次，取{N}名。');
  await jumpRule.fill('熱身試跳2次，正式比賽跳3次，取{N}名。');
  await jumpRule.press('Enter');
  await expect
    .poll(async () => ((await (await page.request.get(api(''))).json()) as { settings?: { meetName?: string; fieldRuleTexts?: Record<string, string> } }).settings, {
      timeout: 10_000,
    })
    .toMatchObject({ meetName: '107週年校慶運動會', fieldRuleTexts: { 跳遠: '熱身試跳2次，正式比賽跳3次，取{N}名。' } });
  await expect(page).toHaveTitle('後台｜107週年校慶運動會');
  await expect(app.getByTestId('admin-meet-name')).toHaveText('107週年校慶運動會');

  await page.goto(`/admin/record?unit=${encodeURIComponent('6-跳遠-女-final')}`);
  const editor = page.getByTestId('unit-editor');
  await expect(editor.getByTestId('unit-title')).toHaveText('六女 跳遠', { timeout: 15_000 });
  await editor.getByRole('button', { name: '列印成績記錄表' }).click();
  const jump = editor.getByTestId('record-sheet');
  await expect(jump.getByTestId('record-sheet-title')).toHaveText('107週年校慶運動會跳遠項目競賽記錄表＿女童六年級組');
  await expect(jump.getByTestId('record-sheet-rules')).toHaveText('熱身試跳2次，正式比賽跳3次，取4名。　B 跳高/壘球');

  // 前台：網站標題 = 活動名稱；電腦版頁首顯示（≥1280px）
  await page.goto('/');
  await expect(page).toHaveTitle('107週年校慶運動會');
  if (testInfo.project.name === 'desktop') await expect(page.getByTestId('app-title')).toBeVisible();
});

test('頒獎名單：列出已公布的決賽名次，沒公布的標「成績還沒公布」', async ({ page }) => {
  // 60M 決賽：存成績並公布（602 第 1、601 第 2、603 第 3）
  const fin = encodeURIComponent('6-60M-男-final');
  const rows = [row('601-60M-男-1', '601', '8.40', 1), row('602-60M-男-1', '602', '8.10', 2), row('603-60M-男-1', '603', '8.90', 3)];
  expect((await page.request.put(api(`/results/${fin}`), { headers: admin, data: { rows } })).ok()).toBe(true);
  expect((await page.request.post(api(`/results/${fin}/publish`), { headers: admin, data: { published: true } })).ok()).toBe(true);

  const results = (await openAdmin(page, 'awards')).getByTestId('results-admin');
  await results.getByRole('button', { name: '頒獎名單' }).click();
  const print = results.getByTestId('award-print');
  const batches = print.getByTestId('award-batch');
  await expect(batches.first()).toContainText('頒獎：六年級 60M');
  const final = print.locator('[data-unit-id="6-60M-男-final"]');
  await expect(final).toContainText('六男 60M 決賽');
  const awardRows = final.getByTestId('award-row');
  await expect(awardRows).toHaveCount(3);
  await expect(awardRows.nth(0)).toContainText('1602李表二8.10');
  await expect(awardRows.nth(1)).toContainText('2601王表一8.40');
  // 跳遠沒公布：放在「其他」並提醒
  await expect(batches.nth(1)).toContainText('其他');
  await expect(print.locator('[data-unit-id="6-跳遠-女-final"]').getByTestId('award-pending')).toHaveText('成績還沒公布');
  // 獎狀核對版：每列多「印」「核」兩格可以打勾
  await expect(final.getByTestId('award-check-print')).toHaveCount(0);
  await print.getByTestId('award-style').getByRole('radio', { name: '獎狀核對（每列可打勾）' }).click();
  await expect(print.getByTestId('award-check-hint')).toBeVisible();
  await expect(final.getByTestId('award-check-print')).toHaveCount(3);
  await expect(final.locator('thead')).toContainText('印核');

  // 整個年級的成績記錄表：60M 預賽一張橫式、跳遠一張直式；60M 決賽的預賽還沒公布 → 跳過並提醒
  await results.getByRole('button', { name: '列印本年級成績記錄表' }).click();
  const record = results.getByTestId('record-sheet-print');
  await expect(record.getByTestId('sheet-notice')).toHaveText('還不能印：六年級男生組60公尺 決賽（預賽成績還沒公布）');
  await expect(record.getByTestId('record-sheet')).toHaveCount(2);
  await expect(record.getByTestId('a4-page')).toHaveCount(2);
});

test('表格列印・匯出：勾選要印的成績記錄表、檢錄名單；還不能印的決賽不能勾；填入已登錄的成績', async ({ page }, testInfo) => {
  test.setTimeout(90_000);
  const mobile = testInfo.project.name === 'mobile';
  // 跳遠已登錄成績（602 張跳二 3.45）
  const jumpRows = [row('601-跳遠-女-1', '601', '3.20', 1), row('602-跳遠-女-2', '602', '3.45', 4)];
  expect((await page.request.put(api(`/results/${encodeURIComponent('6-跳遠-女-final')}`), { headers: admin, data: { rows: jumpRows } })).ok()).toBe(true);

  const app = await openAdmin(page, 'tables');
  await app.getByTestId('admin-table-kinds').getByRole('button', { name: '成績記錄表' }).click();
  const picker = app.getByTestId('print-picker');
  const panel = picker.getByTestId('print-picker-panel');
  const preview = app.getByTestId('export-preview');
  // 收起來的下拉選單：預設全選（60M 預賽、跳遠），顯示「全部項目」
  await expect(picker.getByTestId('print-picker-count')).toHaveText('已選 2／2', { timeout: 15_000 });
  await expect(picker.getByTestId('print-picker-chips')).toHaveText('全部項目');
  await expect(panel).toHaveCount(0);
  await expect(app.getByTestId('sheet-notice')).toContainText('六年級男生組60公尺 決賽（預賽成績還沒公布）');
  await expect(preview.getByTestId('record-sheet')).toHaveCount(2);

  // 打開：全選時分組收起來；展開六年級 → 60M 決賽還不能印（灰色、不能勾）
  await picker.getByTestId('print-picker-toggle').click();
  await expect(panel).toBeVisible();
  const sixth = panel.locator('[data-testid="pick-group"][data-group="六年級"]');
  await expect(sixth.getByTestId('pick-item')).toHaveCount(0);
  await sixth.getByRole('button', { name: /六年級/ }).click();
  const finalItem = panel.locator('[data-testid="pick-item"][data-id="6-60M-男-final"]');
  await expect(finalItem.getByRole('checkbox')).toBeDisabled();
  await expect(finalItem.getByRole('checkbox')).not.toBeChecked();
  await expect(finalItem.getByTestId('pick-reason')).toHaveText('還不能印：預賽成績還沒公布');

  // 搜尋「跳遠」：只剩跳遠
  await panel.getByTestId('print-picker-search').fill('跳遠');
  await expect(panel.getByTestId('pick-item')).toHaveCount(1);
  await expect(panel.getByTestId('pick-item')).toContainText('六女 跳遠');
  await panel.getByTestId('print-picker-search').fill('');

  // 取消全選 → 沒有預覽；只勾跳遠 → 只印跳遠
  await panel.getByRole('button', { name: '取消全選' }).click();
  await expect(picker.getByTestId('print-picker-count')).toHaveText('已選 0／2');
  await expect(app.getByTestId('export-preview')).toHaveCount(0);
  await panel.getByRole('checkbox', { name: '六女 跳遠' }).check();
  // Esc 關閉；已選的項目顯示成小標籤
  await page.keyboard.press('Escape');
  await expect(panel).toHaveCount(0);
  await expect(picker.getByTestId('pick-chip')).toHaveText(['六女 跳遠']);
  await expect(preview.getByTestId('record-sheet')).toHaveCount(1);
  await expect(preview.getByTestId('record-sheet-title')).toHaveText('跳遠項目競賽記錄表＿女童六年級組');
  const second = preview.getByTestId('record-sheet-row').nth(1).locator('td');
  await expect(second.nth(7)).toHaveText('');
  // 填入已登錄的成績：成績、名次
  await app.getByRole('radio', { name: '填入已登錄的成績' }).click();
  await expect(second.nth(7)).toHaveText('3.45');
  await expect(second.nth(8)).toHaveText('1');

  // 選擇記在這台裝置：重新整理後仍只有跳遠
  await page.reload();
  await expect(app.getByTestId('print-picker').getByTestId('print-picker-count')).toHaveText('已選 1／2', { timeout: 15_000 });

  // 檢錄名單：取消全選、只勾 60M 預賽
  await app.getByTestId('admin-table-kinds').getByRole('button', { name: '檢錄名單' }).click();
  await expect(preview.getByTestId('checkin-sheet').first()).toBeVisible({ timeout: 15_000 });
  await picker.getByTestId('print-picker-toggle').click();
  await panel.getByRole('button', { name: '取消全選' }).click();
  // 搜尋「預賽」再勾選；按「完成」關閉
  await panel.getByTestId('print-picker-search').fill('預賽');
  await panel.getByRole('checkbox', { name: '六年級 60M 預賽' }).check();
  await panel.getByRole('button', { name: '完成' }).click();
  await expect(panel).toHaveCount(0);
  await expect(preview.getByTestId('checkin-sheet')).toHaveCount(1);
  await expect(preview.getByTestId('checkin-sheet')).toContainText('六年級 60M 預賽');
  // 小標籤的 × 取消 → 沒有勾選的項目；點外面關閉下拉選單
  await picker.getByRole('button', { name: '不印 六年級 60M 預賽' }).click();
  await expect(picker.getByTestId('print-picker-count')).toHaveText(/^已選 0／/);
  await expect(app.getByTestId('export-preview')).toHaveCount(0);
  // 下拉選單旁的「全選」「取消全選」：不用打開就能用
  await picker.getByTestId('print-picker-all').click();
  await expect(picker.getByTestId('print-picker-count')).toHaveText('已選 4／4');
  await expect(picker.getByTestId('print-picker-chips')).toHaveText('全部項目');
  await expect(preview.getByTestId('checkin-sheet')).toHaveCount(4);
  await picker.getByTestId('print-picker-none').click();
  await expect(picker.getByTestId('print-picker-count')).toHaveText('已選 0／4');
  await expect(app.getByTestId('export-preview')).toHaveCount(0);
  await picker.getByTestId('print-picker-toggle').click();
  await expect(panel).toBeVisible();
  if (mobile) await page.mouse.click(195, 40);
  else await app.getByTestId('admin-table-kinds').click({ position: { x: 2, y: 2 } });
  await expect(panel).toHaveCount(0);
});

test('自訂匯出：各班參賽名單（CSV 有姓名）、檢錄名單', async ({ page }, testInfo) => {
  const mobile = testInfo.project.name === 'mobile';
  if (mobile) {
    await openAsAdmin(page, '/settings');
    await page.getByRole('button', { name: /自訂匯出/ }).click();
  } else {
    await openAsAdmin(page);
    await page.getByRole('button', { name: '自訂匯出' }).click();
  }
  const panel = page.getByTestId('custom-export');
  await expect(panel).toBeVisible({ timeout: 15_000 });
  await panel.getByTestId('export-competition').getByRole('button', { name: '各班參賽名單' }).click();
  const preview = panel.getByTestId('export-preview');
  await expect(panel.getByTestId('export-count')).toContainText('3 班，共 5 人次');
  await expect(preview.getByTestId('class-roster').first()).toContainText('601 班');
  await expect(preview).toContainText('王表一');
  await expect(preview).toContainText('編號 4');

  const download = page.waitForEvent('download');
  await panel.getByRole('button', { name: /匯出 Excel/ }).click();
  const file = await download;
  expect(file.suggestedFilename()).toBe('各班參賽名單.csv');
  const csv = readFileSync(await file.path(), 'utf8');
  expect(csv.split('\r\n')[0]).toBe('﻿"班級","項目","性別","名額","座號","姓名","組道／編號"');
  expect(csv).toContain('"601","60M","男","1","3","王表一","1-3"');

  // 檢錄名單：有名單的賽程（預賽依組道；決賽還沒有名單）
  await panel.getByTestId('export-competition').getByRole('button', { name: '檢錄名單' }).click();
  const sheets = preview.getByTestId('checkin-sheet');
  // 範例資料的「100M + 60M 徑賽決賽」（不分年級）也對到 60M 決賽
  await expect(sheets).toHaveCount(4);
  await expect(sheets.first()).toContainText('六年級 60M 預賽');
  await expect(sheets.first()).toContainText('檢錄 07:45 起');
  // 一筆賽程一張橫式 A4；一班一格（3 班排成 2 排），表頭「全班到齊 ☐」，每位選手一行（組-道＋姓名＋☐）
  await expect(preview.getByTestId('a4-page').first()).toHaveAttribute('data-orientation', 'landscape');
  const heat = sheets.first();
  await expect(heat.getByTestId('checkin-meta')).toContainText('比賽時間 08:00–08:30');
  await expect(heat.getByTestId('checkin-block').first()).toContainText('六年級 男');
  // 預設「依組道」：個人徑賽一組一張小表，依道次（組-道｜班級｜姓名｜☐）
  await expect(panel.getByTestId('checkin-order').getByRole('radio', { name: /依組道/ })).toHaveAttribute('aria-checked', 'true');
  const heatLists = heat.getByTestId('checkin-heat');
  await expect(heatLists).toHaveCount(2);
  await expect(heatLists.nth(0).getByTestId('checkin-row')).toHaveText(['1-1602李表二☐', '1-3601王表一☐']);
  await expect(heatLists.nth(1).getByTestId('checkin-row')).toHaveText(['2-2603陳表三☐']);
  await expect(heat.getByTestId('checkin-class')).toHaveCount(0);
  // 改「依班級」：一班一格
  await panel.getByTestId('checkin-order').getByRole('radio', { name: /依班級/ }).click();
  await expect(heat.getByTestId('checkin-heat')).toHaveCount(0);
  const cells = heat.getByTestId('checkin-class');
  await expect(cells).toHaveCount(3);
  await expect(cells.nth(0)).toHaveAttribute('data-class', '601');
  await expect(cells.nth(0).getByTestId('checkin-tick')).toHaveText('全班到齊☐');
  await expect(cells.nth(0).getByTestId('checkin-line')).toHaveText(['1-3王表一☐']);
  await expect(cells.nth(1).getByTestId('checkin-line')).toHaveText(['1-1李表二☐']);
  await expect(cells.nth(1).getByTestId('checkin-line-tick')).toHaveCount(1);
  await expect(cells.nth(2).getByTestId('checkin-line')).toHaveText(['2-2陳表三☐']);
  // 跳遠：601、602 有人，603 沒人報名（印「未報名」）
  const jump = sheets.nth(1);
  await expect(jump).toContainText('六年級女子組 跳遠');
  await expect(jump.locator('[data-class="601"]').getByTestId('checkin-line')).toHaveText(['1林跳一☐']);
  await expect(jump.locator('[data-class="603"]').getByTestId('checkin-empty')).toHaveText('未報名');
  await expect(jump.locator('[data-class="603"]').getByTestId('checkin-line')).toHaveCount(0);
  await expect(sheets.nth(3)).toContainText('六年級 60M 決賽');
  await expect(sheets.nth(3)).toContainText('預賽成績公布後才有決賽名單');
  await expect(sheets.nth(3).getByTestId('checkin-class')).toHaveCount(0);

  // 範本切回賽程表格仍正常
  await panel.getByTestId('export-presets').getByRole('button', { name: '器材清單' }).click();
  await expect(panel.getByTestId('export-count')).toContainText('共 2 筆');
});

test('頒獎梯次：在「成績公布・頒獎」改決賽項目的頒獎梯次，頒獎名單跟著換', async ({ page }) => {
  const results = (await openAdmin(page, 'awards')).getByTestId('results-admin');
  const unitRow = (id: string) => results.locator(`[data-testid="admin-unit"][data-unit-id="${id}"]`);
  const jumpSelect = unitRow('6-跳遠-女-final').getByTestId('award-slot-select');
  const finalSelect = unitRow('6-60M-男-final').getByTestId('award-slot-select');

  // 預賽沒有頒獎梯次；決賽預設自動
  await expect(unitRow('6-60M-男-heat').getByTestId('award-slot-select')).toHaveCount(0);
  await expect(finalSelect.locator('option:checked')).toHaveText('自動：頒獎：六年級 60M');
  await expect(jumpSelect.locator('option:checked')).toHaveText('自動：其他');

  await results.getByRole('button', { name: '頒獎名單' }).click();
  const print = results.getByTestId('award-print');
  const batches = print.getByTestId('award-batch');
  await expect(batches.nth(1)).toContainText('其他');
  await expect(batches.nth(1).locator('[data-unit-id="6-跳遠-女-final"]')).toHaveCount(1);

  // 跳遠改到「頒獎：六年級 60M」、60M 決賽改到「其他」
  await jumpSelect.selectOption('ev-award');
  await finalSelect.selectOption('other');
  await expect(batches.first()).toContainText('頒獎：六年級 60M');
  await expect(batches.first().locator('[data-unit-id="6-跳遠-女-final"]')).toHaveCount(1);
  await expect(batches.first().locator('[data-unit-id="6-60M-男-final"]')).toHaveCount(0);
  await expect(batches.nth(1).locator('[data-unit-id="6-60M-男-final"]')).toHaveCount(1);

  // 存進專案設定（雲端）
  await expect
    .poll(async () => ((await (await page.request.get(api(''))).json()) as { settings?: { awardSlots?: Record<string, string> } }).settings?.awardSlots, {
      timeout: 10_000,
    })
    .toEqual({ '6-跳遠-女-final': 'ev-award', '6-60M-男-final': 'other' });

  // 改回自動
  await jumpSelect.selectOption('');
  // 60M 決賽仍在「其他」；「頒獎：六年級 60M」只剩田徑總錦標（固定放最後一個頒獎梯次，12/15 使用者）
  await expect(batches).toHaveCount(2);
  await expect(batches.first()).toContainText('頒獎：六年級 60M');
  await expect(batches.first().locator('[data-unit-id="6-跳遠-女-final"]')).toHaveCount(0);
  await expect(batches.first().locator('[data-unit-id="6-60M-男-final"]')).toHaveCount(0);
  await expect(batches.first().locator('[data-unit-id="champion-6"]')).toHaveCount(1);
  await expect(batches.nth(1)).toContainText('其他');
  await expect(batches.nth(1).locator('[data-unit-id="6-跳遠-女-final"]')).toHaveCount(1);
  await expect(jumpSelect.locator('option:checked')).toHaveText('自動：其他');
});

test('檢錄名單要給誰：勾幾個就印幾份，右上角標示；沒勾印一份', async ({ page }, testInfo) => {
  test.skip(testInfo.project.name === 'mobile', '列印頁的份數和畫面大小無關，只測電腦');
  // 六年級 60M 預賽勾了「檢錄、起點、終點」（依勾選時的積木順序存、照這個順序印）
  const data = (await (await page.request.get(api(''))).json()) as { events: { id: string; checkInCopies?: string[] }[] };
  data.events.find((e) => e.id === 'ev-60h')!.checkInCopies = ['檢錄', '起點', '終點'];
  await seedProject(page, { ...data, settings: { classCounts: { 6: 3 } } });

  await openAsAdmin(page);
  await page.getByRole('button', { name: '自訂匯出' }).click();
  const panel = page.getByTestId('custom-export');
  await expect(panel).toBeVisible({ timeout: 15_000 });
  await panel.getByTestId('export-competition').getByRole('button', { name: '檢錄名單' }).click();
  const preview = panel.getByTestId('export-preview');
  const heat = preview.locator('[data-testid="checkin-sheet"][data-event-id="ev-60h"]');
  await expect(heat).toHaveCount(3);
  await expect(heat.getByTestId('checkin-copy')).toHaveText(['檢錄', '起點', '終點']);
  // 其他賽程沒勾：一份、沒有標示
  await expect(preview.locator('[data-testid="checkin-sheet"]:not([data-event-id="ev-60h"])').getByTestId('checkin-copy')).toHaveCount(0);
  await expect(panel.getByTestId('export-count')).toContainText('共 6 張');

  // 成績記錄表樣式：一樣的份數與標示，標題「記錄表」改成「檢錄單」
  await panel.getByTestId('checkin-style').getByRole('radio', { name: '成績記錄表樣式' }).click();
  const recs = preview.locator('[data-testid="record-sheet"][data-copy]');
  await expect(recs.getByTestId('checkin-copy')).toHaveText(['檢錄', '起點', '終點']);
  await expect(recs.first().getByTestId('record-sheet-title')).toHaveText('60公尺預賽檢錄單');
});
