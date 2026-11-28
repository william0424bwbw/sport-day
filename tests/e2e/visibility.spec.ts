import { expect, test, type Page } from '@playwright/test';
import { openAsAdmin, readProject, seedProject } from './helpers';

// 顯示設定：管理者勾選導師、工作人員看得到哪些欄位，寫回雲端 settings.visibility
// （賽程卡片實際隱藏哪些欄位由其他測試負責）

test.beforeEach(async ({ page }) => {
  await seedProject(page);
});

/** 以管理者開啟設定（手機：設定分頁；電腦：頂部「雲端同步」對話框），回傳顯示設定卡片 */
async function openVisibilitySettings(page: Page, isMobile: boolean) {
  await openAsAdmin(page, isMobile ? '/settings' : '/');
  if (!isMobile) await page.getByRole('button', { name: '設定', exact: true }).click();
  const card = page.getByTestId('visibility-settings');
  await expect(card).toBeVisible({ timeout: 15_000 });
  return card;
}

test('取消勾選導師的裁判分工會寫回雲端，恢復預設後還原', async ({ page }, testInfo) => {
  const isMobile = testInfo.project.name === 'mobile';
  const card = await openVisibilitySettings(page, isMobile);

  // 固定列：一律顯示，不能取消
  await expect(card.getByLabel('導師一律看得到比賽時間、項目名稱')).toBeChecked();
  await expect(card.getByLabel('導師一律看得到比賽時間、項目名稱')).toBeDisabled();
  // 預設：導師看不到器材，工作人員看得到
  await expect(card.getByLabel('導師可以看到器材')).not.toBeChecked();
  await expect(card.getByLabel('工作人員可以看到器材')).toBeChecked();

  const referees = card.getByLabel('導師可以看到裁判分工');
  await expect(referees).toBeChecked();
  await referees.click();
  await expect(referees).not.toBeChecked();
  await expect
    .poll(async () => (await readProject(page)).settings?.visibility?.teacher?.referees, { timeout: 10_000 })
    .toBe(false);
  // 另一個身分不受影響
  expect((await readProject(page)).settings.visibility.staff.referees).toBe(true);

  // 手機版不能有水平捲動
  if (isMobile) {
    const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
    expect(overflow).toBeLessThanOrEqual(0);
  }

  await card.getByRole('button', { name: '恢復預設' }).click();
  await page.getByRole('button', { name: '恢復預設', exact: true }).last().click();
  await expect(referees).toBeChecked();
  await expect
    .poll(async () => (await readProject(page)).settings?.visibility?.teacher?.referees, { timeout: 10_000 })
    .toBe(true);
  expect((await readProject(page)).settings.visibility.teacher.equipment).toBe(false);
});

test('用導師身分預覽：切換成導師視角，密碼仍保留', async ({ page }, testInfo) => {
  const isMobile = testInfo.project.name === 'mobile';
  const card = await openVisibilitySettings(page, isMobile);

  await card.getByRole('button', { name: '用導師身分預覽' }).click();
  await expect(page.getByText('正在用導師身分預覽').first()).toBeVisible();
  // 變成導師後看不到管理者專用的卡片
  await expect(page.getByTestId('visibility-settings')).toHaveCount(0);
  if (isMobile) {
    await expect(page.getByRole('radio', { name: '導師' })).toHaveAttribute('aria-checked', 'true');
  } else {
    // 電腦版：在設定對話框中確認角色已切為導師
    const dialogRadio = page.getByRole('radio', { name: '導師' });
    if ((await dialogRadio.count()) === 0) await page.getByRole('button', { name: '設定', exact: true }).click();
    await expect(page.getByRole('radio', { name: '導師' })).toHaveAttribute('aria-checked', 'true');
  }
  expect(await page.evaluate(() => localStorage.getItem('sport-day:v1:adminToken'))).toBe('e2e-admin-token');
});
