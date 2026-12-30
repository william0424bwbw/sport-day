import { readFileSync } from 'node:fs';
import { expect, test, type Page } from '@playwright/test';
import { openAsAdmin, seedProject, openTool } from './helpers';

// 自訂匯出（管理者）：範本只列有資料的項目、自己勾欄位、範圍、匯出 CSV；導師與工作人員看不到入口。

test.beforeEach(async ({ page }) => {
  await page.clock.setFixedTime(new Date('2026-12-14T09:30:00+08:00'));
  await seedProject(page);
});

async function openExport(page: Page, mobile: boolean) {
  if (mobile) {
    await openAsAdmin(page, '/settings');
    await page.getByRole('button', { name: /自訂匯出/ }).click();
  } else {
    await openAsAdmin(page);
    await openTool(page, '自訂匯出');
  }
  const panel = page.getByTestId('custom-export');
  await expect(panel).toBeVisible({ timeout: 15_000 });
  return panel;
}

test('器材清單只列有器材的項目；自己選欄位；匯出 CSV', async ({ page }, testInfo) => {
  const mobile = testInfo.project.name === 'mobile';
  const panel = await openExport(page, mobile);
  const preview = panel.getByTestId('export-preview');

  // 預設：器材清單（ev-1、ev-3 有器材，ev-2 沒有）
  await expect(panel.getByTestId('export-count')).toContainText('共 2 筆');
  await expect(preview).toContainText('立定跳遠墊 x8組');
  await expect(preview).not.toContainText('跨三個場地');

  // 公差表
  await panel.getByTestId('export-presets').getByRole('button', { name: '公差表' }).click();
  await expect(preview).toContainText('公差學生 ×10');

  // 範圍只選 12/14 → 只剩 ev-3
  await panel.getByTestId('export-scope').getByRole('button', { name: '12/14', exact: true }).click();
  await expect(panel.getByTestId('export-count')).toContainText('共 1 筆');

  // 自己選欄位：全部取消 → 提示；勾「項目」「道次備註」
  await panel.getByTestId('export-scope').getByRole('button', { name: '全部', exact: true }).click();
  await panel.getByTestId('export-presets').getByRole('button', { name: '自己選欄位' }).click();
  const cols = panel.getByTestId('export-columns');
  for (const c of ['日期', '時間', '項目', '受眾', '場地']) await cols.getByLabel(c, { exact: true }).uncheck();
  await expect(panel).toContainText('請至少勾選一個欄位');
  await cols.getByLabel('項目', { exact: true }).check();
  await cols.getByLabel('道次備註', { exact: true }).check();
  await expect(panel.getByTestId('export-count')).toContainText('共 3 筆');

  if (!mobile) {
    const download = page.waitForEvent('download');
    await panel.getByRole('button', { name: /匯出 Excel/ }).click();
    const file = await download;
    expect(file.suggestedFilename()).toBe('賽程資料.csv');
    const csv = readFileSync(await file.path(), 'utf8');
    expect(csv.split('\r\n')[0]).toBe('﻿"項目","道次備註"');
    expect(csv).toContain('第1道紅、第2道黃');
  }
});

test('導師、工作人員看不到自訂匯出', async ({ page }, testInfo) => {
  for (const role of ['teacher', 'staff']) {
    await page.goto(testInfo.project.name === 'mobile' ? `/settings?role=${role}` : `/?role=${role}`);
    await expect(page.getByRole('button', { name: /^設定$|一般/ }).first().or(page.getByText('一般').first())).toBeVisible();
    if (testInfo.project.name !== 'mobile') await page.getByTestId('more-menu').click();
    await expect(page.getByRole('button', { name: /自訂匯出/ })).toHaveCount(0);
  }
});
