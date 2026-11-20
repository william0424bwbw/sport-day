import { expect, test, type Page } from '@playwright/test';
import { gotoAdminSection, openAdmin, readProject, seedProject } from './helpers';

// 後台（管理者）：班級數、積分規則存到雲端；導師、工作人員沒有後台入口。

async function openClasses(page: Page) {
  const panel = await openAdmin(page, 'classes');
  await expect(panel.getByTestId('class-settings')).toBeVisible();
  return panel;
}

test('設定各年級班級數與積分規則', async ({ page }) => {
  await seedProject(page);
  const panel = await openClasses(page);

  // 班級：六年級按 + 兩次、五年級直接輸入 11
  const six = panel.getByTestId('class-count-6');
  await expect(six).toContainText('還沒設定');
  await six.getByRole('button', { name: '六年級多一班' }).click();
  await six.getByRole('button', { name: '六年級多一班' }).click();
  await expect(six).toContainText('601～602');
  await panel.getByLabel('五年級班級數').fill('11');
  await expect(panel.getByTestId('class-count-5')).toContainText('501～511');
  await expect
    .poll(async () => (await readProject(page)).settings?.classCounts, { timeout: 15_000 })
    .toMatchObject({ 5: 11, 6: 2 });

  // 積分規則：預設學校辦法；改第一個規則的分數
  await gotoAdminSection(page, '設定');
  const rules = panel.getByTestId('scoring-rule');
  await expect(rules).toHaveCount(3);
  await expect(rules.first()).toContainText('第 1 名 7 分');
  const points = rules.first().getByLabel('第 1 名起的分數');
  await points.fill('8、6、4');
  await points.press('Enter');
  await expect(panel.getByTestId('scoring-rule').first()).toContainText('第 1 名 8 分');
  await expect
    .poll(async () => (await readProject(page)).settings?.scoringRules?.[0]?.points, { timeout: 15_000 })
    .toEqual([8, 6, 4]);
});

test('頒獎名單取前幾名：全部、依積分規則、依項目，改回預設不留設定', async ({ page }) => {
  await seedProject(page);
  const panel = await openAdmin(page, 'settings');
  const box = panel.getByTestId('award-places-settings');
  await expect(box).toBeVisible();

  // 全部項目：預設跟積分規則；改成 6 名
  const all = box.getByTestId('award-places-all');
  await expect(all).toHaveValue('');
  await all.selectOption('6');
  await expect
    .poll(async () => (await readProject(page)).settings?.awardPlaces, { timeout: 15_000 })
    .toEqual({ all: 6 });

  // 個別調整：團體規則 3 名、跳高 8 名（「跟上面」顯示目前實際名次數）
  await box.getByText('個別調整').click();
  const team = box.locator('[data-testid="award-places-rule"][data-rule-id="team4"]');
  await expect(team.locator('option').first()).toHaveText('跟上面（前 6 名）');
  await team.selectOption('3');
  await box.locator('[data-testid="award-places-item"][data-item="跳高"]').selectOption('8');
  await expect
    .poll(async () => (await readProject(page)).settings?.awardPlaces, { timeout: 15_000 })
    .toEqual({ all: 6, byRule: { team4: 3 }, byItem: { 跳高: 8 } });

  // 點擊區至少 44px（手機好按）
  const h = (await all.boundingBox())?.height ?? 0;
  expect(h).toBeGreaterThanOrEqual(44);

  // 全部改回預設 → settings 不留 awardPlaces
  await all.selectOption('');
  await team.selectOption('');
  await box.locator('[data-testid="award-places-item"][data-item="跳高"]').selectOption('');
  await expect
    .poll(async () => (await readProject(page)).settings?.awardPlaces ?? null, { timeout: 15_000 })
    .toBeNull();
});

test('導師、工作人員沒有後台入口', async ({ page }, testInfo) => {
  await seedProject(page);
  for (const role of ['teacher', 'staff']) {
    await page.goto(testInfo.project.name === 'mobile' ? `/settings?role=${role}` : `/?role=${role}`);
    await expect(page.getByRole('button', { name: /雲端同步|一般/ }).first().or(page.getByText('一般').first())).toBeVisible();
    await expect(page.getByTestId('open-admin')).toHaveCount(0);
  }
});
