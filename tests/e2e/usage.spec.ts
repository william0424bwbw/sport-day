import { expect, test } from '@playwright/test';
import { ADMIN_TOKEN, fixture, openAdmin, PROJECT_ID, seedProject } from './helpers';

// 後台「系統 → 用量」（使用者 12/1 同意）：Cloudflare 免費額度用了多少、線上人數。
// 本機沒有統計 token：真的 API 只回線上人數＋「還沒設定」；額度的畫面用假資料（攔截 /usage）。

const SHOTS = process.env.SHOT_DIR;

test.beforeEach(async ({ page }) => {
  await seedProject(page, fixture());
});

test('沒帶管理者密碼 → 401', async ({ page }) => {
  expect((await page.request.get(`/api/projects/${PROJECT_ID}/usage`)).status()).toBe(401);
  const ok = await page.request.get(`/api/projects/${PROJECT_ID}/usage`, { headers: { Authorization: `Bearer ${ADMIN_TOKEN}` } });
  expect(ok.status()).toBe(200);
  const body = (await ok.json()) as { configured: boolean; online: { now: number } | null };
  expect(body.configured).toBe(false);
  expect(body.online).not.toBeNull();
});

test('還沒設定 token：顯示線上人數與設定方式', async ({ page }) => {
  await openAdmin(page, 'settings');
  const card = page.getByTestId('usage-card');
  await expect(card.getByTestId('usage-not-configured')).toBeVisible();
  await expect(card.getByTestId('usage-online')).toContainText('現在連線');
});

const days = ['2026-11-27', '2026-11-28', '2026-11-29', '2026-11-30', '2026-12-01', '2026-12-02', '2026-12-03'];
const series = (vals: number[], mineShare = 0.9) => days.map((date, i) => ({ date, total: vals[i], mine: Math.round(vals[i] * mineShare) }));
const metric = (id: string, label: string, period: 'day' | 'month', limit: number, vals: number[], used = vals[6]) => {
  const d = series(vals);
  return { id, label, period, limit, used, mine: Math.round(used * 0.9), days: d };
};

test('有統計：進度條、超過 70% 變紅提醒升級', async ({ page }, testInfo) => {
  await page.route(`**/api/projects/${PROJECT_ID}/usage`, (route) =>
    route.fulfill({
      json: {
        configured: true,
        fetchedAt: Date.now(),
        errors: [],
        online: { now: 83, peakToday: 142, peakAt: Date.now() - 3_600_000 },
        metrics: [
          metric('d1Read', 'D1 資料庫讀取（列）', 'day', 5_000_000, [210_000, 180_000, 90_000, 350_000, 1_200_000, 2_100_000, 3_820_000]),
          metric('d1Write', 'D1 資料庫寫入（列）', 'day', 100_000, [4_000, 2_500, 800, 6_000, 12_000, 9_000, 7_400]),
          metric('workerRequests', '網站請求（次）', 'day', 100_000, [3_000, 2_000, 900, 5_000, 11_000, 15_000, 21_500]),
          metric('r2ClassB', '附件讀取（本月，次）', 'month', 10_000_000, [300, 200, 100, 500, 900, 1_400, 2_100], 4_400),
          metric('r2ClassA', '附件上傳・列出（本月，次）', 'month', 1_000_000, [10, 5, 0, 20, 30, 12, 8], 50),
        ],
      },
    }),
  );
  await openAdmin(page, 'settings');
  const card = page.getByTestId('usage-card');
  const read = card.locator('[data-metric="d1Read"]');
  await expect(read).toContainText('76%');
  await expect(read).toContainText('本月額度快用完');
  await expect(card.locator('[data-metric="d1Write"]')).not.toContainText('本月額度快用完');
  await expect(card.getByTestId('usage-online')).toContainText('142');
  if (SHOTS) {
    await card.scrollIntoViewIfNeeded();
    await card.screenshot({ path: `${SHOTS}/u1-用量-${testInfo.project.name}.png` });
  }
});
