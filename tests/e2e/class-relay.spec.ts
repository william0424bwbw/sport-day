import { expect, test } from '@playwright/test';
import { fixture, openAdmin, openAsAdmin, seedProject } from './helpers';

// 對列接力（一、二年級）：不抽籤，在抽籤分組填各班顏色、每班人數；
// 成績記錄表照學校紙本一個年級一張、一班一欄（欄頭「101（水綠）」），列只有成績、名次、備註；
// 檢錄單一班一格（一個顏色、應到人數）。自訂匯出的「怎麼排」「列印前檢查」（顏色沒填 → 去抽籤分組）。積分和大隊接力一樣（團體項目），見 shared/results.test.ts。

const SHOTS = process.env.SHOT_DIR;

test.beforeEach(async ({ page }) => {
  const data = fixture();
  data.events.push({
    id: 'ev-dui',
    dateId: 'd2',
    venueIds: ['A'],
    startMin: 540,
    endMin: 570,
    checkInOffsetMin: 15,
    title: '一年級 對列接力',
    audienceIds: ['一年級'],
    checkInCopies: ['檢錄', '終點'],
  });
  data.events.push({ id: 'ev-dui2', dateId: 'd2', venueIds: ['A'], startMin: 570, endMin: 600, title: '二年級 對列接力', audienceIds: ['二年級'] });
  // 班數和網站一樣：一年級 7 班、二年級 9 班
  await seedProject(page, { ...data, settings: { classCounts: { 1: 7, 2: 9 } } });
});

test('對列接力：填顏色 → 記錄表一班一欄、檢錄單一班一格', async ({ page }, testInfo) => {
  test.skip(testInfo.project.name === 'mobile', '列印版面只測電腦');
  test.setTimeout(120_000);

  // 抽籤分組：一年級沒有要抽的項目，只有對列接力的顏色、人數
  const editor = (await openAdmin(page, 'draw')).getByTestId('draw-editor');
  await editor.getByRole('button', { name: '一年級', exact: true }).click();
  const card = editor.getByTestId('class-relay-card');
  await expect(card).toBeVisible();
  await card.getByTestId('class-relay-count').fill('26');
  const COLORS = ['水綠', '粉紅', '黃', '紫', '橘', '藍', '紅'];
  for (const [cls, color] of COLORS.map((c, i) => [`10${i + 1}`, c])) {
    await card.getByTestId(`class-relay-color-${cls}`).fill(color);
  }
  await editor.getByRole('button', { name: '儲存', exact: true }).click();
  await expect(page.getByText('已儲存一年級對列接力的顏色與人數')).toBeVisible();
  if (SHOTS) await card.screenshot({ path: `${SHOTS}/d1-對列接力顏色.png` });

  // 成績登錄：每一班一列，列印記錄表
  await openAdmin(page, 'record', `?unit=${encodeURIComponent('1-對列接力-全-final')}`);
  const unit = page.getByTestId('unit-editor');
  await expect(unit.getByTestId('unit-title')).toHaveText('一年級 對列接力', { timeout: 15_000 });
  await unit.getByRole('button', { name: '列印成績記錄表' }).click();
  const sheet = unit.getByTestId('record-sheet-print').getByTestId('record-sheet');
  await expect(sheet).toHaveCount(1);
  await expect(sheet.getByTestId('record-sheet-title')).toHaveText('對列接力競賽記錄表');
  await expect(sheet.getByTestId('record-lane-head')).toHaveText(COLORS.map((c, i) => `10${i + 1}（${c}）`));
  await expect(sheet.getByTestId('record-track-row')).toHaveCount(3);
  if (SHOTS) {
    await sheet.scrollIntoViewIfNeeded();
    await sheet.screenshot({ path: `${SHOTS}/d2-對列接力記錄表.png` });
  }
  // 二年級 9 班：另一張，9 欄
  await openAdmin(page, 'record', `?unit=${encodeURIComponent('2-對列接力-全-final')}`);
  await expect(unit.getByTestId('unit-title')).toHaveText('二年級 對列接力', { timeout: 15_000 });
  await unit.getByRole('button', { name: '列印成績記錄表' }).click();
  const sheet2 = unit.getByTestId('record-sheet-print').getByTestId('record-sheet');
  await expect(sheet2.getByTestId('record-lane-head')).toHaveCount(9);
  if (SHOTS) {
    await sheet2.scrollIntoViewIfNeeded();
    await sheet2.screenshot({ path: `${SHOTS}/d5-二年級記錄表.png` });
  }

  // 檢錄單：勾了檢錄、終點 → 兩份；一班一格寫顏色、應到人數
  await openAsAdmin(page);
  await page.getByRole('button', { name: '自訂匯出' }).click();
  const panel = page.getByTestId('custom-export');
  await expect(panel).toBeVisible({ timeout: 15_000 });
  await panel.getByTestId('export-competition').getByRole('button', { name: '檢錄名單' }).click();
  const dui = panel.getByTestId('export-preview').locator('[data-testid="checkin-sheet"][data-event-id="ev-dui"]');
  await expect(dui).toHaveCount(2);
  await expect(dui.first().getByTestId('checkin-class')).toHaveCount(7);
  await expect(dui.first().getByTestId('checkin-color')).toHaveText(COLORS);
  await expect(dui.first().getByTestId('checkin-expected').first()).toHaveText('26 人');
  if (SHOTS) {
    await dui.first().scrollIntoViewIfNeeded();
    await dui.first().screenshot({ path: `${SHOTS}/d3-對列接力檢錄單.png` });
  }

  // 成績記錄表樣式的檢錄單：標題改「檢錄單」
  await panel.getByTestId('checkin-style').getByRole('radio', { name: '成績記錄表樣式' }).click();
  const rec = panel.getByTestId('export-preview').getByTestId('record-sheet').filter({ hasText: '對列接力' });
  await expect(rec.first().getByTestId('record-sheet-title')).toContainText('對列接力競賽檢錄單');
  if (SHOTS) {
    await rec.first().scrollIntoViewIfNeeded();
    await rec.first().screenshot({ path: `${SHOTS}/d4-對列接力檢錄單-記錄表樣式.png` });
  }

  // 列印前檢查：二年級顏色還沒填（一年級填好了不提醒）→「去抽籤分組」直接打開二年級
  await expect(panel.getByTestId('print-rules')).toBeVisible();
  const checks = panel.getByTestId('print-checks');
  await expect(checks.getByTestId('print-check').filter({ hasText: '二年級 對列接力：顏色還沒填' })).toContainText('9 班都空白');
  await expect(checks.getByTestId('print-check').filter({ hasText: '一年級 對列接力' })).toHaveCount(0);
  if (SHOTS) {
    await panel.getByTestId('print-rules').locator('summary').click();
    await panel.getByTestId('print-rules').scrollIntoViewIfNeeded();
    await page.screenshot({ path: `${SHOTS}/d6-列印前檢查.png`, fullPage: false });
  }
  await checks.getByTestId('print-check').filter({ hasText: '二年級 對列接力' }).getByTestId('print-check-fix').click();
  await expect(page.getByTestId('draw-editor').getByRole('region', { name: '二年級 對列接力' })).toBeVisible({ timeout: 15_000 });
});
