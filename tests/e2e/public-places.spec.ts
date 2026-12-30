import { expect, test } from '@playwright/test';
import { openAdmin, readProject, seedProject } from './helpers';

// 後台「成績公布」：「老師查成績看得到的名次」平常收成一行，按「修改」才展開勾選，改了會存到雲端
test('老師看得到的名次：平常收成一行，按修改才展開，改完會存', async ({ page }) => {
  await seedProject(page);
  const app = await openAdmin(page, 'awards');
  const box = app.getByTestId('public-places-settings');
  await expect(box.getByTestId('public-places-summary')).toContainText('前 6 名');
  await expect(box.getByRole('checkbox')).toHaveCount(0);

  await box.getByTestId('public-places-toggle').click();
  await box.getByTestId('public-place-7').check();
  await expect
    .poll(async () => (await readProject(page)).settings?.resultsPublicPlaces, { timeout: 10_000 })
    .toEqual([1, 2, 3, 4, 5, 6, 7]);
  await expect(box.getByTestId('public-places-summary')).toContainText('7');

  await box.getByTestId('public-places-toggle').click();
  await expect(box.getByRole('checkbox')).toHaveCount(0);
});
