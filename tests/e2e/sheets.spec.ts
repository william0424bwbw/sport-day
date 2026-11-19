import { readFileSync } from 'node:fs';
import { expect, test, type Page } from '@playwright/test';
import { ADMIN_TOKEN, fixture, openAsAdmin, PROJECT_ID, seedProject } from './helpers';

// 競賽表格：成績記錄表（60M 依組道、跳遠依編號）、頒獎名單（已公布的名次＋還沒公布的提醒）、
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

test('成績記錄表：60M 預賽依組道列出姓名，跳遠依編號', async ({ page }) => {
  await openAsAdmin(page, `/record?unit=${encodeURIComponent('6-60M-男-heat')}`);
  const editor = page.getByTestId('unit-editor');
  await expect(editor.getByTestId('unit-title')).toHaveText('六男 60M 預賽', { timeout: 15_000 });
  await editor.getByRole('button', { name: '列印成績記錄表' }).click();
  const print = editor.getByTestId('record-sheet-print');
  const sheet = print.getByTestId('record-sheet');
  await expect(sheet).toHaveCount(1);
  await expect(sheet).toContainText('六男 60M 預賽 成績記錄表');
  await expect(sheet.getByTestId('record-sheet-meta')).toContainText('08:00–08:30');
  await expect(sheet.getByTestId('record-sheet-meta')).toContainText('A 跑道區');
  await expect(sheet.getByTestId('record-sheet-meta')).toContainText('共 3 人');
  await expect(sheet).toContainText('第 1 組');
  await expect(sheet).toContainText('第 2 組');
  const rows = sheet.getByTestId('record-sheet-row');
  // 第 1 組依道次：1 道 602 李表二、3 道 601 王表一；第 2 組 2 道 603 陳表三
  await expect(rows.nth(0)).toContainText('1602李表二');
  await expect(rows.nth(1)).toContainText('3601王表一');
  await expect(rows.nth(2)).toContainText('2603陳表三');
  await expect(sheet.getByTestId('sign-footer')).toContainText('紀錄員簽名');
  await expect(sheet.getByTestId('sign-footer')).toContainText('大會章');

  // 跳遠：依編號（一班 2 名額：601 第 1 位 = 1 號、602 第 2 位 = 4 號），有三次試跳欄
  await page.goto(`/record?unit=${encodeURIComponent('6-跳遠-女-final')}`);
  await expect(editor.getByTestId('unit-title')).toHaveText('六女 跳遠');
  await editor.getByRole('button', { name: '列印成績記錄表' }).click();
  const jump = editor.getByTestId('record-sheet');
  await expect(jump).toContainText('六女 跳遠 成績記錄表');
  await expect(jump.getByRole('columnheader', { name: '編號' })).toBeVisible();
  await expect(jump.getByRole('columnheader', { name: '第3次' })).toBeVisible();
  await expect(jump.getByTestId('record-sheet-row').nth(0)).toContainText('1601林跳一');
  await expect(jump.getByTestId('record-sheet-row').nth(1)).toContainText('4602張跳二');
  await expect(jump.getByTestId('record-sheet-meta')).toContainText('B 跳高/壘球');
});

test('頒獎名單：列出已公布的決賽名次，沒公布的標「成績還沒公布」', async ({ page }, testInfo) => {
  const mobile = testInfo.project.name === 'mobile';
  // 60M 決賽：存成績並公布（602 第 1、601 第 2、603 第 3）
  const fin = encodeURIComponent('6-60M-男-final');
  const rows = [row('601-60M-男-1', '601', '8.40', 1), row('602-60M-男-1', '602', '8.10', 2), row('603-60M-男-1', '603', '8.90', 3)];
  expect((await page.request.put(api(`/results/${fin}`), { headers: admin, data: { rows } })).ok()).toBe(true);
  expect((await page.request.post(api(`/results/${fin}/publish`), { headers: admin, data: { published: true } })).ok()).toBe(true);

  if (mobile) {
    await openAsAdmin(page, '/settings');
    await page.getByRole('button', { name: /競賽資料/ }).click();
  } else {
    await openAsAdmin(page);
    await expect(page.getByTestId('day-title')).toBeVisible({ timeout: 15_000 });
    await page.getByRole('button', { name: '競賽資料', exact: true }).click();
  }
  const panel = page.getByTestId('competition-panel');
  await panel.getByRole('radio', { name: '成績' }).click();
  const results = panel.getByTestId('results-admin');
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

  // 整個年級的成績記錄表：一個項目一張
  await results.getByRole('button', { name: '列印本年級成績記錄表' }).click();
  const record = results.getByTestId('record-sheet-print');
  await expect(record.getByTestId('record-sheet')).toHaveCount(3);
  await expect(record.getByTestId('a4-page')).toHaveCount(3);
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

test('頒獎梯次：在「成績」改決賽項目的頒獎梯次，頒獎名單跟著換', async ({ page }, testInfo) => {
  const mobile = testInfo.project.name === 'mobile';
  if (mobile) {
    await openAsAdmin(page, '/settings');
    await page.getByRole('button', { name: /競賽資料/ }).click();
  } else {
    await openAsAdmin(page);
    await expect(page.getByTestId('day-title')).toBeVisible({ timeout: 15_000 });
    await page.getByRole('button', { name: '競賽資料', exact: true }).click();
  }
  const panel = page.getByTestId('competition-panel');
  await panel.getByRole('radio', { name: '成績' }).click();
  const results = panel.getByTestId('results-admin');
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
  // 60M 決賽仍在「其他」，「頒獎：六年級 60M」沒有項目就不列
  await expect(batches).toHaveCount(1);
  await expect(batches.first()).toContainText('其他');
  await expect(batches.first().locator('[data-unit-id="6-跳遠-女-final"]')).toHaveCount(1);
  await expect(jumpSelect.locator('option:checked')).toHaveText('自動：其他');
});
