import { expect, test, type Page } from '@playwright/test';
import { ADMIN_TOKEN, fixture, openAdmin, seedProject } from './helpers';

// 清除全部成績（後台「設定」最下面）：看到目前的筆數 → 確認文字不對時按不下去 → 輸入「清除全部成績」清除
// → 筆數歸零、成績公告沒有成績 → 復原上一次清除 → 成績回來。用獨立的專案，不影響其他測試。姓名都是假的。桌機與手機都執行。

// 每次測試用新的專案代碼：上一次（或另一個尺寸）留下的封存不會影響「復原」的對象
let P = '';
const admin = { Authorization: `Bearer ${ADMIN_TOKEN}`, 'Content-Type': 'application/json' };
const api = (path: string) => `/api/projects/${P}${path}`;
const PNG = 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==';
const RUNNERS = ['601', '602'].map((c) => ({ id: `${c}-60M-男-1`, classCode: c, grade: 6, item: '60M', gender: '男', slot: 1, reserve: false, seat: null, name: `王清${c}` }));
const row = (key: string, classCode: string, mark: string) => ({ key, classCode, heat: null, lane: null, mark, status: '', place: null });

test.beforeEach(async ({ page }) => {
  P = `e2e-clear-${Date.now().toString(36)}`;
  const data = fixture();
  data.events.push({ id: 'ev-60f', dateId: 'd1', venueIds: ['A'], startMin: 600, endMin: 620, title: '六年級 60M 決賽', audienceIds: ['六年級'] });
  await seedProject(page, { ...data, settings: { classCounts: { 6: 2 } } }, P);
  expect((await page.request.put(api('/roster'), { headers: admin, data: { classes: ['601', '602'], entries: RUNNERS } })).ok()).toBe(true);
  // 一個已公布（有照片）、一個草稿
  const fin = encodeURIComponent('6-60M-男-final');
  expect((await page.request.put(api(`/results/${fin}`), { headers: admin, data: { rows: [row(RUNNERS[0].id, '601', '8.1'), row(RUNNERS[1].id, '602', '8.4')] } })).ok()).toBe(true);
  expect((await page.request.post(api(`/results/${fin}/publish`), { headers: admin, data: { published: true } })).ok()).toBe(true);
  const photo = await page.request.post(api(`/results/${fin}/photos`), {
    headers: { Authorization: `Bearer ${ADMIN_TOKEN}`, 'Content-Type': 'image/png' },
    data: Buffer.from(PNG, 'base64'),
  });
  expect(photo.ok()).toBe(true);
  const heat = encodeURIComponent('6-60M-男-heat');
  expect((await page.request.put(api(`/results/${heat}`), { headers: admin, data: { rows: [row(RUNNERS[0].id, '601', '8.3')] } })).ok()).toBe(true);
});

/** 年級畫面的「成績」（成績公告），選六年級 */
async function openBoard(page: Page, mobile: boolean) {
  await page.goto(`/?role=teacher&project=${P}`);
  if (mobile) await page.getByRole('navigation', { name: '主選單' }).getByRole('link', { name: '年級' }).click();
  else await page.getByTestId('view-grade').click();
  const view = page.getByTestId('grade-schedule');
  await expect(view).toBeVisible({ timeout: 15_000 });
  await view.getByTestId('grade-audiences').selectOption('六年級');
  await page.getByTestId('grade-modes').getByRole('radio', { name: '成績', exact: true }).click();
  return view.getByTestId('results-board');
}

test('清除全部成績：要輸入確認文字、清除後成績公告是空的，可以復原', async ({ page }, testInfo) => {
  test.setTimeout(90_000);
  const mobile = testInfo.project.name === 'mobile';

  // 清除前：成績公告看得到已公布的成績
  let board = await openBoard(page, mobile);
  await expect(board.getByTestId('board-unit')).toHaveCount(1);

  // 1. 後台「設定」：看到目前的筆數、正式版提醒
  await openAdmin(page, 'settings', `?project=${P}`);
  const card = page.getByTestId('clear-results-card');
  await card.scrollIntoViewIfNeeded();
  await expect(card.getByTestId('clear-counts')).toHaveText('目前有 2 個項目有成績（其中 1 個已公布）、1 張成績單照片');
  await expect(card.getByTestId('clear-scope-note')).toContainText('這是正式版');
  await expect(card).toContainText('選手名單、抽籤、賽程、地圖都不會動');

  // 2. 確認文字不對：紅色按鈕按不下去；取消可以收起來
  await card.getByTestId('clear-start').click();
  const confirm = card.getByTestId('clear-confirm');
  await expect(confirm.getByTestId('clear-submit')).toBeDisabled();
  await confirm.getByTestId('clear-confirm-input').fill('清除成績');
  await expect(confirm.getByTestId('clear-submit')).toBeDisabled();
  await confirm.getByRole('button', { name: '取消' }).click();
  await expect(card.getByTestId('clear-confirm')).toHaveCount(0);

  // 3. 輸入正確的文字才能清除
  await card.getByTestId('clear-start').click();
  await card.getByTestId('clear-confirm-input').fill('清除全部成績');
  await expect(card.getByTestId('clear-submit')).toBeEnabled();
  await card.getByTestId('clear-submit').click();
  await expect(page.getByText(/已清除 2 個項目的成績、1 張照片/)).toBeVisible();
  await expect(card.getByTestId('clear-counts')).toHaveText('目前沒有任何成績');
  await expect(card.getByTestId('clear-start')).toBeDisabled();
  await expect(card.getByTestId('clear-last')).toContainText('上一次清除：');
  await expect(card.getByTestId('clear-last')).toContainText('（2 個項目、1 張照片）');

  // 名單沒有動
  const roster = (await (await page.request.get(api('/roster'), { headers: admin })).json()) as { entries: unknown[] };
  expect(roster.entries).toHaveLength(2);

  // 4. 成績公告沒有成績
  board = await openBoard(page, mobile);
  await expect(board.getByTestId('board-empty')).toBeVisible();
  await expect(board.getByTestId('board-unit')).toHaveCount(0);

  // 5. 復原上一次清除（要再確認一次）
  await openAdmin(page, 'settings', `?project=${P}`);
  const card2 = page.getByTestId('clear-results-card');
  await card2.scrollIntoViewIfNeeded();
  await card2.getByTestId('clear-undo').click();
  const dialog = page.getByRole('dialog');
  await expect(dialog).toContainText('先收起來（封存）');
  await dialog.getByRole('button', { name: '復原', exact: true }).click();
  await expect(card2.getByTestId('clear-counts')).toHaveText('目前有 2 個項目有成績（其中 1 個已公布）、1 張成績單照片');
  await expect(card2.getByTestId('clear-last')).toContainText('復原');
  await expect(card2.getByTestId('clear-undo')).toHaveCount(0);

  // 成績公告的成績回來
  board = await openBoard(page, mobile);
  await expect(board.getByTestId('board-unit')).toHaveCount(1);
});
