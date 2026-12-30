import { expect, test } from '@playwright/test';
import { ADMIN_TOKEN, fixture, openAdmin, openAsAdmin, PROJECT_ID, seedProject } from './helpers';

// 後台（/admin）：前台「後台」入口、八個區塊、記錄組只看賽前準備和成績登錄、舊網址 /record 轉址、沒登入時的登入卡。姓名都是假的。

const UNIT = '6-60M-男-heat';
const RECORD_PASSWORD = 'track-2026';
const admin = { Authorization: `Bearer ${ADMIN_TOKEN}`, 'Content-Type': 'application/json' };
const api = (path: string) => `/api/projects/${PROJECT_ID}${path}`;
const SECTIONS = ['賽前準備', '班級','選手名單', '抽籤分組', '成績登錄', '成績公布・頒獎', '頒獎・司令台', '表格列印・匯出', '場地・比賽日', '系統'];

const entry = (classCode: string, name: string) => ({
  id: `${classCode}-60M-男-1`, classCode, grade: 6, item: '60M', gender: '男', slot: 1, reserve: false, seat: null, name,
});

test.beforeEach(async ({ page }) => {
  const data = fixture();
  data.events.push({ id: 'ev-60h', dateId: 'd1', venueIds: ['A'], startMin: 480, endMin: 510, title: '六年級 60M 預賽', audienceIds: ['六年級'] });
  await seedProject(page, { ...data, settings: { classCounts: { 6: 2 } } });
  const left = (await (await page.request.get(api('/roster'))).json()) as { entries: { classCode: string }[] };
  const res = await page.request.put(api('/roster'), {
    headers: admin,
    data: { classes: [...new Set(['601', '602', ...left.entries.map((e) => e.classCode)])], entries: [entry('601', '王後一'), entry('602', '李後二')] },
  });
  expect(res.ok()).toBe(true);
});

test.afterEach(async ({ page }) => {
  await page.request.put(api('/record-password'), { headers: admin, data: { password: null } });
});

test('前台「後台」按鈕打開後台，管理者看得到八個區塊，上一頁回到前一個區塊', async ({ page }, testInfo) => {
  if (testInfo.project.name === 'mobile') {
    await openAsAdmin(page, '/settings');
  } else {
    await openAsAdmin(page);
    await expect(page.getByTestId('day-title')).toBeVisible({ timeout: 15_000 });
  }
  await page.getByTestId('open-admin').click();
  await expect(page).toHaveURL(/\/admin\/classes/, { timeout: 15_000 });
  const app = page.getByTestId('admin-app');
  await expect(app.getByTestId('admin-identity')).toHaveText('管理者');
  const nav = app.getByTestId('admin-nav');
  await expect(nav.getByRole('link')).toHaveText(SECTIONS);
  await expect(nav.getByRole('link', { name: '班級' })).toHaveAttribute('aria-current', 'page');
  await expect(app.getByTestId('class-settings')).toBeVisible();

  await nav.getByRole('link', { name: '抽籤分組' }).click();
  await expect(page).toHaveURL(/\/admin\/draw$/);
  await expect(app.getByTestId('draw-editor')).toBeVisible();
  await nav.getByRole('link', { name: '表格列印・匯出' }).click();
  await expect(app.getByTestId('admin-tables')).toBeVisible();
  await page.goBack();
  await expect(page).toHaveURL(/\/admin\/draw$/);
  await expect(app.getByTestId('admin-section-title')).toHaveText('抽籤分組');

  // 回到賽程
  await app.getByTestId('admin-back-to-schedule').click();
  await expect(page).toHaveURL(/\/$/);
  await expect(page.getByTestId('admin-app')).toHaveCount(0);
});

test('舊網址 /record?unit= 轉到後台「成績登錄」並打開那個項目', async ({ page }) => {
  await openAsAdmin(page, `/record?unit=${encodeURIComponent(UNIT)}`);
  await expect(page).toHaveURL(new RegExp(`/admin/record\\?unit=${encodeURIComponent(UNIT)}`), { timeout: 15_000 });
  const editor = page.getByTestId('unit-editor');
  await expect(editor.getByTestId('unit-title')).toHaveText('六男 60M 預賽', { timeout: 15_000 });
  await editor.getByRole('button', { name: '項目清單' }).click();
  await expect(page.getByTestId('record-list')).toBeVisible();
  await expect(page).not.toHaveURL(/unit=/);
});

test('記錄組只看得到賽前準備和成績登錄，其他區塊要管理者密碼', async ({ page }) => {
  expect((await page.request.put(api('/record-password'), { headers: admin, data: { password: RECORD_PASSWORD } })).ok()).toBe(true);
  await page.addInitScript((pw) => localStorage.setItem('sport-day:v1:recordPassword:school-sports-115', pw), RECORD_PASSWORD);
  await page.goto('/admin');
  await expect(page).toHaveURL(/\/admin\/record$/, { timeout: 15_000 });
  const app = page.getByTestId('admin-app');
  await expect(app.getByTestId('admin-identity')).toHaveText('記錄組');
  await expect(app.getByTestId('admin-section-title')).toHaveText('成績登錄');
  await expect(app.getByTestId('record-list')).toBeVisible();
  // 選單只有賽前準備、成績登錄；其他區塊的名稱都不會出現
  await expect(app.getByTestId('admin-nav').getByRole('link')).toHaveText(['賽前準備', '成績登錄']);
  for (const label of SECTIONS.filter((s) => s !== '成績登錄' && s !== '賽前準備')) {
    await expect(app.getByRole('link', { name: label, exact: true })).toHaveCount(0);
  }

  // 直接打開管理者的區塊：提示要管理者密碼
  await page.goto('/admin/draw');
  await expect(app.getByTestId('need-admin')).toContainText('這一頁沒有分給記錄組');
  await expect(app.getByTestId('draw-editor')).toHaveCount(0);
  await app.getByRole('link', { name: '到成績登錄' }).click();
  await expect(app.getByTestId('record-list')).toBeVisible();

  // 登出：回到登入卡
  await app.getByRole('button', { name: '登出' }).click();
  await expect(app.getByTestId('admin-login-card')).toBeVisible();
});

test('沒登入打開後台：先選身分（各組、管理者），輸入管理者密碼後看到全部區塊', async ({ page }) => {
  await page.goto('/admin/roster');
  const app = page.getByTestId('admin-app');
  const card = app.getByTestId('admin-login-card');
  await expect(card).toBeVisible({ timeout: 15_000 });
  const identities = card.getByTestId('login-identity');
  await expect(identities).toHaveCount(5);
  await expect(card.locator('[data-testid="login-identity"][data-id="record"]')).toContainText('成績登錄');
  await expect(app.getByTestId('admin-nav')).toHaveCount(0);
  await expect(app.getByTestId('roster-import')).toHaveCount(0);
  await card.locator('[data-testid="login-identity"][data-id="admin"]').click();

  const form = card.getByTestId('admin-login');
  await form.getByLabel('管理者密碼').fill('not-the-password');
  await form.getByRole('button', { name: '登入' }).click();
  await expect(form.getByRole('alert')).toContainText('管理者密碼不對');
  await form.getByLabel('管理者密碼').fill(ADMIN_TOKEN);
  await form.getByRole('button', { name: '登入' }).click();
  await expect(app.getByTestId('roster-import')).toBeVisible({ timeout: 15_000 });
  // 打開的是指定區塊的網址：登入後留在原區塊
  await expect(page).toHaveURL(/\/admin\/roster$/);
  await expect(app.getByTestId('admin-nav').getByRole('link')).toHaveText(SECTIONS);
});

test('沒指定區塊打開 /admin：管理者登入後到「班級」', async ({ page }) => {
  await page.goto('/admin');
  await expect(page).toHaveURL(/\/admin\/record$/, { timeout: 15_000 });
  await page.locator('[data-testid="login-identity"][data-id="admin"]').click();
  const form = page.getByTestId('admin-login-card').getByTestId('admin-login');
  await form.getByLabel('管理者密碼').fill(ADMIN_TOKEN);
  await form.getByRole('button', { name: '登入' }).click();
  await expect(page).toHaveURL(/\/admin\/classes$/, { timeout: 15_000 });
  await expect(page.getByTestId('class-settings')).toBeVisible();
});

test('沒指定區塊打開 /admin：記錄組登入後留在「成績登錄」', async ({ page }) => {
  expect((await page.request.put(api('/record-password'), { headers: admin, data: { password: RECORD_PASSWORD } })).ok()).toBe(true);
  await page.goto('/admin');
  await page.locator('[data-testid="login-identity"][data-id="record"]').click();
  const form = page.getByTestId('admin-login-card').getByTestId('group-login');
  await form.getByLabel('記錄組的密碼').fill(RECORD_PASSWORD);
  await form.getByRole('button', { name: '登入' }).click();
  await expect(page.getByTestId('record-list')).toBeVisible({ timeout: 15_000 });
  await expect(page).toHaveURL(/\/admin\/record$/);
});

test('後台「系統」的記錄組卡片不重複放連結，指到「賽前準備」的各組連結', async ({ page }) => {
  const app = await openAdmin(page, 'settings');
  await expect(app.getByTestId('scoring-rule').first()).toBeVisible();
  const card = app.getByTestId('record-password-card');
  await expect(card.getByTestId('record-url')).toHaveCount(0);
  await expect(card.getByRole('link', { name: /給記錄組的連結/ })).toHaveAttribute('href', '/admin/prep');
});
