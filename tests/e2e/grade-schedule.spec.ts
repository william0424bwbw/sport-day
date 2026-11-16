import { expect, test, type Page } from '@playwright/test';
import { fixture, seedProject } from './helpers';

// 年級賽程：選受眾 → 選範圍 → 依日期分組列出；全校的賽程每個年級都看得到；選擇會記住；點一筆開啟細節。
// 桌機與手機都執行。

type Ev = { id: string; title: string; audienceIds?: string[] };

test.beforeEach(async ({ page }) => {
  await page.clock.setFixedTime(new Date('2026-12-19T09:30:00+08:00'));
  const data = fixture();
  const set = (id: string, audienceIds: string[]) => ((data.events as Ev[]).find((e) => e.id === id)!.audienceIds = audienceIds);
  set('ev-1', ['五年級', '六年級']); // 12/19 運動會正式賽
  set('ev-2', ['一年級']); // 12/19 運動會正式賽
  set('ev-3', ['全校']); // 12/14 會前賽
  await seedProject(page, { ...data, settings: {} });
});

async function openGrade(page: Page, mobile: boolean) {
  if (mobile) {
    await page.goto('/?role=teacher');
    await page.getByRole('navigation', { name: '主選單' }).getByRole('link', { name: '年級' }).click();
  } else {
    await page.goto('/?role=teacher');
    await page.getByTestId('view-grade').click();
  }
  const view = page.getByTestId('grade-schedule');
  await expect(view).toBeVisible();
  return view;
}

test('選五年級 → 依日期列出（含全校賽程）；改範圍只剩運動會；點一筆看細節', async ({ page }, testInfo) => {
  const mobile = testInfo.project.name === 'mobile';
  const view = await openGrade(page, mobile);
  await expect(view).toContainText('先在上方選一個年級');

  await view.getByTestId('grade-audiences').getByRole('button', { name: '五年級', exact: true }).click();
  const days = view.getByTestId('grade-day');
  await expect(days).toHaveCount(2);
  await expect(days.nth(0)).toContainText('12/14');
  await expect(days.nth(0)).toContainText('從 Firebase 搬來'); // 全校
  await expect(days.nth(1)).toContainText('100M + 60M');
  await expect(days.nth(1).getByTestId('audience-label')).toHaveText('五、六年級');
  await expect(view).not.toContainText('跨三個場地'); // 一年級的賽程不列出
  await expect(view.getByTestId('grade-summary')).toContainText('2 天、共 2 項');

  await view.getByTestId('grade-ranges').getByRole('button', { name: '運動會正式賽', exact: true }).click();
  await expect(days).toHaveCount(1);
  await expect(days.first()).toContainText('12/19');

  // 選擇會記在這台裝置上
  await page.reload();
  if (!mobile) await expect(page.getByTestId('desktop-grade')).toBeVisible();
  await expect(page.getByTestId('grade-day')).toHaveCount(1);

  await page.getByTestId('grade-row').filter({ hasText: '100M + 60M' }).click();
  const detail = page.getByTestId(mobile ? 'event-detail' : 'inspector');
  await expect(detail).toBeVisible();
  await expect(detail).toContainText('09:00–10:10');

  if (!mobile) {
    // 回到時間表時停在該賽程的比賽日，細節面板仍然開著
    await page.getByTestId('view-grid').click();
    await expect(page.getByTestId('grid-event-ev-1')).toBeVisible();
    await expect(page.getByTestId('inspector')).toBeVisible();
  }
});
