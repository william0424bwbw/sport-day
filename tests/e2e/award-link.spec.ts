import { expect, test, type Page } from '@playwright/test';
import { ADMIN_TOKEN, fixture, openAdmin, seedProject } from './helpers';

// 獎狀名單連結：管理者在「成績公布・頒獎」產生連結 → 印獎狀的老師用另一個瀏覽器（沒登入）打開，
// 只看得到頒獎名單（全名、「印」「核」方框），沒有後台、沒有其他頁面；換一個連結後舊的不能用。姓名都是假的。

const P = 'award-link-e2e';
const admin = { Authorization: `Bearer ${ADMIN_TOKEN}`, 'Content-Type': 'application/json' };
const api = (path: string) => `/api/projects/${P}${path}`;

const entry = (classCode: string, name: string) => ({
  id: `${classCode}-跳遠-女-1`, classCode, grade: 6, item: '跳遠', gender: '女', slot: 1, reserve: false, seat: null, name,
});
const row = (classCode: string, mark: string) => ({ key: `${classCode}-跳遠-女-1`, classCode, heat: null, lane: null, mark, status: '', place: null });
const UNIT = encodeURIComponent('6-跳遠-女-final');

async function seed(page: Page) {
  const data = fixture();
  data.events.push(
    { id: 'ev-jump', dateId: 'd1', venueIds: ['B'], startMin: 540, endMin: 600, title: '六年級女子組 跳遠', audienceIds: ['六年級'] },
    { id: 'ev-award', dateId: 'd2', venueIds: ['S'], startMin: 700, endMin: 720, title: '頒獎：六年級田賽', audienceIds: ['六年級'] },
  );
  await seedProject(page, { ...data, settings: { classCounts: { 6: 2 }, meetName: '獎狀測試運動會' } }, P);
  expect(
    (await page.request.put(api('/roster'), { headers: admin, data: { classes: ['601', '602'], entries: [entry('601', '林獎一'), entry('602', '張獎二')] } })).ok(),
  ).toBe(true);
  expect((await page.request.put(api(`/results/${UNIT}`), { headers: admin, data: { rows: [row('601', '3.10'), row('602', '3.45')] } })).ok()).toBe(true);
  expect((await page.request.post(api(`/results/${UNIT}/publish`), { headers: admin, data: { published: true } })).ok()).toBe(true);
  // 上一次測試留下的連結先停用
  expect((await page.request.delete(api('/award-link'), { headers: admin })).ok()).toBe(true);
}

test('管理者產生獎狀名單連結，沒登入的人打開只看到頒獎名單（獎狀核對版）', async ({ page, browser }, testInfo) => {
  await seed(page);
  const results = (await openAdmin(page, 'awards', `?project=${P}`)).getByTestId('results-admin');
  await results.getByRole('button', { name: '獎狀名單連結' }).click();
  const card = results.getByTestId('award-link-card');
  await expect(card.getByTestId('award-link-status')).toHaveText('未產生');
  await card.getByRole('button', { name: '產生獎狀名單連結' }).click();
  await expect(card.getByTestId('award-link-status')).toContainText('使用中');
  const url = (await card.getByTestId('award-link-url').textContent())?.trim() ?? '';
  expect(url).toContain(`/award-list?project=${P}&t=`);

  // 印獎狀的老師：另一個瀏覽器（沒有管理者密碼）
  const ctx = await browser.newContext();
  const printer = await ctx.newPage();
  await printer.goto(url);
  const listPage = printer.getByTestId('award-list-page');
  await expect(listPage.getByTestId('award-list-warning')).toHaveText('這份名單有學生全名，只給印獎狀用，請不要轉傳。');
  await expect(listPage.getByRole('heading', { level: 1 })).toHaveText('獎狀測試運動會獎狀名單');
  const unit = listPage.getByTestId('export-preview').locator('[data-unit-id="6-跳遠-女-final"]');
  const rows = unit.getByTestId('award-row');
  await expect(rows).toHaveCount(2);
  await expect(rows.nth(0)).toContainText('602張獎二3.45');
  await expect(rows.nth(1)).toContainText('601林獎一3.10');
  // 預設是獎狀核對版：每列有「印」「核」
  await expect(unit.locator('thead')).toContainText('印核');
  await expect(unit.getByTestId('award-check-print')).toHaveCount(2);
  await expect(listPage.getByRole('button', { name: '列印／PDF' })).toBeEnabled();
  await expect(listPage.getByRole('button', { name: '存成圖片' })).toBeEnabled();
  // 切到一般版：沒有打勾欄
  await listPage.getByTestId('award-style').getByRole('radio', { name: '一般' }).click();
  await expect(unit.getByTestId('award-check-print')).toHaveCount(0);
  // 沒有後台、沒有其他頁面
  await expect(printer.getByTestId('admin-app')).toHaveCount(0);
  await expect(printer.getByRole('link')).toHaveCount(0);
  await testInfo.attach('award-list', { body: await printer.screenshot({ fullPage: true }), contentType: 'image/png' });

  // 換一個連結：舊的連結不能用了
  await card.getByRole('button', { name: '換一個連結' }).click();
  const confirm = page.getByRole('dialog').filter({ has: page.getByRole('heading', { name: '換一個連結' }) });
  await confirm.getByRole('button', { name: '換一個連結', exact: true }).click();
  await expect(card.getByTestId('award-link-url')).not.toHaveText(url);
  await printer.reload();
  await expect(printer.getByTestId('award-list-gone')).toContainText('這個連結已經停用或換新了');
  await ctx.close();
});
