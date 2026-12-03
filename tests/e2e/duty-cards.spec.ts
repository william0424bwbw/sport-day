import { expect, test } from '@playwright/test';
import { openAdmin, PROJECT_ID, seedProject } from './helpers';

// 後台「表格列印・匯出」→「當天操作卡」：選一張或全部三張 → A4 直式預覽（一張一頁）→ 列印／PDF、存成圖片。
// 內容來自 docs/guide/card-*.md；網址換成目前網站，記錄組網址帶 ?project=；不印密碼。

test.beforeEach(async ({ page }) => {
  await seedProject(page);
});

test('當天操作卡：預覽、切換、全部、網址帶專案', async ({ page }, testInfo) => {
  test.setTimeout(90_000); // 存成圖片要產生 4 張 PNG，機器忙時超過 30 秒
  const app = await openAdmin(page, 'tables');
  await app.getByTestId('admin-table-kinds').getByRole('button', { name: '當天操作卡' }).click();
  await expect(page).toHaveURL(/table=dutyCards/);

  const panel = app.getByTestId('duty-cards');
  const preview = panel.getByTestId('duty-card-preview');
  // 預設記錄組：一張 A4 直式
  await expect(preview.getByTestId('a4-page')).toHaveCount(1);
  await expect(preview.getByTestId('a4-page')).toHaveAttribute('data-orientation', 'portrait');
  const card = preview.getByTestId('duty-card');
  await expect(card).toHaveAttribute('data-card', 'recorder');
  await expect(card.getByRole('heading', { level: 1 })).toHaveText('當天操作卡：記錄組');
  const origin = new URL(page.url()).origin;
  await expect(card.getByTestId('duty-card-url')).toHaveText(`${origin}/admin/record?project=${PROJECT_ID}`);
  // md 語法不會原樣出現；步驟裡的網址也換成目前網站
  await expect(card).not.toContainText('**');
  await expect(card).not.toContainText('sport-day.teacherbear.workers.dev');
  await expect(card).toContainText('遇到狀況');
  await expect(card).toContainText('聯絡窗口');
  await expect(card.locator('table')).toHaveCount(2);

  // 一頁放得下：卡片高度不超過 A4 內容高度（273mm）
  const fits = await card.evaluate((el) => {
    const page = el.closest('[data-testid="a4-page"]') as HTMLElement;
    return el.getBoundingClientRect().height <= page.getBoundingClientRect().height;
  });
  expect(fits).toBe(true);

  // 司令台
  await panel.getByRole('radio', { name: '司令台' }).click();
  await expect(page).toHaveURL(/card=command/);
  await expect(preview.getByTestId('duty-card')).toHaveAttribute('data-card', 'command');
  await expect(preview.getByTestId('duty-card-url')).toHaveText(origin);

  // 全部（記錄組、司令台、競賽組、練習場演練）：至少四頁，張數和預覽一樣
  await panel.getByRole('radio', { name: '全部', exact: true }).click();
  await expect.poll(() => preview.getByTestId('a4-page').count()).toBeGreaterThanOrEqual(4);
  const pages = await preview.getByTestId('a4-page').count();
  await expect(panel.getByTestId('export-count')).toContainText(`${pages} 張 A4 直式`);
  await expect(panel.getByRole('button', { name: '列印／PDF' })).toBeEnabled();
  await expect(panel.getByRole('button', { name: '存成圖片' })).toBeEnabled();

  // 存成圖片：多頁時一頁一張（手機一張圖太大會當掉），檔名加 -1、-2…
  if (testInfo.project.name === 'desktop') {
    const names: string[] = [];
    page.on('download', (d) => names.push(d.suggestedFilename()));
    await panel.getByRole('button', { name: '存成圖片' }).click();
    await expect.poll(() => names.length, { timeout: 30_000 }).toBe(pages);
    expect(names.every((n) => /-\d+\.png$/.test(n))).toBe(true);
  }

  // 重新整理後還是同一個選擇
  await page.reload();
  await expect(app.getByTestId('duty-card-preview').getByTestId('a4-page')).toHaveCount(pages, { timeout: 15_000 });
});
