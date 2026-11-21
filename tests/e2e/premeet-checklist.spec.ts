import { expect, test } from '@playwright/test';
import { ADMIN_TOKEN, fixture, openAdmin, PROJECT_ID, seedProject } from './helpers';

// 後台首頁（班級）最上方的賽前檢查清單：列出待處理（⚠＋數量）、已完成收合、點一項到對應的後台頁面。姓名都是假的。

const admin = { Authorization: `Bearer ${ADMIN_TOKEN}`, 'Content-Type': 'application/json' };
const api = (path: string) => `/api/projects/${PROJECT_ID}${path}`;

const entry = (classCode: string, name: string) => ({
  id: `${classCode}-60M-男-1`, classCode, grade: 6, item: '60M', gender: '男', slot: 1, reserve: false, seat: null, name,
});

test.beforeEach(async ({ page }) => {
  // 六年級 3 班，只有 601、602 交名單；沒有活動名稱
  await seedProject(page, { ...fixture(), settings: { classCounts: { 6: 3 } } });
  const left = (await (await page.request.get(api('/roster'))).json()) as { entries: { classCode: string }[] };
  const res = await page.request.put(api('/roster'), {
    headers: admin,
    data: { classes: [...new Set(['601', '602', '603', ...left.entries.map((e) => e.classCode)])], entries: [entry('601', '王檢一'), entry('602', '李檢二')] },
  });
  expect(res.ok()).toBe(true);
  await page.request.put(api('/record-password'), { headers: admin, data: { password: null } });
});

test.afterEach(async ({ page }) => {
  await page.request.put(api('/record-password'), { headers: admin, data: { password: null } });
});

test('列出待處理項目與數量，點一項到對應的後台頁面', async ({ page }) => {
  const app = await openAdmin(page, 'classes');
  const card = app.getByTestId('premeet-checklist');
  await expect(card).toBeVisible();
  await expect(card.getByTestId('premeet-summary')).toContainText('項待處理', { timeout: 15_000 });

  const roster = card.locator('[data-testid="premeet-item"][data-check="roster"]');
  await expect(roster).toHaveAttribute('data-state', 'todo', { timeout: 15_000 });
  await expect(roster.getByTestId('premeet-count')).toHaveText('1');
  await expect(roster.getByTestId('premeet-details')).toContainText('603');

  await expect(card.locator('[data-check="meetName"]')).toHaveAttribute('data-state', 'todo');
  await expect(card.locator('[data-check="recordPassword"]')).toHaveAttribute('data-state', 'todo', { timeout: 15_000 });

  // 點擊區至少 44px（手機好按）
  const box = await roster.getByRole('link').boundingBox();
  expect(box?.height ?? 0).toBeGreaterThanOrEqual(44);

  await roster.getByRole('link').click();
  await expect(page).toHaveURL(/\/admin\/roster$/);
  await expect(app).toHaveAttribute('data-section', 'roster');
});

test('處理好之後按「重新檢查」，該項移到已完成', async ({ page }) => {
  const app = await openAdmin(page, 'classes');
  const card = app.getByTestId('premeet-checklist');
  const pw = card.locator('[data-check="recordPassword"]');
  await expect(pw).toHaveAttribute('data-state', 'todo', { timeout: 15_000 });

  expect((await page.request.put(api('/record-password'), { headers: admin, data: { password: 'check-2026' } })).ok()).toBe(true);
  await card.getByTestId('premeet-refresh').click();
  await expect(card.getByTestId('premeet-pending').locator('[data-check="recordPassword"]')).toHaveCount(0, { timeout: 15_000 });

  // 已完成的項目預設收起來，按一下才展開
  await expect(card.getByTestId('premeet-done')).toHaveCount(0);
  await card.getByTestId('premeet-done-toggle').click();
  await expect(card.getByTestId('premeet-done').locator('[data-check="recordPassword"]')).toHaveAttribute('data-state', 'ok');
  // 雲端資料檢查（v_integrity_issues）：正常資料沒有問題，顯示「資料完整」
  const integrity = card.getByTestId('premeet-done').locator('[data-check="dbIntegrity"]');
  await expect(integrity).toHaveAttribute('data-state', 'ok');
  await expect(integrity).toContainText('資料完整');
});
