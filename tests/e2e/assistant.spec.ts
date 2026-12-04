import { expect, test } from '@playwright/test';
import { ADMIN_TOKEN, fixture, openAdmin, PROJECT_ID, readProject, seedProject } from './helpers';

// 後台「系統 → AI 小助手」（使用者 12/4）：打字 → 列出要改的設定 → 確定才存 → 可以復原。
// 提案的畫面用假資料（攔截 /assistant），不真的呼叫 AI。

const SHOTS = process.env.SHOT_DIR;
const ASSISTANT = `/api/projects/${PROJECT_ID}/assistant`;

test.beforeEach(async ({ page }) => {
  await seedProject(page, { ...fixture(), settings: { homeView: 'today', rosterNameMode: 'mask' } });
});

// 不真的呼叫 Workers AI（本機開發也會連到雲端、用掉額度）：只測擋下的情況
test('沒帶管理者密碼 → 401；沒打字、太長 → 400', async ({ page }) => {
  expect((await page.request.post(ASSISTANT, { data: { message: '改全名' } })).status()).toBe(401);
  const auth = { Authorization: `Bearer ${ADMIN_TOKEN}` };
  expect((await page.request.post(ASSISTANT, { headers: auth, data: { message: '   ' } })).status()).toBe(400);
  expect((await page.request.post(ASSISTANT, { headers: auth, data: { message: '字'.repeat(501) } })).status()).toBe(400);
});

test('提案：前後對照 → 確定修改存到雲端 → 復原', async ({ page }, testInfo) => {
  await page.route(`**${ASSISTANT}`, (route) =>
    route.fulfill({
      json: {
        reply: '好的，導師、沒登入的人看到的學生姓名改成全名。',
        changes: [{ key: 'rosterNameMode', label: '學生姓名顯示方式', before: 'mask', after: 'full' }],
        patch: { rosterNameMode: 'full' },
      },
    }),
  );
  await openAdmin(page, 'settings');
  const card = page.getByTestId('assistant-card');
  await card.getByTestId('assistant-input').fill('學生姓名改成顯示全名');
  await card.getByTestId('assistant-ask').click();
  await expect(card.getByTestId('assistant-reply')).toContainText('改成全名');
  await expect(card.getByTestId('assistant-change')).toContainText('遮名');
  await expect(card.getByTestId('assistant-change')).toContainText('全名');
  if (SHOTS && testInfo.project.name === 'desktop') await card.screenshot({ path: `${SHOTS}/ai-1-提案.png` });

  await card.getByTestId('assistant-apply').click();
  await expect(card.getByTestId('assistant-applied')).toContainText('學生姓名顯示方式');
  await expect.poll(async () => (await readProject(page)).settings?.rosterNameMode, { timeout: 15_000 }).toBe('full');
  if (SHOTS && testInfo.project.name === 'desktop') await card.screenshot({ path: `${SHOTS}/ai-2-已修改.png` });

  await card.getByTestId('assistant-undo').click();
  await expect.poll(async () => (await readProject(page)).settings?.rosterNameMode, { timeout: 15_000 }).toBe('mask');
});

test('不能改的要求：只有說明，沒有「確定修改」', async ({ page }) => {
  await page.route(`**${ASSISTANT}`, (route) =>
    route.fulfill({ json: { reply: '改賽程時間要在賽程頁改，小助手只能改顯示設定。', changes: [], patch: {} } }),
  );
  await openAdmin(page, 'settings');
  const card = page.getByTestId('assistant-card');
  await card.getByTestId('assistant-input').fill('60M 改到 10 點');
  await card.getByTestId('assistant-ask').click();
  await expect(card.getByTestId('assistant-reply')).toContainText('只能改顯示設定');
  await expect(card.getByTestId('assistant-apply')).toHaveCount(0);
});
