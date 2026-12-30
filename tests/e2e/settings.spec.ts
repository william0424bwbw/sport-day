import { expect, test, type Page } from '@playwright/test';
import { openAsAdmin, readProject, seedProject } from './helpers';

// 專案設定：聯絡窗口由管理者在「設定」修改，寫回雲端；導師與工作人員都看得到

test.beforeEach(async ({ page }) => {
  await seedProject(page);
});

/** 開啟設定（手機：設定分頁；電腦：頂部「雲端同步」對話框） */
async function openSettings(page: Page, isMobile: boolean, asAdmin: boolean, role = 'teacher') {
  if (asAdmin) await openAsAdmin(page, isMobile ? '/settings' : '/');
  else await page.goto(isMobile ? `/settings?role=${role}` : `/?role=${role}`);
  if (!isMobile) await page.getByRole('button', { name: '設定', exact: true }).click();
}

test('管理者設定聯絡窗口，寫回雲端；導師看得到但不能修改', async ({ page }, testInfo) => {
  const isMobile = testInfo.project.name === 'mobile';
  await openSettings(page, isMobile, true);

  const card = page.getByTestId('contact-card');
  await expect(card.getByRole('button', { name: '修改' })).toBeVisible({ timeout: 15_000 });
  await expect(card.getByTestId('contact-text')).toContainText('尚未設定');
  await card.getByRole('button', { name: '修改' }).click();
  await card.getByLabel('有問題請聯絡').fill('體育組 楊合萍老師');
  await card.getByRole('button', { name: '儲存' }).click();
  await expect(card.getByTestId('contact-text')).toContainText('有問題請聯絡：體育組 楊合萍老師');
  await expect.poll(async () => (await readProject(page)).settings?.contact, { timeout: 10_000 }).toBe('體育組 楊合萍老師');

  // 導師：看得到，沒有修改按鈕；電腦版左欄也顯示
  await page.evaluate(() => localStorage.removeItem('sport-day:v1:adminToken'));
  await openSettings(page, isMobile, false);
  const teacherCard = page.getByTestId('contact-card');
  await expect(teacherCard.getByTestId('contact-text')).toContainText('體育組 楊合萍老師');
  await expect(teacherCard.getByRole('button', { name: '修改' })).toHaveCount(0);
  if (!isMobile) {
    await page.keyboard.press('Escape');
    await expect(page.getByTestId('sidebar-contact')).toContainText('體育組 楊合萍老師');
  }
});

test('沒有設定聯絡窗口時，導師看不到這個區塊', async ({ page }, testInfo) => {
  const isMobile = testInfo.project.name === 'mobile';
  await openSettings(page, isMobile, false, 'staff');
  await expect(page.getByRole('heading', { name: '角色' })).toBeVisible({ timeout: 15_000 });
  await expect(page.getByRole('heading', { name: '聯絡窗口' })).toHaveCount(0);
  if (!isMobile) await expect(page.getByTestId('sidebar-contact')).toHaveCount(0);
});

test('版本紀錄：管理者可以還原到之前的版本，還原後雲端資料跟著改', async ({ page }, testInfo) => {
  const isMobile = testInfo.project.name === 'mobile';
  // seedProject 已存一次（版本 A）；再存一次只剩一筆賽程的版本 B
  const original = await readProject(page);
  await seedProject(page, { ...original, events: original.events.slice(0, 1) });
  // 12/30 搬到後台「系統」：前台設定只留連結
  await openSettings(page, isMobile, true);
  const moved = page.getByTestId('moved-to-admin');
  await expect(moved.getByRole('link', { name: /場地・比賽日/ })).toHaveAttribute('href', '/admin/venues', { timeout: 15_000 });
  await expect(page.getByTestId('version-history')).toHaveCount(0);
  await expect(page.getByTestId('venue-row')).toHaveCount(0);
  await moved.getByRole('link', { name: /版本紀錄/ }).click();
  await expect(page).toHaveURL(/\/admin\/settings/);

  const card = page.getByTestId('version-history');
  await card.getByRole('button', { name: '查看版本紀錄' }).click();
  const list = card.getByTestId('version-list');
  await expect(list.getByRole('listitem').first()).toContainText('目前版本', { timeout: 15_000 });
  // 找到版本 A（${original.events.length} 筆賽程）還原；管理者載入時可能先自動勾選受眾而多一個版本，所以不依位置找
  await list.getByRole('listitem').filter({ hasText: `${original.events.length} 筆賽程` }).first().getByRole('button', { name: '還原' }).click();
  await expect(page.getByTestId('restore-summary')).toContainText(`${original.events.length} 筆賽程`);
  await page.getByRole('button', { name: '還原', exact: true }).last().click();
  await expect.poll(async () => (await readProject(page)).events.length, { timeout: 10_000 }).toBe(original.events.length);
});

test('後台「場地・比賽日」：電腦和手機都能管理場地與比賽日；導師的設定沒有搬家連結', async ({ page }, testInfo) => {
  const isMobile = testInfo.project.name === 'mobile';
  await openSettings(page, isMobile, false);
  await expect(page.getByRole('heading', { name: '角色' })).toBeVisible({ timeout: 15_000 });
  await expect(page.getByTestId('moved-to-admin')).toHaveCount(0);

  await openAsAdmin(page, '/admin/venues');
  await expect(page.getByTestId('day-manager')).toBeVisible({ timeout: 15_000 });
  await expect(page.getByTestId('venue-row').first()).toBeVisible();
  await page.getByTestId('venue-row').first().getByLabel('檢錄地點').fill('司令台右側');
  await expect.poll(async () => (await readProject(page)).venues[0].checkInPlace, { timeout: 10_000 }).toBe('司令台右側');
});
