import { expect, test, type Page } from '@playwright/test';
import { fixture, openAsAdmin, readProject, seedProject } from './helpers';

// 比賽日順序：新增 12/15 會依日期排進「會前賽」（不是加在 12/19 後面）；
// 上移／下移、分類整段移動、依日期排序、拖曳（電腦版）；重新整理後順序保留。

type Day = { id: string; label: string; category?: string };

const D14 = '12/14 (一) 立定跳遠';
const D15 = '12/15 (二) 跳繩';
const D18 = '12/18 (五) 大隊接力預賽';
const D19 = '12/19 (六) 運動會正式賽';

test.beforeEach(async ({ page }) => {
  await page.clock.setFixedTime(new Date('2026-12-01T09:00:00+08:00'));
  const data = fixture();
  // 範例資料：d1 會前賽 12/14、d2 正式賽 12/19、d3 會前賽（排在 12/19 後面的舊資料）
  const d3 = (data.dates as Day[]).find((d) => d.id === 'd3');
  if (!d3) throw new Error('測試資料缺少 d3');
  d3.label = D18;
  await seedProject(page, { ...data, settings: { homeView: 'today' } });
});

/** 打開比賽日管理（電腦：左欄「管理」對話框；手機：後台「場地・比賽日」） */
async function openManager(page: Page, isMobile: boolean) {
  if (isMobile) {
    await openAsAdmin(page, '/admin/venues');
  } else {
    await openAsAdmin(page);
    await page.getByTestId('manage-days').click({ timeout: 15_000 });
  }
  const manager = page.getByTestId('day-manager');
  await expect(manager).toBeVisible({ timeout: 15_000 });
  return manager;
}

/** 管理畫面上的比賽日名稱（由上到下） */
const uiOrder = (page: Page) =>
  page
    .getByTestId('day-manager')
    .locator('[data-day-id]')
    .evaluateAll((els) => els.map((el) => (el.querySelector('input') as HTMLInputElement).value));

const savedOrder = async (page: Page) => ((await readProject(page)) as { dates: Day[] }).dates.map((d) => d.label);

test('新增 12/15 依日期排進會前賽；上移／下移、分類移動、依日期排序，重新整理後保留', async ({ page }, testInfo) => {
  const isMobile = testInfo.project.name === 'mobile';
  const manager = await openManager(page, isMobile);

  // 舊資料（會前賽的 d3 排在正式賽後面）在畫面上依分類排好
  await expect.poll(() => uiOrder(page)).toEqual([D14, D18, D19]);

  // 新增 12/15 到會前賽 → 排在 12/14 和 12/18 之間
  await manager.getByLabel('比賽日名稱').fill(D15);
  await manager.getByLabel('比賽日分類').selectOption('會前賽');
  await manager.getByRole('button', { name: '新增比賽日', exact: true }).click();
  await expect.poll(() => uiOrder(page)).toEqual([D14, D15, D18, D19]);
  await expect(manager.getByTestId('day-group-會前賽').locator('[data-day-id]')).toHaveCount(3);
  await expect.poll(() => savedOrder(page), { timeout: 10_000 }).toEqual([D14, D15, D18, D19]);

  // 上移：12/15 移到 12/14 前面；分類最上面那天不能再上移
  await manager.getByRole('button', { name: `上移 ${D15}`, exact: true }).click();
  await expect.poll(() => uiOrder(page)).toEqual([D15, D14, D18, D19]);
  await expect(manager.getByRole('button', { name: `上移 ${D15}`, exact: true })).toBeDisabled();
  await expect(manager.getByRole('button', { name: `下移 ${D19}`, exact: true })).toBeDisabled();

  // 分類整段移動：正式賽移到會前賽前面
  await manager.getByRole('button', { name: '上移分類 運動會正式賽', exact: true }).click();
  await expect.poll(() => uiOrder(page)).toEqual([D19, D15, D14, D18]);

  // 依日期排序：一鍵回到 12/14、12/15、12/18、12/19
  await manager.getByTestId('sort-days-by-date').click();
  await expect.poll(() => uiOrder(page)).toEqual([D14, D15, D18, D19]);
  await expect(manager.getByTestId('sort-days-by-date')).toBeDisabled();

  // 下移 12/14 → 12/15、12/14、12/18
  await manager.getByRole('button', { name: `下移 ${D14}`, exact: true }).click();
  await expect.poll(() => uiOrder(page)).toEqual([D15, D14, D18, D19]);
  await expect.poll(() => savedOrder(page), { timeout: 10_000 }).toEqual([D15, D14, D18, D19]);

  // 改分類：12/18 改成正式賽 → 依日期排在 12/19 前面
  await manager.getByTestId('day-row-d3').getByLabel('分類').selectOption('運動會正式賽');
  await expect.poll(() => uiOrder(page)).toEqual([D15, D14, D18, D19]);
  await expect(manager.getByTestId('day-group-運動會正式賽').locator('[data-day-id]')).toHaveCount(2);
  await expect
    .poll(async () => ((await readProject(page)) as { dates: Day[] }).dates.find((d) => d.id === 'd3')?.category, { timeout: 10_000 })
    .toBe('運動會正式賽');

  // 重新整理後順序保留
  await expect.poll(() => savedOrder(page), { timeout: 10_000 }).toEqual([D15, D14, D18, D19]);
  await page.reload();
  if (!isMobile) await page.getByTestId('manage-days').click({ timeout: 15_000 });
  await expect(page.getByTestId('day-manager')).toBeVisible({ timeout: 15_000 });
  await expect.poll(() => uiOrder(page)).toEqual([D15, D14, D18, D19]);

  if (isMobile) {
    // 手機頂部的比賽日晶片也是同樣順序（設定頁沒有晶片，到賽程頁看）
    await page.goto('/agenda?role=admin');
    await expect(page.getByRole('navigation', { name: '比賽日' }).getByRole('button'))
      .toHaveText([/12\/15/, /12\/14/, /12\/18/, /12\/19/], { timeout: 15_000 });
  } else {
    // 電腦左欄依分類顯示
    await page.keyboard.press('Escape');
    const sidebar = page.getByTestId('day-sidebar').getByRole('navigation', { name: '比賽日' });
    await expect(sidebar.getByRole('button')).toHaveText([/12\/15/, /12\/14/, /12\/18/, /12\/19/]);
  }
});

test('電腦版：拖曳把手調整順序，也能拖到別的分類', async ({ page }, testInfo) => {
  test.skip(testInfo.project.name === 'mobile', '拖曳用滑鼠測；手機用上移／下移（上一個測試）');
  await openManager(page, false);
  await expect.poll(() => uiOrder(page)).toEqual([D14, D18, D19]);

  /** 把 from 的把手拖到 to 那一列的中間 */
  const drag = async (fromLabel: string, toRow: string) => {
    const handle = page.getByRole('button', { name: `拖曳排序 ${fromLabel}`, exact: true });
    const hb = await handle.boundingBox();
    const tb = await page.getByTestId(toRow).boundingBox();
    if (!hb || !tb) throw new Error('找不到拖曳位置');
    await page.mouse.move(hb.x + hb.width / 2, hb.y + hb.height / 2);
    await page.mouse.down();
    await page.mouse.move(hb.x + hb.width / 2, hb.y + hb.height / 2 + 10, { steps: 5 });
    await page.mouse.move(hb.x + hb.width / 2, tb.y + tb.height / 2, { steps: 15 });
    await page.mouse.up();
  };

  // 12/14 往下拖到 12/18 → 12/18、12/14
  await drag(D14, 'day-row-d3');
  await expect.poll(() => uiOrder(page)).toEqual([D18, D14, D19]);

  // 12/19 往上拖到 12/14 → 進到會前賽、排在 12/14 前面
  await drag(D19, 'day-row-d1');
  await expect.poll(() => uiOrder(page)).toEqual([D18, D19, D14]);
  await expect(page.getByTestId('day-group-會前賽').locator('[data-day-id]')).toHaveCount(3);
  await expect
    .poll(async () => ((await readProject(page)) as { dates: Day[] }).dates.map((d) => `${d.label}/${d.category}`), { timeout: 10_000 })
    .toEqual([`${D18}/會前賽`, `${D19}/會前賽`, `${D14}/會前賽`]);
});
