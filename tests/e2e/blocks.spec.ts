import { expect, test, type Page } from '@playwright/test';
import { fixture, openAsAdmin, readProject, seedProject } from './helpers';

// 積木管理：管理者在「設定」新增、改名、刪除、排序受眾／裁判職務／常用器材，寫回雲端 settings

test.beforeEach(async ({ page }) => {
  await seedProject(page);
});

/** 以管理者開啟設定，回傳積木管理卡片（手機：設定分頁；電腦：頂部「雲端同步」對話框） */
async function openBlocks(page: Page, isMobile: boolean) {
  await openAsAdmin(page, isMobile ? '/settings' : '/');
  if (!isMobile) await page.getByRole('button', { name: '設定', exact: true }).click();
  const card = page.getByTestId('blocks-manager');
  await expect(card).toBeVisible({ timeout: 15_000 });
  return card;
}

const audiencesOf = async (page: Page) => ((await readProject(page)).settings?.audiences ?? []) as { id: string; label: string }[];

test('新增常用器材積木，寫回雲端；重複名稱不接受', async ({ page }, testInfo) => {
  const card = await openBlocks(page, testInfo.project.name === 'mobile');
  await card.getByRole('radio', { name: '常用器材' }).click();
  await card.getByLabel('新增常用器材').fill('  三角錐 x10  ');
  await card.getByRole('button', { name: '新增' }).click();
  await expect(card.getByLabel('常用器材名稱：三角錐 x10')).toBeVisible();
  await expect.poll(async () => (await readProject(page)).settings?.equipmentPresets?.at(-1), { timeout: 10_000 }).toBe('三角錐 x10');
  const count = (await readProject(page)).settings.equipmentPresets.length;

  // 重複：按 Enter 送出也一樣被擋下
  await card.getByLabel('新增常用器材').fill('三角錐 x10');
  await card.getByLabel('新增常用器材').press('Enter');
  await expect(page.getByText('「三角錐 x10」已經有了')).toBeVisible();
  await expect(card.getByLabel('新增常用器材')).toHaveValue('三角錐 x10');
  expect((await readProject(page)).settings.equipmentPresets).toHaveLength(count);
});

test('受眾改名只改名稱，id 不變；下移調整順序', async ({ page }, testInfo) => {
  const card = await openBlocks(page, testInfo.project.name === 'mobile');
  const input = card.getByLabel('受眾名稱：一年級');
  await input.fill('一年級（低）');
  await input.press('Enter');
  await expect.poll(async () => (await audiencesOf(page))[0], { timeout: 10_000 }).toEqual({ id: '一年級', label: '一年級（低）' });

  await card.getByRole('button', { name: '下移「一年級（低）」' }).click();
  await expect.poll(async () => (await audiencesOf(page)).slice(0, 2).map((a) => a.id), { timeout: 10_000 }).toEqual(['二年級', '一年級']);
  await expect(card.getByRole('listitem').nth(1).getByRole('textbox')).toHaveValue('一年級（低）');

  // 「全校」不能刪除
  await expect(card.getByRole('button', { name: /^「全校 \/ 親師」代表所有年級/ })).toBeDisabled();
});

test('刪除使用中的受眾：確認後賽程也移除這個受眾', async ({ page }, testInfo) => {
  const data = { ...fixture(), settings: {} };
  data.events[0].audienceIds = ['二年級', '三年級'];
  data.events[1].audienceIds = ['二年級'];
  await seedProject(page, data);
  const card = await openBlocks(page, testInfo.project.name === 'mobile');

  await card.getByRole('button', { name: '刪除「二年級」' }).click();
  await expect(page.getByText('2 筆賽程使用這個受眾，刪除後這些賽程會移除這個受眾。')).toBeVisible();
  await page.getByRole('button', { name: '刪除', exact: true }).click();
  await expect(card.getByLabel('受眾名稱：二年級')).toHaveCount(0);

  await expect.poll(async () => {
    const p = await readProject(page);
    return [p.events[0].audienceIds, p.events[1].audienceIds, p.settings?.audiences?.some((a: { id: string }) => a.id === '二年級')];
  }, { timeout: 10_000 }).toEqual([['三年級'], [], false]);
});

// 管理者載入後會自動依標題勾選（useAutoAudiences），所以「依標題自動勾選」按鈕平常不會出現，
// 只在自動勾選還沒執行時（例如離線）當備用；這裡檢查勾選結果與狀態列
test('依標題自動勾選：沒有受眾的賽程都會設定，狀態列顯示全部已設定', async ({ page }, testInfo) => {
  const card = await openBlocks(page, testInfo.project.name === 'mobile');
  await expect(card.getByTestId('audience-status')).toContainText('每筆賽程都已設定受眾', { timeout: 10_000 });
  await expect(card.getByRole('button', { name: /依標題自動勾選/ })).toHaveCount(0);
  await expect.poll(async () => (await readProject(page)).events.every((e: { audienceIds?: unknown }) => Array.isArray(e.audienceIds)),
    { timeout: 10_000 }).toBe(true);
});

test('受眾恢復預設', async ({ page }, testInfo) => {
  const card = await openBlocks(page, testInfo.project.name === 'mobile');
  const restore = card.getByRole('button', { name: '受眾恢復預設' });
  await expect(restore).toBeDisabled();
  await card.getByLabel('新增受眾').fill('幼兒園');
  await card.getByLabel('新增受眾').press('Enter');
  await expect(card.getByLabel('受眾名稱：幼兒園')).toBeVisible();
  await restore.click();
  await page.getByRole('button', { name: '恢復預設', exact: true }).last().click();
  await expect(card.getByLabel('受眾名稱：幼兒園')).toHaveCount(0);
  await expect.poll(async () => (await audiencesOf(page)).map((a) => a.id), { timeout: 10_000 })
    .toEqual(['一年級', '二年級', '三年級', '四年級', '五年級', '六年級', '特教', '全校']);
});
