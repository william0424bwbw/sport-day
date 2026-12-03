import { expect, test, type Page } from '@playwright/test';
import { fixture, openAsAdmin, readProject, seedProject } from './helpers';

// 器材分位置（老師回報：60M、100M 的器材要分發令、起點、終點）
// - 編輯賽程：先選位置再點器材；同一個器材可以放在不同位置；已選器材依位置分組
// - 賽程細節：依位置分組顯示
// - 積木管理：器材位置改名時，已填好的器材一起改
// - 自訂匯出：器材總表同一器材跨位置合計
// 桌機與手機兩種排版都執行

type Ev = { id: string; equipment: string[] };

const PRESETS = ['發令槍', '旗子', '起跑架', '碼錶'];

async function seed(page: Page, equipment: string[], settings: Record<string, unknown> = {}) {
  const data = fixture();
  const ev = (data.events as Ev[]).find((e) => e.id === 'ev-1');
  if (!ev) throw new Error('測試資料缺少 ev-1');
  ev.equipment = equipment;
  await seedProject(page, { ...data, settings: { equipmentPresets: PRESETS, ...settings } });
}

const ev1 = async (page: Page) => ((await readProject(page)) as { events: Ev[] }).events.find((e) => e.id === 'ev-1');

/** 以管理者開啟 ev-1 的賽程細節 */
async function openDetail(page: Page, project: string) {
  if (project === 'mobile') {
    await openAsAdmin(page, '/agenda');
    await expect(page.getByRole('button', { name: '新增賽程' })).toBeVisible({ timeout: 15_000 });
    await page.getByRole('navigation', { name: '比賽日' }).getByRole('button', { name: /12\/19/ }).click();
    await page.getByTestId('event-card').filter({ hasText: '100M' }).first().getByRole('button').first().click();
  } else {
    await openAsAdmin(page);
    await page.getByTestId('day-sidebar').getByRole('button', { name: /運動會正式賽/ }).click();
    await page.getByTestId('grid-event-ev-1').click();
  }
  const detail = page.getByTestId('event-detail');
  await expect(detail).toBeVisible();
  return detail;
}

async function openEditor(page: Page, project: string) {
  const detail = await openDetail(page, project);
  await detail.getByRole('button', { name: '編輯', exact: true }).click();
  const form = page.getByRole('dialog').filter({ has: page.getByRole('heading', { name: '編輯賽程' }) });
  await expect(form).toBeVisible();
  return form;
}

test('編輯賽程：選位置再點器材，同一器材可放在不同位置，依位置分組並儲存', async ({ page }, testInfo) => {
  await page.clock.setFixedTime(new Date('2026-12-14T09:30:00+08:00'));
  await seed(page, ['自訂：大聲公']);
  const form = await openEditor(page, testInfo.project.name);
  const picker = form.getByTestId('equipment-location-picker');
  const presets = form.getByTestId('equipment-presets');

  // 預設「不分位置」；舊器材「自訂：大聲公」不會被當成位置
  await expect(picker.getByRole('button', { name: '不分位置' })).toHaveAttribute('aria-pressed', 'true');
  await expect(form.getByTestId('equipment-group-none')).toContainText('自訂：大聲公');

  // 發令：發令槍、旗子
  await picker.getByRole('button', { name: '發令', exact: true }).click();
  await presets.getByRole('button', { name: '發令槍', exact: true }).click();
  await presets.getByRole('button', { name: '旗子', exact: true }).click();
  // 終點：旗子（和發令的旗子分開）、自訂「碼錶×3」
  await picker.getByRole('button', { name: '終點', exact: true }).click();
  await expect(presets.getByRole('button', { name: '旗子', exact: true })).toHaveAttribute('aria-pressed', 'false');
  await presets.getByRole('button', { name: '旗子', exact: true }).click();
  await expect(presets.getByRole('button', { name: '旗子', exact: true })).toHaveAttribute('aria-pressed', 'true');
  await form.getByLabel('自訂器材（加到：終點）').fill('碼錶×3');
  await form.getByRole('button', { name: '新增器材' }).click();
  // 起點：起跑架
  await picker.getByRole('button', { name: '起點', exact: true }).click();
  await presets.getByRole('button', { name: '起跑架', exact: true }).click();

  await expect(form.getByTestId('equipment-group-發令')).toContainText('發令槍');
  await expect(form.getByTestId('equipment-group-終點')).toContainText('碼錶×3');
  // 終點的旗子改到起點
  await form.getByLabel('器材 終點：旗子 改到別的位置').selectOption('起點');
  await expect(form.getByTestId('equipment-group-起點')).toContainText('旗子');
  // 發令組內：旗子上移到第一位
  await form.getByRole('button', { name: '上移器材 發令：旗子', exact: true }).click();

  await form.getByRole('button', { name: '儲存', exact: true }).click();
  await expect(form).toBeHidden();
  await expect.poll(async () => (await ev1(page))?.equipment, { timeout: 10_000 })
    .toEqual(['自訂：大聲公', '發令：旗子', '發令：發令槍', '起點：旗子', '起點：起跑架', '終點：碼錶×3']);
});

test('賽程細節依位置分組顯示', async ({ page }, testInfo) => {
  await page.clock.setFixedTime(new Date('2026-12-14T09:30:00+08:00'));
  await seed(page, ['發令：發令槍', '發令：旗子', '起點：起跑架', '終點：碼錶×3', '自訂：大聲公']);
  const detail = await openDetail(page, testInfo.project.name);
  await expect(detail.getByTestId('event-detail-equipment-發令')).toContainText('發令槍、旗子');
  await expect(detail.getByTestId('event-detail-equipment-起點')).toContainText('起跑架');
  await expect(detail.getByTestId('event-detail-equipment-終點')).toContainText('碼錶×3');
  await expect(detail.getByTestId('event-detail-equipment-none')).toContainText('自訂：大聲公');
});

test('積木管理：器材位置改名，已填好的器材一起改；名稱不能有全形冒號', async ({ page }, testInfo) => {
  const mobile = testInfo.project.name === 'mobile';
  await seed(page, ['發令：發令槍', '終點：碼錶']);
  await openAsAdmin(page, mobile ? '/settings' : '/');
  if (!mobile) await page.getByRole('button', { name: '設定', exact: true }).click();
  const card = page.getByTestId('blocks-manager');
  await expect(card).toBeVisible({ timeout: 15_000 });
  await card.getByRole('radio', { name: '器材位置' }).click();

  const input = card.getByLabel('器材位置名稱：發令');
  await input.fill('發令台');
  await input.press('Enter');
  await expect.poll(async () => (await ev1(page))?.equipment, { timeout: 10_000 }).toEqual(['發令台：發令槍', '終點：碼錶']);
  expect((await readProject(page)).settings.equipmentLocations).toEqual(['發令台', '起點', '終點']);

  await card.getByLabel('新增器材位置').fill('檢：錄');
  await card.getByLabel('新增器材位置').press('Enter');
  await expect(page.getByText('位置名稱不能有「：」')).toBeVisible();
});

test('器材總表：同一器材跨位置合計，附位置明細', async ({ page }, testInfo) => {
  const mobile = testInfo.project.name === 'mobile';
  await seed(page, ['發令：旗子', '終點：旗子', '旗子']);
  if (mobile) {
    await openAsAdmin(page, '/settings');
    await page.getByRole('button', { name: /自訂匯出/ }).click();
  } else {
    await openAsAdmin(page);
    await page.getByRole('button', { name: '自訂匯出' }).click();
  }
  const panel = page.getByTestId('custom-export');
  await expect(panel).toBeVisible({ timeout: 15_000 });
  await panel.getByTestId('export-presets').getByRole('button', { name: '器材總表（依器材整理）' }).click();
  const preview = panel.getByTestId('export-preview');
  await expect(preview).toContainText('合計（處）');
  // 位置明細一個一行（12/2 起格子裡多個項目分行列）
  const flag = preview.getByRole('row').filter({ hasText: /^旗子/ });
  await expect(flag.getByRole('cell').nth(1)).toHaveText('3');
  await expect(flag.getByRole('cell').nth(2)).toHaveText(/不分位置 1\s*發令 1\s*終點 1/);
});
