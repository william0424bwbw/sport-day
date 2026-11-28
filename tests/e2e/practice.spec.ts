import { expect, test, type Page } from '@playwright/test';
import { ADMIN_TOKEN, fixture, openAdmin, PROJECT_ID, seedProject } from './helpers';

// 練習場：管理者在後台「設定」建立練習場 → 進入（每頁都有提示條、分頁標題加【練習】）→ 在練習場登錄成績
// → 回到正式版（沒有提示條、正式版沒有這筆成績）→ 重設練習場會清掉練習的成績。電腦、手機都跑。姓名都是假的。

const PRACTICE_ID = `${PROJECT_ID}-practice`;
const UNIT = '6-60M-男-heat';
const RUNNER = { id: '601-60M-男-1', classCode: '601', grade: 6, item: '60M', gender: '男', slot: 1, reserve: false, seat: null, name: '王練習' };
const admin = { Authorization: `Bearer ${ADMIN_TOKEN}`, 'Content-Type': 'application/json' };
const api = (project: string, path: string) => `/api/projects/${project}${path}`;

async function unitMarks(page: Page, project: string): Promise<string[]> {
  const res = (await (await page.request.get(api(project, '/results'), { headers: admin })).json()) as {
    units: { id: string; rows: { mark: string }[] }[];
  };
  return res.units.find((u) => u.id === UNIT)?.rows.map((r) => r.mark) ?? [];
}

test.beforeEach(async ({ page }) => {
  const data = fixture();
  data.events.push({ id: 'ev-60h', dateId: 'd1', venueIds: ['A'], startMin: 480, endMin: 510, title: '六年級 60M 預賽', audienceIds: ['六年級'] });
  await seedProject(page, { ...data, settings: { classCounts: { 6: 3 }, meetName: '練習測試運動會' } });
  const left = (await (await page.request.get(api(PROJECT_ID, '/roster'))).json()) as { entries: { classCode: string }[] };
  const classes = [...new Set(['601', ...left.entries.map((e) => e.classCode)])];
  expect((await page.request.put(api(PROJECT_ID, '/roster'), { headers: admin, data: { classes, entries: [RUNNER] } })).ok()).toBe(true);
  expect((await page.request.put(api(PROJECT_ID, '/draws'), { headers: admin, data: { grade: 6, codes: { [RUNNER.id]: '1-1' } } })).ok()).toBe(true);
  // 正式版這個單位的成績清空
  await page.request.post(api(PROJECT_ID, `/results/${encodeURIComponent(UNIT)}/publish`), { headers: admin, data: { published: false } });
  await page.request.put(api(PROJECT_ID, `/results/${encodeURIComponent(UNIT)}`), { headers: admin, data: { rows: [], qualifyN: null } });
});

/** 後台「設定」的練習場卡片：建立或重設（依目前狀態，按確認） */
async function resetPracticeFromCard(page: Page) {
  const card = page.getByTestId('practice-card');
  await expect(card.getByTestId('practice-status')).not.toHaveText('讀取中…');
  await card.getByTestId('practice-reset').click();
  const dialog = page.getByRole('dialog');
  await expect(dialog).toContainText('正式版的資料不會改變');
  await dialog.getByRole('button', { name: /^(建立|重設)$/ }).click();
  await expect(card.getByTestId('practice-status')).toHaveText('已建立');
  await expect(card.getByTestId('practice-copied-at')).toContainText('上次建立／重設');
  return card;
}

test('建立練習場、進入後登錄成績、回到正式版看不到、重設後清掉', async ({ page }) => {
  // 1. 正式版：後台「設定」建立練習場
  await openAdmin(page, 'settings');
  await expect(page.getByTestId('practice-banner')).toHaveCount(0);
  const card = await resetPracticeFromCard(page);
  await expect(card.getByTestId('practice-url')).toHaveText(new RegExp(`/\\?project=${PRACTICE_ID}$`));
  // 各組（含紀錄組）的練習場連結統一在賽前準備，這裡只指過去
  await expect(card.getByTestId('practice-group-links')).toHaveAttribute('href', '/admin/prep');

  // 2. 進入練習場：提示條、分頁標題
  await card.getByTestId('enter-practice').click();
  await expect(page.getByTestId('practice-banner')).toBeVisible();
  await expect(page.getByTestId('practice-banner')).toContainText('練習場');
  await expect(page).toHaveTitle(/^【練習】後台｜練習測試運動會/);
  await expect(page.getByTestId('practice-card').getByTestId('practice-status')).toHaveText('你現在在練習場');

  // 前台也有提示條
  await page.getByTestId('admin-back-to-schedule').click();
  await expect(page.getByTestId('practice-banner')).toBeVisible();
  await expect(page).toHaveTitle(/^【練習】練習測試運動會/);

  // 3. 在練習場登錄成績
  await openAdmin(page, 'record', `?unit=${encodeURIComponent(UNIT)}`);
  await expect(page.getByTestId('practice-banner')).toBeVisible();
  const editor = page.getByTestId('unit-editor');
  await editor.getByTestId(`mark-${RUNNER.id}`).fill('8.88');
  await editor.getByRole('button', { name: '儲存', exact: true }).click();
  await expect(editor.getByTestId('unit-summary')).not.toContainText('還沒儲存');
  expect(await unitMarks(page, PRACTICE_ID)).toEqual(['8.88']);
  expect(await unitMarks(page, PROJECT_ID)).not.toContain('8.88');

  // 4. 回到正式版：沒有提示條、標題沒有【練習】、正式版沒有這筆成績
  await page.getByTestId('leave-practice').click();
  await expect(page.getByTestId('practice-banner')).toHaveCount(0);
  await expect(page).toHaveTitle(/^後台｜練習測試運動會/);
  await expect(page.getByTestId('unit-editor').getByTestId(`mark-${RUNNER.id}`)).toHaveValue('');

  // 5. 重設練習場：練習的成績清掉
  await openAdmin(page, 'settings');
  await resetPracticeFromCard(page);
  expect(await unitMarks(page, PRACTICE_ID)).toEqual([]);
  expect(await unitMarks(page, PROJECT_ID)).not.toContain('8.88');
});

test('練習場網址（?project=）會進到練習場並記住；正式版首頁沒有提示條', async ({ page }) => {
  // 先確定練習場存在
  expect((await page.request.post(api(PROJECT_ID, '/practice'), { headers: admin })).ok()).toBe(true);
  await page.goto('/?role=teacher');
  await expect(page.getByTestId('practice-banner')).toHaveCount(0);
  await page.goto(`/?role=teacher&project=${PRACTICE_ID}`);
  await expect(page.getByTestId('practice-banner')).toBeVisible();
  // 之後直接打開首頁也留在練習場
  await page.goto('/?role=teacher');
  await expect(page.getByTestId('practice-banner')).toBeVisible();
  await page.getByTestId('leave-practice').click();
  await expect(page.getByTestId('practice-banner')).toHaveCount(0);
  await page.reload();
  await expect(page.getByTestId('practice-banner')).toHaveCount(0);
});
