import { expect, test, type Page } from '@playwright/test';
import { fixture, openAsAdmin, readProject, seedProject } from './helpers';

// 受眾積木：編輯賽程時勾選受眾（與標題分開）、篩選以勾選為準、管理者第一次載入時自動依標題勾選、
// 自訂器材可以存成常用器材。桌機與手機兩種排版都執行。

type Ev = { id: string; title: string; audienceIds?: string[]; equipment: string[] };

test.beforeEach(async ({ page }) => {
  await page.clock.setFixedTime(new Date('2026-12-19T09:30:00+08:00'));
  const data = fixture();
  // ev-1 的標題只寫項目名稱，沒有寫年級
  (data.events as Ev[]).find((e) => e.id === 'ev-1')!.title = '60M 預賽';
  await seedProject(page, { ...data, settings: {} });
});

async function openEditor(page: Page, project: string) {
  if (project === 'mobile') {
    await openAsAdmin(page, '/agenda');
    await expect(page.getByRole('button', { name: '新增賽程' })).toBeVisible({ timeout: 15_000 });
    await page.getByRole('navigation', { name: '比賽日' }).getByRole('button', { name: /12\/19/ }).click();
    await page.getByTestId('event-card').filter({ hasText: '60M 預賽' }).first().getByRole('button').first().click();
    await page.getByTestId('event-detail').getByRole('button', { name: '編輯', exact: true }).click();
  } else {
    await openAsAdmin(page);
    await page.getByTestId('day-sidebar').getByRole('button', { name: /運動會正式賽/ }).click();
    await page.getByTestId('grid-event-ev-1').click();
    await page.getByTestId('inspector').getByRole('button', { name: '編輯', exact: true }).click();
  }
  const form = page.getByRole('dialog').filter({ has: page.getByRole('heading', { name: '編輯賽程' }) });
  await expect(form).toBeVisible();
  return form;
}

const ev1 = async (page: Page) => ((await readProject(page)) as { events: Ev[] }).events.find((e) => e.id === 'ev-1')!;

test('管理者載入後自動依標題勾選受眾；之後勾選三～六年級，篩選以勾選為準', async ({ page }, testInfo) => {
  const form = await openEditor(page, testInfo.project.name);
  // 自動勾選：所有賽程都有 audienceIds（ev-1 標題沒寫年級 → 空陣列）
  await expect.poll(async () => ((await readProject(page)) as { events: Ev[] }).events.every((e) => Array.isArray(e.audienceIds)),
    { timeout: 10_000 }).toBe(true);
  expect((await ev1(page)).audienceIds).toEqual([]);

  const chips = form.getByTestId('audience-chips');
  await expect(form.getByTestId('audience-summary')).toContainText('所有年級都看得到');
  for (const g of ['三年級', '四年級', '五年級', '六年級']) await chips.getByRole('button', { name: g, exact: true }).click();
  await expect(form.getByTestId('audience-summary')).toContainText('三～六年級');
  await form.getByRole('button', { name: '儲存' }).click();
  await expect.poll(async () => (await ev1(page)).audienceIds, { timeout: 10_000 }).toEqual(['三年級', '四年級', '五年級', '六年級']);
  // 名稱不變，只多了受眾
  expect((await ev1(page)).title).toBe('60M 預賽');
});

test('自訂器材按 ☆ 存成常用器材，之後的賽程可以直接點', async ({ page }, testInfo) => {
  const form = await openEditor(page, testInfo.project.name);
  await form.getByLabel('自訂器材').fill('終點攝影');
  await form.getByRole('button', { name: '新增器材' }).click();
  await form.getByRole('button', { name: '把「終點攝影」存成常用器材' }).click();
  await expect.poll(async () => ((await readProject(page)) as { settings?: { equipmentPresets?: string[] } }).settings?.equipmentPresets,
    { timeout: 10_000 }).toContain('終點攝影');
  // 存成常用後，上方的常用器材出現「終點攝影」且已選取
  await expect(form.getByRole('button', { name: '終點攝影', exact: true }).first()).toBeVisible();
  await expect(form.getByRole('button', { name: '把「終點攝影」存成常用器材' })).toHaveCount(0);
});

test('卡片與細節顯示受眾；導師用受眾篩選', async ({ page }, testInfo) => {
  const data = fixture();
  const e1 = (data.events as Ev[]).find((e) => e.id === 'ev-1')!;
  e1.title = '60M 預賽';
  e1.audienceIds = ['三年級', '四年級', '五年級', '六年級'];
  for (const e of data.events as Ev[]) if (e.id !== 'ev-1') e.audienceIds = ['一年級'];
  (data.events as Ev[]).find((e) => e.id === 'ev-2')!.title = '一年級 大隊接力';
  await seedProject(page, { ...data, settings: {} });

  if (testInfo.project.name === 'mobile') {
    await page.goto('/agenda?role=teacher');
    await page.getByRole('navigation', { name: '比賽日' }).getByRole('button', { name: /12\/19/ }).click();
    const card = page.getByTestId('event-card').filter({ hasText: '60M 預賽' }).first();
    await expect(card.getByTestId('audience-label')).toHaveText('三～六年級');
    // 標題已經寫了年級，受眾標籤仍然顯示
    const titled = page.getByTestId('event-card').filter({ hasText: '一年級 大隊接力' }).first();
    await expect(titled.getByTestId('audience-label')).toHaveText('一年級');
    await page.getByRole('button', { name: /篩選/ }).first().click();
    await page.getByTestId('filter-panel').getByRole('button', { name: '一年級', exact: true }).click();
    await expect(page.getByTestId('event-card').filter({ hasText: '60M 預賽' })).toHaveCount(0);
  } else {
    await page.goto('/?role=teacher');
    await page.getByTestId('day-sidebar').getByRole('button', { name: /運動會正式賽/ }).click();
    await expect(page.getByTestId('grid-event-ev-1')).toContainText('三～六年級');
    await page.getByTestId('filter-toggle').click();
    await page.getByTestId('desktop-filter').getByRole('button', { name: '五年級', exact: true }).click();
    await expect(page.getByTestId('grid-event-ev-1')).toHaveAttribute('data-filter', 'match');
    await page.getByTestId('desktop-filter').getByRole('button', { name: '一年級', exact: true }).click();
    await expect(page.getByTestId('grid-event-ev-1')).toHaveAttribute('data-filter', 'dim');
  }
});
