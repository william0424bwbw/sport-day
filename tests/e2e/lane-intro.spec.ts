import { expect, test } from '@playwright/test';
import { ADMIN_TOKEN, fixture, openAsAdmin, PROJECT_ID, seedProject } from './helpers';

// 頒獎・司令台頁「現在進行・道次介紹」：一次一組，大字念「第 1 道　602　李表二」，
// 按「介紹完，下一組」跳下一組（只記在這台裝置）。大隊接力念棒子、號碼衣顏色。姓名都是假的。

const SHOTS = process.env.SHOT_DIR;
const admin = { Authorization: `Bearer ${ADMIN_TOKEN}`, 'Content-Type': 'application/json' };
const api = (path: string) => `/api/projects/${PROJECT_ID}${path}`;

const entry = (classCode: string, slot: number, name: string) => ({
  id: `${classCode}-60M-女-${slot}`, classCode, grade: 6, item: '60M', gender: '女', slot, reserve: false, seat: null, name,
});

test.beforeEach(async ({ page }) => {
  const data = fixture();
  data.events.push(
    { id: 'ev-intro', dateId: 'd1', venueIds: ['A'], startMin: 480, endMin: 510, title: '六年級 60M 預賽', audienceIds: ['六年級'] },
    { id: 'ev-big', dateId: 'd2', venueIds: ['A'], startMin: 600, endMin: 630, title: '六年級 大隊接力', audienceIds: ['六年級'] },
  );
  await seedProject(page, { ...data, settings: { classCounts: { 6: 3 }, bigRelay: { 6: { colors: { '601': { baton: '紅', bib: '黃' } } } } } });
  const left = (await (await page.request.get(api('/roster'))).json()) as { entries: { classCode: string }[] };
  const entries = [entry('601', 1, '王介一'), entry('602', 1, '李介二'), entry('603', 1, '陳介三'), entry('601', 2, '林介四')];
  expect(
    (await page.request.put(api('/roster'), { headers: admin, data: { classes: [...new Set(['601', '602', '603', ...left.entries.map((e) => e.classCode)])], entries } })).ok(),
  ).toBe(true);
  const codes = { '601-60M-女-1': '1-3', '602-60M-女-1': '1-1', '603-60M-女-1': '2-2', '601-60M-女-2': '2-4', '601-大隊接力-全-1': '1', '602-大隊接力-全-1': '2' };
  expect((await page.request.put(api('/draws'), { headers: admin, data: { grade: 6, codes } })).ok()).toBe(true);
});

test('道次介紹：一組一張照道次念，介紹完跳下一組；大隊接力念顏色', async ({ page }, testInfo) => {
  test.setTimeout(90_000);
  await openAsAdmin(page, '/admin/ceremony');
  const card = page.getByTestId('now-running');
  await expect(card).toBeVisible({ timeout: 15_000 });
  if ((await card.getAttribute('data-open')) !== 'true') await card.getByTestId('now-running-toggle').click();
  await card.getByTestId('now-running-event').selectOption('ev-intro');

  await expect(card.getByTestId('now-running-heat')).toHaveCount(2);
  await expect(card.getByTestId('now-running-title')).toHaveText('六年級女生組60公尺 預賽 第1組');
  await expect(card.getByTestId('now-running-line')).toHaveText(['第 1 道　602　李介二', '第 3 道　601　王介一']);
  if (SHOTS) await card.screenshot({ path: `${SHOTS}/i1-道次介紹-${testInfo.project.name}.png` });

  // 介紹完 → 第 2 組；第 1 組打勾（重新整理後還在）
  await card.getByTestId('now-running-done').click();
  await expect(card.getByTestId('now-running-title')).toHaveText('六年級女生組60公尺 預賽 第2組');
  await expect(card.getByTestId('now-running-line')).toHaveText(['第 2 道　603　陳介三', '第 4 道　601　林介四']);
  await expect(card.getByTestId('now-running-heat').first()).toHaveAttribute('data-done', 'true');
  await page.reload();
  const again = page.getByTestId('now-running');
  await expect(again).toBeVisible({ timeout: 15_000 });
  if ((await again.getAttribute('data-open')) !== 'true') await again.getByTestId('now-running-toggle').click();
  await again.getByTestId('now-running-event').selectOption('ev-intro');
  await expect(again.getByTestId('now-running-heat').first()).toHaveAttribute('data-done', 'true');
  await expect(again.getByTestId('now-running-title')).toHaveText('六年級女生組60公尺 預賽 第2組');

  await expect(again.getByTestId('now-running-undo-hint')).toContainText('長按綠色的組別號碼');
  // 按錯「介紹完」：長按綠色的第 1 組 → 改回還沒介紹、跳回第 1 組（12/7 使用者）
  const chip = again.getByTestId('now-running-heat').first();
  await chip.hover();
  await page.mouse.down();
  await page.waitForTimeout(900);
  await page.mouse.up();
  await expect(chip).not.toHaveAttribute('data-done', 'true');
  await expect(again.getByTestId('now-running-undo-hint')).toHaveCount(0);
  await expect(again.getByTestId('now-running-title')).toHaveText('六年級女生組60公尺 預賽 第1組');
  // 短按只是切換組別，不會改回
  await again.getByTestId('now-running-done').click();
  await expect(chip).toHaveAttribute('data-done', 'true');
  await chip.click();
  await expect(chip).toHaveAttribute('data-done', 'true');
  await expect(again.getByTestId('now-running-title')).toHaveText('六年級女生組60公尺 預賽 第1組');

  // 大隊接力：念顏色
  await again.getByTestId('now-running-event').selectOption('ev-big');
  await expect(again.getByTestId('now-running-line').first()).toHaveText('第 1 道　601　紅棒・黃衣');
  if (SHOTS) await again.screenshot({ path: `${SHOTS}/i2-大隊接力-${testInfo.project.name}.png` });
});
