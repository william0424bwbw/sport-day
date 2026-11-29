import { expect, test } from '@playwright/test';
import { ADMIN_TOKEN, fixture, openAdmin, PROJECT_ID, seedProject } from './helpers';

// 一鍵備份（使用者 11/29）：後台「系統」按「立刻備份」→ 下載一個檔案（賽程、名單、抽籤、成績），雲端也存一份；
// 抽籤「清空全部年級」前會自動備份，清單看得到。姓名都是假的。

const auth = { Authorization: `Bearer ${ADMIN_TOKEN}`, 'Content-Type': 'application/json' };

test.beforeEach(async ({ page }) => {
  await seedProject(page, fixture());
});

test('立刻備份：下載檔案、清單多一份；清空全部年級前自動備份', async ({ page }) => {
  await openAdmin(page, 'settings');
  const card = page.getByTestId('backup-card');
  await expect(card.getByTestId('backup-latest')).not.toHaveText('讀取中…');

  const download = page.waitForEvent('download');
  await card.getByTestId('backup-now').click();
  const file = await download;
  expect(file.suggestedFilename().startsWith(`sport-day-${PROJECT_ID}-`)).toBe(true);
  expect(file.suggestedFilename()).toMatch(/-\d{8}-\d{6}-\d{3}\.json$/);
  const body = JSON.parse(await (await import('node:fs/promises')).readFile((await file.path())!, 'utf8')) as { format: string; project: { events: unknown[] } };
  expect(body.format).toBe('sport-day-full-backup');
  expect(body.project.events.length).toBeGreaterThan(0);
  await expect(card.getByTestId('backup-latest')).toContainText('上次備份');
  await card.getByTestId('backup-list').locator('summary').click();
  await expect(card.getByTestId('backup-item').first()).toContainText('手動備份');

  // 抽籤清空全部前自動備份
  expect((await page.request.put(`/api/projects/${PROJECT_ID}/draws`, { headers: auth, data: { grade: 6, codes: { '601-60M-男-1': '1-3' } } })).ok()).toBe(true);
  expect((await page.request.post(`/api/projects/${PROJECT_ID}/draws/publish`, { headers: auth, data: { grade: 6, published: false } })).ok()).toBe(true);
  const app = await openAdmin(page, 'draw');
  await app.getByTestId('draw-clear-all').click();
  await page.getByRole('button', { name: '全部清空', exact: true }).click();
  await expect(page.getByText('已自動備份').first()).toBeVisible();
  const list = (await (await page.request.get(`/api/projects/${PROJECT_ID}/backups`, { headers: auth })).json()) as { backups: { reason: string }[] };
  expect(list.backups[0].reason).toBe('clear-all');
});
