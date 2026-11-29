import { expect, test } from '@playwright/test';
import { ADMIN_TOKEN, fixture, openAdmin, PROJECT_ID, seedProject } from './helpers';

// 一鍵抽籤＋展示（P12）：抽籤分組頁打開 → 選範圍、揭曉順序 → 開始抽籤（存檔）→ 揭曉 → 直接看結果 → 公布給導師 → 還原抽籤前。姓名都是假的。

const auth = { Authorization: `Bearer ${ADMIN_TOKEN}`, 'Content-Type': 'application/json' };
const entry = (classCode: string, item: string, gender: '男' | '女', slot: number, name: string) => ({
  id: `${classCode}-${item}-${gender}-${slot}`, classCode, grade: Number(classCode[0]), item, gender, slot, reserve: false, seat: null, name,
});
const CLASSES = ['601', '602', '603'];

test.beforeEach(async ({ page }) => {
  const data = fixture();
  data.events.push({ id: 'ev-60', dateId: 'd1', venueIds: ['A'], startMin: 480, endMin: 510, title: '六年級 60M 預賽', audienceIds: ['六年級'] });
  await seedProject(page, { ...data, settings: { classCounts: { 6: 3 }, drawLanes: 4 } });
  const left = (await (await page.request.get(`/api/projects/${PROJECT_ID}/roster`)).json()) as { entries: { classCode: string }[] };
  const res = await page.request.put(`/api/projects/${PROJECT_ID}/roster`, {
    headers: auth,
    data: {
      classes: [...new Set([...CLASSES, ...left.entries.map((e) => e.classCode)])],
      entries: CLASSES.flatMap((c, i) => [
        entry(c, '60M', '男', 1, `王男${i}一`),
        entry(c, '60M', '男', 2, `王男${i}二`),
        entry(c, '60M', '女', 1, `林女${i}一`),
        entry(c, '60M', '女', 2, `林女${i}二`),
      ]),
    },
  });
  expect(res.ok()).toBe(true);
  // 先放一格舊結果，抽籤後要被換掉、還原後要回來
  expect((await page.request.put(`/api/projects/${PROJECT_ID}/draws`, { headers: auth, data: { grade: 6, codes: { '601-60M-男-1': '2-4' } } })).ok()).toBe(true);
  // 每次從「還沒公布」開始（桌機、手機共用同一個專案）
  expect((await page.request.post(`/api/projects/${PROJECT_ID}/draws/publish`, { headers: auth, data: { grade: 6, published: false } })).ok()).toBe(true);
});

test('一鍵抽籤：抽一個年級、依項目揭曉、直接看結果、存檔、公布、還原抽籤前', async ({ page }) => {
  const app = await openAdmin(page, 'draw');
  await app.getByTestId('draw-editor').getByRole('button', { name: '六年級', exact: true }).click();
  await app.getByTestId('draw-open-show').click();

  const show = page.getByTestId('heat-show');
  await expect(show.getByTestId('heat-show-setup')).toBeVisible();
  await expect(show.getByTestId('heat-show-scope')).toHaveValue('g:6');
  await expect(show.getByTestId('heat-show-summary')).toContainText('2 個項目、12 格，每組 4 道');
  await expect(show.getByTestId('heat-show-summary')).toContainText('已經有 1 格');
  await show.getByTestId('heat-show-order-item').click();
  await show.getByTestId('heat-show-sound-pref').uncheck();

  await show.getByTestId('heat-show-start').click();
  await page.getByRole('button', { name: '開始抽籤' }).last().click();
  await expect(show.getByTestId('heat-show-stage')).toBeVisible();
  await expect(show.getByTestId('heat-show-progress')).toHaveText('第 1 / 2 項');

  // 揭曉第一項：六男 60M，6 人分 2 組，名字遮名
  await show.getByTestId('heat-show-next').click();
  const section = show.getByTestId('heat-show-section');
  await expect(section).toHaveAttribute('data-rolling', 'false', { timeout: 10_000 });
  await expect(section).toHaveAttribute('data-block', '6-60M-男');
  await expect(section.getByTestId('heat-show-cell')).toHaveCount(6);
  await expect(section).toContainText('王○');
  await expect(section).not.toContainText('王男0一');

  await show.getByTestId('heat-show-skip').click();
  await expect(show.getByTestId('heat-show-done')).toBeVisible();
  await expect(show.getByTestId('heat-show-summary-card')).toHaveCount(2);

  // 雲端已存：12 格都有組道，舊的 2-4 被換掉
  const read = async (headers?: Record<string, string>) =>
    ((await (await page.request.get(`/api/projects/${PROJECT_ID}/draws`, { headers })).json()) as { codes: Record<string, string> }).codes;
  const codes = () => read(auth);
  const saved = await codes();
  expect(Object.keys(saved).filter((id) => id.startsWith('6'))).toHaveLength(12);

  // 還沒公布：導師（沒登入）讀不到；按「公布給導師」後讀得到
  await expect(show.getByTestId('heat-show-publish-status')).toContainText('六年級還沒公布');
  expect(Object.keys(await read())).toHaveLength(0);
  await show.getByTestId('heat-show-publish').click();
  await page.getByRole('button', { name: '公布', exact: true }).last().click();
  await expect(show.getByTestId('heat-show-publish-status')).toContainText('已公布');
  await expect(show.getByTestId('heat-show-publish')).toHaveCount(0);
  expect(Object.keys(await read()).filter((id) => id.startsWith('6'))).toHaveLength(12);

  // 公布後鎖住：重抽先問要不要解除鎖定，按「不要改」什麼都不變
  const afterPublish = await codes();
  await show.getByTestId('heat-show-redraw').click();
  await expect(page.getByRole('dialog')).toContainText('已經公布、鎖定中');
  await page.getByRole('button', { name: '不要改', exact: true }).click();
  await expect(page.getByRole('dialog')).toHaveCount(0);
  expect(await codes()).toEqual(afterPublish);

  // 還原抽籤前：回到只有舊的那一格
  await show.getByTestId('heat-show-restore').click();
  await page.getByRole('button', { name: '還原' }).last().click();
  await expect(show.getByTestId('heat-show-setup')).toBeVisible();
  await expect.poll(async () => Object.entries(await codes()).filter(([id]) => id.startsWith('6'))).toEqual([['601-60M-男-1', '2-4']]);
});
