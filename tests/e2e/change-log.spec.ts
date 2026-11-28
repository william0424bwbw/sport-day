import { expect, test, type Page } from '@playwright/test';
import { openAsAdmin, readProject, seedProject } from './helpers';

// 異動紀錄（設定 → 異動紀錄）：替裝置取名後修改，紀錄上看得到改了什麼、哪一台裝置改的

test.beforeEach(async ({ page }) => {
  await seedProject(page);
});

/** 以管理者開啟設定（手機：設定分頁；電腦：頂部「雲端同步」對話框） */
async function openSettings(page: Page, isMobile: boolean) {
  await openAsAdmin(page, isMobile ? '/settings' : '/');
  if (!isMobile) await page.getByRole('button', { name: '設定', exact: true }).click();
}

test('替裝置取名、修改聯絡窗口後，異動紀錄列出修改內容與裝置名稱', async ({ page }, testInfo) => {
  const isMobile = testInfo.project.name === 'mobile';
  await openSettings(page, isMobile);

  const log = page.getByTestId('change-log');
  await expect(log.getByTestId('device-name')).toBeVisible({ timeout: 15_000 });
  await expect(log).toContainText('未命名裝置');
  await log.getByTestId('device-name').fill('體育組長的手機');
  await log.getByTestId('device-name-save').click();
  await expect.poll(() => page.evaluate(() => localStorage.getItem('sport-day:v1:deviceName'))).toBe('體育組長的手機');

  // 改聯絡窗口（會存到雲端）
  const contact = page.getByTestId('contact-card');
  await contact.getByRole('button', { name: '修改' }).click();
  await contact.getByLabel('有問題請聯絡').fill('學務處 王老師');
  await contact.getByRole('button', { name: '儲存' }).click();
  await expect.poll(async () => (await readProject(page)).settings?.contact, { timeout: 10_000 }).toBe('學務處 王老師');

  await log.getByTestId('change-log-load').click();
  const item = log.getByTestId('change-log-item').filter({ hasText: '聯絡窗口' }).first();
  await expect(item).toContainText('學務處 王老師', { timeout: 15_000 });
  await expect(item).toContainText('管理者・體育組長的手機');

  // 別的裝置（沒取名）改了賽程時間：重新整理後看得到賽程名稱與時間
  const current = await readProject(page);
  const ev = current.events[0];
  await seedProject(page, { ...current, events: [{ ...ev, startMin: ev.startMin + 20, endMin: ev.endMin + 20 }, ...current.events.slice(1)] });
  await log.getByRole('button', { name: '重新整理' }).click();
  const evItem = log.getByTestId('change-log-item').filter({ hasText: `『${ev.title}』` }).first();
  await expect(evItem).toContainText('時間', { timeout: 15_000 });
  await expect(evItem).toContainText('管理者・未命名裝置');
});
