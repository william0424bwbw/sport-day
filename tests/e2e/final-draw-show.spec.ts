import { expect, test, type Page } from '@playwright/test';
import { ADMIN_TOKEN, fixture, PROJECT_ID, seedProject } from './helpers';

// 決賽抽籤展示（投影用）：/admin/draw-show?unit=6-60M-男-final
// 管理者按「開始抽籤」→ 一位一位揭曉道次（下一位／自動播放／全部揭曉）→ 決賽道次表 → 重抽（要確認）→ 公布決賽道次。
// 抽完自動存成草稿道次；公布前導師（一般人）看不到組道。投影畫面一律遮名。姓名都是假的。

const admin = { Authorization: `Bearer ${ADMIN_TOKEN}`, 'Content-Type': 'application/json' };
const api = (path: string) => `/api/projects/${PROJECT_ID}${path}`;
const FINAL = '6-60M-男-final';
const SHOW = `/admin/draw-show?unit=${encodeURIComponent(FINAL)}`;

const entry = (classCode: string, slot: number, name: string) => ({
  id: `${classCode}-60M-男-${slot}`, classCode, grade: 6, item: '60M', gender: '男', slot, reserve: false, seat: null, name,
});
const RUNNERS = [entry('601', 1, '王展一'), entry('601', 2, '李展二'), entry('602', 1, '陳展三'), entry('603', 1, '林展四')];
const row = (key: string, classCode: string, mark: string) => ({ key, classCode, heat: null, lane: null, mark, status: '', place: null });

test.beforeEach(async ({ page }) => {
  const data = fixture();
  data.events.push(
    { id: 'ev-60h', dateId: 'd1', venueIds: ['A'], startMin: 480, endMin: 510, title: '六年級 60M 預賽', audienceIds: ['六年級'] },
    { id: 'ev-60f', dateId: 'd1', venueIds: ['A'], startMin: 600, endMin: 620, title: '六年級 60M 決賽', audienceIds: ['六年級'] },
  );
  // 決賽排道方式選「抽籤」（預設是依預賽名次排道，抽籤展示的按鈕只在抽籤時出現）
  await seedProject(page, { ...data, settings: { classCounts: { 6: 3 }, rosterNameMode: 'mask', finalLaneRule: { mode: 'draw' } } });
  const left = (await (await page.request.get(api('/roster'))).json()) as { entries: { classCode: string }[] };
  const classes = [...new Set(['601', '602', '603', ...left.entries.map((e) => e.classCode)])];
  expect((await page.request.put(api('/roster'), { headers: admin, data: { classes, entries: RUNNERS } })).ok()).toBe(true);
  // 六年級成績清空（含決賽道次的公布狀態）
  const res = (await (await page.request.get(api('/results'), { headers: admin })).json()) as { units: { id: string; status: string }[] };
  for (const u of res.units) {
    if (!u.id.startsWith('6-')) continue;
    const id = encodeURIComponent(u.id);
    if (u.status === 'published') await page.request.post(api(`/results/${id}/publish`), { headers: admin, data: { published: false } });
    if (u.id.endsWith('-final')) await page.request.post(api(`/results/${id}/lanes`), { headers: admin, data: { published: false } });
    await page.request.put(api(`/results/${id}`), { headers: admin, data: { rows: [], qualifyN: null } });
  }
  // 預賽（取 3 名）並公布：601 王展一、602 陳展三、603 林展四晉級
  const heat = [row(RUNNERS[0].id, '601', '8.1'), row(RUNNERS[1].id, '601', '9.5'), row(RUNNERS[2].id, '602', '8.3'), row(RUNNERS[3].id, '603', '8.6')];
  const heatId = encodeURIComponent('6-60M-男-heat');
  expect((await page.request.put(api(`/results/${heatId}`), { headers: admin, data: { rows: heat, qualifyN: 3 } })).ok()).toBe(true);
  expect((await page.request.post(api(`/results/${heatId}/publish`), { headers: admin, data: { published: true } })).ok()).toBe(true);
});

async function openShow(page: Page) {
  await page.addInitScript((t) => localStorage.setItem('sport-day:v1:adminToken', t), ADMIN_TOKEN);
  await page.goto(SHOW);
  await expect(page.getByTestId('draw-show-ready')).toBeVisible({ timeout: 15_000 });
}

const publicLanes = async (page: Page) =>
  ((await (await page.request.get(api('/results'))).json()) as { finalLanes: Record<string, { key: string; heat: number | null; lane: number }[]> })
    .finalLanes[FINAL];

test('抽籤展示：一位一位揭曉 → 道次表 → 重抽 → 公布決賽道次', async ({ page }, testInfo) => {
  await openShow(page);
  const show = page.getByTestId('draw-show');
  await expect(show.getByTestId('draw-show-title')).toContainText('決賽');
  // 晉級名單：遮名、班級完整
  await expect(show.getByTestId('draw-show-finalist')).toHaveCount(3);
  await expect(show).toContainText('王○一');
  await expect(show).not.toContainText('王展一');
  await expect(show).not.toContainText('李○二'); // 沒晉級
  await testInfo.attach('draw-show-ready', { body: await page.screenshot({ fullPage: true }), contentType: 'image/png' });

  // 全螢幕按鈕（瀏覽器不允許時忽略，不會出錯）
  await show.getByTestId('draw-show-fullscreen').click();

  // 開始抽籤：結果先存成草稿道次
  await show.getByTestId('draw-show-start').click();
  await expect(show.getByTestId('draw-show-stage')).toBeVisible();
  const admins = (await (await page.request.get(api('/results'), { headers: admin })).json()) as {
    units: { id: string; rows: { key: string; heat: number | null; lane: number | null }[]; lanesPublishedAt: number | null }[];
  };
  const saved = admins.units.find((u) => u.id === FINAL)!;
  expect(saved.rows).toHaveLength(3);
  expect(saved.rows.every((r) => r.lane !== null && r.lane >= 1 && r.lane <= 5)).toBe(true);
  expect(saved.lanesPublishedAt).toBeNull();
  // 還沒公布：導師看不到組道
  expect(await publicLanes(page)).toBeUndefined();

  // 下一位：數字滾動後停在抽到的道次（第一位 = 預賽第 1 名 王○一）
  await show.getByTestId('draw-show-next').click();
  const card = show.getByTestId('draw-show-card');
  await expect(card).toHaveAttribute('data-rolling', 'false', { timeout: 5_000 });
  await expect(card).toContainText('王○一');
  const lane1 = saved.rows.find((r) => r.key === RUNNERS[0].id)!.lane;
  await expect(card.getByTestId('draw-show-lane')).toHaveText(`第${lane1}道`);
  await expect(show.getByTestId('draw-show-progress')).toHaveText('第 1 / 3 位');
  await testInfo.attach('draw-show-reveal', { body: await page.screenshot({ fullPage: true }), contentType: 'image/png' });

  // 自動播放到最後 → 完整道次表
  await show.getByTestId('draw-show-auto').click();
  const table = show.getByTestId('draw-show-table');
  await expect(table).toBeVisible({ timeout: 15_000 });
  await expect(table.getByTestId('draw-show-row')).toHaveCount(3);
  await expect(table.locator(`[data-row-key="${RUNNERS[0].id}"]`)).toContainText(`第 ${lane1} 道`);
  await expect(table).toContainText('陳○三');
  await testInfo.attach('draw-show-table', { body: await page.screenshot({ fullPage: true }), contentType: 'image/png' });

  // 重抽要確認；取消就不變
  await show.getByTestId('draw-show-redraw').click();
  await page.getByRole('button', { name: '取消', exact: true }).click();
  await expect(table).toBeVisible();
  await show.getByTestId('draw-show-redraw').click();
  await page.locator('[data-confirm-ok]').click();
  await expect(show.getByTestId('draw-show-stage')).toBeVisible();
  await show.getByTestId('draw-show-skip').click();
  await expect(show.getByTestId('draw-show-table').getByTestId('draw-show-row')).toHaveCount(3);

  // 公布決賽道次 → 導師看得到
  await show.getByTestId('draw-show-publish').click();
  await page.locator('[data-confirm-ok]').click();
  await expect(show.getByTestId('draw-show-status')).toContainText('已公布');
  await expect(show.getByTestId('draw-show-unpublish')).toBeVisible();
  expect(await publicLanes(page)).toHaveLength(3);
});

test('抽籤展示：減少動態效果時直接淡入（不滾動數字）', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await openShow(page);
  const show = page.getByTestId('draw-show');
  await show.getByTestId('draw-show-start').click();
  await show.getByTestId('draw-show-next').click();
  // 不經過滾動，馬上顯示
  await expect(show.getByTestId('draw-show-card')).toHaveAttribute('data-rolling', 'false');
  await expect(show.getByTestId('draw-show-lane')).toHaveText(/^第[1-5]道$/);
});

test('從決賽編輯畫面進入抽籤展示；沒有管理者密碼不能抽', async ({ page, browser }) => {
  await page.addInitScript((t) => localStorage.setItem('sport-day:v1:adminToken', t), ADMIN_TOKEN);
  await page.goto(`/admin/record?role=admin&unit=${encodeURIComponent(FINAL)}`);
  await page.getByTestId('final-lanes-panel').getByTestId('final-draw-show').click();
  await expect(page).toHaveURL(/\/admin\/draw-show\?unit=/);
  await expect(page.getByTestId('draw-show-start')).toBeVisible({ timeout: 15_000 });
  await page.getByTestId('draw-show-back').click();
  await expect(page.getByTestId('unit-editor')).toBeVisible({ timeout: 15_000 });

  // 另一個瀏覽器（沒有管理者密碼）
  const other = await (await browser.newContext()).newPage();
  await other.goto(SHOW);
  await expect(other.getByTestId('draw-show-need-admin')).toBeVisible({ timeout: 15_000 });
  await expect(other.getByTestId('draw-show-start')).toHaveCount(0);
});

test('已經有決賽成績：不能再抽，只顯示目前的道次表', async ({ page }) => {
  const id = encodeURIComponent(FINAL);
  const rows = [
    { ...row(RUNNERS[0].id, '601', '7.9'), lane: 2 },
    { ...row(RUNNERS[2].id, '602', ''), lane: 3 },
    { ...row(RUNNERS[3].id, '603', ''), lane: 4 },
  ];
  expect((await page.request.put(api(`/results/${id}`), { headers: admin, data: { rows } })).ok()).toBe(true);
  await openShow(page);
  await expect(page.getByTestId('draw-show-blocked')).toContainText('已經有決賽成績');
  await expect(page.getByTestId('draw-show-start')).toHaveCount(0);
  await expect(page.getByTestId('draw-show-table').getByTestId('draw-show-row')).toHaveCount(3);
});
