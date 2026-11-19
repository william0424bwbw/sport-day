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

test('導師、工作人員沒有後台入口', async ({ page }, testInfo) => {
  await seedProject(page);
  for (const role of ['teacher', 'staff']) {
    await page.goto(testInfo.project.name === 'mobile' ? `/settings?role=${role}` : `/?role=${role}`);
    await expect(page.getByRole('button', { name: /雲端同步|一般/ }).first().or(page.getByText('一般').first())).toBeVisible();
    await expect(page.getByTestId('open-admin')).toHaveCount(0);
  }
});
