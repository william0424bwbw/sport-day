import { expect, test, type Page } from '@playwright/test';
import { fixture, seedProject } from './helpers';

// 顯示設定套用到畫面：管理者關掉「導師可以看到裁判分工」等欄位後，導師的卡片、細節、格狀表都不顯示；
// 工作人員不受影響。桌機與手機都執行。

type Ev = { id: string; title: string; referees: { role?: string; name?: string }[]; checkInOffsetMin: number };

test.beforeEach(async ({ page }) => {
  await page.clock.setFixedTime(new Date('2026-12-19T09:30:00+08:00'));
  const data = fixture();
  const ev1 = (data.events as Ev[]).find((e) => e.id === 'ev-1')!;
  ev1.referees = [{ role: '發令', name: '王小明老師' }];
  ev1.checkInOffsetMin = 10;
  await seedProject(page, {
    ...data,
    settings: { visibility: { teacher: { referees: false, checkIn: false, laneNote: false }, staff: {} } },
  });
});

/** 以某個身分打開 ev-1 的細節 */
async function openDetail(page: Page, role: 'teacher' | 'staff', mobile: boolean) {
  if (mobile) {
    await page.goto(`/agenda?role=${role}`);
    await page.getByRole('navigation', { name: '比賽日' }).getByRole('button', { name: /12\/19/ }).click();
    const card = page.getByTestId('event-card').filter({ hasText: '100M' }).first();
    await expect(card).toBeVisible();
    return card;
  }
  await page.goto(`/?role=${role}`);
  await page.getByTestId('day-sidebar').getByRole('button', { name: /運動會正式賽/ }).click();
  const block = page.getByTestId('grid-event-ev-1');
  await expect(block).toBeVisible();
  return block;
}

test('導師看不到被關掉的欄位（裁判、檢錄、道次備註），工作人員看得到', async ({ page }, testInfo) => {
  const mobile = testInfo.project.name === 'mobile';

  // 導師
  const t = await openDetail(page, 'teacher', mobile);
  await expect(t).not.toContainText('王小明老師');
  if (mobile) await expect(t).not.toContainText('檢錄');
  else await expect(page.getByTestId('grid-checkin-ev-1')).toHaveCount(0);
  if (mobile) await t.getByRole('button').first().click();
  else await t.click();
  const detail = page.getByTestId(mobile ? 'event-detail' : 'inspector');
  await expect(detail).toBeVisible();
  await expect(detail.getByRole('heading', { name: '裁判' })).toHaveCount(0);
  await expect(detail.getByRole('heading', { name: '道次備註' })).toHaveCount(0);
  await expect(detail).not.toContainText('王小明老師');
  // 預設本來就隱藏的器材也不顯示
  await expect(detail.getByRole('heading', { name: '器材' })).toHaveCount(0);

  // 工作人員
  const s = await openDetail(page, 'staff', mobile);
  await expect(s).toContainText('王小明老師');
});
