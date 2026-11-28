import { expect, test } from '@playwright/test';
import { fixture, openAsAdmin, readProject, seedProject } from './helpers';

// 比賽日看日期：還沒到的比賽日不顯示「已結束」；打開網站先顯示哪一頁（設定 homeView，預設自動）；命名版本

test('比賽日還沒到：導師打開先到「年級」；今日頁標出不是比賽日、賽程不顯示已結束', async ({ page }, testInfo) => {
  const isMobile = testInfo.project.name === 'mobile';
  await page.clock.setFixedTime(new Date('2026-11-20T15:00:00+08:00'));
  await seedProject(page, { ...fixture(), settings: {} });
  await page.goto('/?role=teacher');
  if (isMobile) {
    await expect(page).toHaveURL(/\/grade/, { timeout: 15_000 });
    await page.getByRole('link', { name: '今日' }).click();
    await expect(page).not.toHaveURL(/\/grade/);
    await expect(page.getByTestId('today-not-today')).toContainText('今天不是比賽日');
    await expect(page.getByTestId('today-not-today')).toContainText('12/14');
    await expect(page.getByTestId('today-next')).not.toContainText('今天的賽程都已開始或結束');
    await expect(page.getByText('已結束')).toHaveCount(0);
  } else {
    await expect(page.getByTestId('desktop-grade')).toBeVisible({ timeout: 15_000 });
  }
});

test('比賽日當天：導師打開先到「今日」（電腦版：時間表）', async ({ page }, testInfo) => {
  const isMobile = testInfo.project.name === 'mobile';
  await page.clock.setFixedTime(new Date('2026-12-14T09:30:00+08:00'));
  await seedProject(page, { ...fixture(), settings: {} });
  await page.goto('/?role=teacher');
  if (isMobile) {
    await expect(page.getByTestId('today-live').or(page.getByTestId('today-next')).first()).toBeVisible({ timeout: 15_000 });
    await expect(page).not.toHaveURL(/\/grade/);
    await expect(page.getByTestId('today-not-today')).toHaveCount(0);
  } else {
    await expect(page.getByTestId('desktop-app')).toBeVisible({ timeout: 15_000 });
    await expect(page.getByTestId('desktop-grade')).toHaveCount(0);
  }
});

test('設定「一律今日」：比賽日還沒到也先到今日；管理者在顯示設定改', async ({ page }, testInfo) => {
  const isMobile = testInfo.project.name === 'mobile';
  await page.clock.setFixedTime(new Date('2026-11-20T15:00:00+08:00'));
  await seedProject(page, { ...fixture(), settings: {} });
  await openAsAdmin(page, isMobile ? '/settings' : '/');
  if (!isMobile) await page.getByRole('button', { name: '設定', exact: true }).click();
  const select = page.getByTestId('home-view-setting');
  await expect(select).toBeVisible({ timeout: 15_000 });
  await select.selectOption('today');
  await expect.poll(async () => (await readProject(page)).settings?.homeView, { timeout: 10_000 }).toBe('today');

  await page.evaluate(() => localStorage.removeItem('sport-day:v1:adminToken'));
  await page.goto('/?role=teacher');
  if (isMobile) {
    await expect(page.getByTestId('today-not-today')).toBeVisible({ timeout: 15_000 });
    await expect(page).not.toHaveURL(/\/grade/);
  } else {
    await expect(page.getByTestId('desktop-app')).toBeVisible({ timeout: 15_000 });
    await expect(page.getByTestId('desktop-grade')).toHaveCount(0);
  }
});

test('命名版本：存成正式版本並取名，出現在「命名版本」；可以取消命名', async ({ page }, testInfo) => {
  const isMobile = testInfo.project.name === 'mobile';
  await seedProject(page);
  await openAsAdmin(page, isMobile ? '/settings' : '/');
  if (!isMobile) await page.getByRole('button', { name: '設定', exact: true }).click();
  const card = page.getByTestId('version-history');
  await card.getByTestId('version-name-current').click();
  const editor = card.getByTestId('version-name-editor');
  await editor.getByLabel('版本名稱').fill('11/20 賽程定稿');
  await editor.getByRole('button', { name: '儲存名稱' }).click();
  const named = card.getByTestId('version-named');
  await expect(named.getByTestId('version-named-item')).toContainText('11/20 賽程定稿', { timeout: 15_000 });
  await expect(named.getByTestId('version-named-item')).toContainText('目前版本');
  await named.getByRole('button', { name: '取消命名「11/20 賽程定稿」' }).click();
  await expect(named.getByTestId('version-named-item')).toHaveCount(0);
  await expect(named).toContainText('還沒有命名的版本');
});
