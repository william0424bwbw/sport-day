import { expect, test, type Page } from '@playwright/test';
import { ADMIN_TOKEN, fixture, openAsAdmin, PROJECT_ID, readProject, seedProject } from './helpers';

// 成績公告與總錦標（年級畫面的「成績」「總錦標」）：導師（沒有管理者密碼）只看到已公布的成績、名字是遮過的；
// 選班級標出本班、只看本班；總錦標只算已公布的決賽，同分比金牌；?view=champion 直接打開；公告連到成績公告。
// 姓名都是假的。桌機與手機都執行。

const admin = { Authorization: `Bearer ${ADMIN_TOKEN}`, 'Content-Type': 'application/json' };
const api = (path: string) => `/api/projects/${PROJECT_ID}${path}`;

const entry = (classCode: string, item: string, gender: '男' | '女', slot: number, name: string) => ({
  id: `${classCode}-${item}-${gender}-${slot}`, classCode, grade: 6, item, gender, slot, reserve: false, seat: null, name,
});
const RUNNERS = [
  entry('601', '60M', '男', 1, '王公一'),
  entry('602', '60M', '男', 1, '李公二'),
  entry('603', '60M', '男', 1, '陳公三'),
  entry('604', '60M', '男', 1, '林公四'),
  entry('605', '60M', '男', 1, '張公五'),
  entry('601', '60M', '男', 2, '黃公六'),
];
const RELAY = ['601', '602', '603', '604'].flatMap((c) => [1, 2, 3, 4].map((s) => entry(c, '4×100接力', '女', s, `${c}接${s}`)));
const JUMP = [entry('601', '跳遠', '女', 1, '吳跳一'), entry('602', '跳遠', '女', 1, '周跳二')];

const row = (key: string, classCode: string, mark: string) => ({ key, classCode, heat: null, lane: null, mark, status: '', place: null });
const PNG = 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==';

/** 六年級的所有成績：取消公布、清空、刪照片（其他測試留下的也清掉，總錦標才算得準） */
async function clearGrade6(page: Page) {
  const res = (await (await page.request.get(api('/results'), { headers: admin })).json()) as {
    units: { id: string; status: string; photos: { id: string }[] }[];
  };
  for (const u of res.units) {
    if (!u.id.startsWith('6-')) continue;
    const id = encodeURIComponent(u.id);
    if (u.status === 'published') await page.request.post(api(`/results/${id}/publish`), { headers: admin, data: { published: false } });
    await page.request.put(api(`/results/${id}`), { headers: admin, data: { rows: [], qualifyN: null } });
    for (const p of u.photos) await page.request.delete(api(`/photos/${p.id}`), { headers: admin });
  }
}

async function saveUnit(page: Page, unitId: string, rows: ReturnType<typeof row>[], publish: boolean, qualifyN: number | null = null) {
  const id = encodeURIComponent(unitId);
  expect((await page.request.put(api(`/results/${id}`), { headers: admin, data: { rows, qualifyN } })).ok()).toBe(true);
  if (publish) expect((await page.request.post(api(`/results/${id}/publish`), { headers: admin, data: { published: true } })).ok()).toBe(true);
}

test.beforeEach(async ({ page }) => {
  const data = fixture();
  data.events.push(
    { id: 'ev-60h', dateId: 'd1', venueIds: ['A'], startMin: 480, endMin: 510, title: '六年級 60M 預賽', audienceIds: ['六年級'] },
    { id: 'ev-60f', dateId: 'd1', venueIds: ['A'], startMin: 600, endMin: 620, title: '六年級 60M 決賽', audienceIds: ['六年級'] },
  );
  await seedProject(page, { ...data, settings: { classCounts: { 6: 5 }, rosterNameMode: 'mask' } });
  const left = (await (await page.request.get(api('/roster'))).json()) as { entries: { classCode: string }[] };
  const classes = [...new Set(['601', '602', '603', '604', '605', ...left.entries.map((e) => e.classCode)])];
  expect((await page.request.put(api('/roster'), { headers: admin, data: { classes, entries: [...RUNNERS, ...RELAY, ...JUMP] } })).ok()).toBe(true);
  await clearGrade6(page);

  // 60M 預賽（取 4 名晉級）
  await saveUnit(
    page,
    '6-60M-男-heat',
    [row(RUNNERS[0].id, '601', '8.2'), row(RUNNERS[1].id, '602', '8.4'), row(RUNNERS[2].id, '603', '8.5'), row(RUNNERS[3].id, '604', '8.6'), row(RUNNERS[4].id, '605', '8.9'), row(RUNNERS[5].id, '601', '9.0')],
    true,
    4,
  );
  // 60M 決賽（個人 7、5、4、3…）：601 第 1、602 第 2、603 第 3、604 第 4
  await saveUnit(page, '6-60M-男-final', [row(RUNNERS[0].id, '601', '8.1'), row(RUNNERS[1].id, '602', '8.3'), row(RUNNERS[2].id, '603', '8.4'), row(RUNNERS[3].id, '604', '8.6')], true);
  // 4×100 接力決賽（團體 10、6、4、2）：603 第 1、604 第 2、602 第 3、601 第 4
  await saveUnit(
    page,
    '6-4×100接力-女-final',
    [row('603-4×100接力-女', '603', '58.1'), row('604-4×100接力-女', '604', '59.0'), row('602-4×100接力-女', '602', '60.2'), row('601-4×100接力-女', '601', '61.0')],
    true,
  );
  // 跳遠：輸入了但沒公布 → 不顯示、不計分
  await saveUnit(page, '6-跳遠-女-final', [row(JUMP[0].id, '601', '3.50'), row(JUMP[1].id, '602', '3.20')], false);
  // 60M 決賽的蓋章紙本照片
  const photo = await page.request.post(api(`/results/${encodeURIComponent('6-60M-男-final')}/photos`), {
    headers: { Authorization: `Bearer ${ADMIN_TOKEN}`, 'Content-Type': 'image/png' },
    data: Buffer.from(PNG, 'base64'),
  });
  expect(photo.ok()).toBe(true);
});

test.afterEach(async ({ page }) => {
  await clearGrade6(page);
});

async function openGrade(page: Page, mobile: boolean, query = '') {
  await page.goto(`/?role=teacher${query}`);
  if (mobile) await page.getByRole('navigation', { name: '主選單' }).getByRole('link', { name: '年級' }).click();
  else await page.getByTestId('view-grade').click();
  const view = page.getByTestId('grade-schedule');
  await expect(view).toBeVisible({ timeout: 15_000 });
  return view;
}

const mode = (page: Page, label: string) => page.getByTestId('grade-modes').getByRole('radio', { name: label, exact: true });

test('成績：只看到已公布的，依比賽日分組；決賽名次、預賽晉級、遮名；本班標示與只看本班', async ({ page }, testInfo) => {
  test.setTimeout(90_000);
  const view = await openGrade(page, testInfo.project.name === 'mobile');
  await view.getByTestId('grade-audiences').selectOption('六年級');
  await mode(page, '成績').click();
  await expect(view).toHaveAttribute('data-mode', 'results');

  const board = view.getByTestId('results-board');
  const cards = board.getByTestId('board-unit');
  await expect(cards).toHaveCount(3);
  await expect(board.locator('[data-unit-id="6-跳遠-女-final"]')).toHaveCount(0);
  // 依比賽日分組：12/14 預賽（08:00）、決賽（10:00）；接力對不到賽程 → 最後「其他」
  const dayGroups = board.getByTestId('board-day');
  await expect(dayGroups.getByTestId('board-day-label')).toHaveText(['12/14 (一) 立定跳遠', '其他']);
  expect(await cards.evaluateAll((els) => els.map((e) => e.getAttribute('data-unit-id')))).toEqual([
    '6-60M-男-heat', '6-60M-男-final', '6-4×100接力-女-final',
  ]);
  // 最後公布的（接力）標「最新公布」，但不影響順序
  await expect(board.getByTestId('newest-badge')).toHaveCount(1);
  await expect(board.locator('[data-unit-id="6-4×100接力-女-final"]').getByTestId('newest-badge')).toBeVisible();

  // 決賽：名次、遮過的名字、大會認證照片
  const final = board.locator('[data-unit-id="6-60M-男-final"]');
  await expect(final.getByTestId('board-unit-title')).toHaveText('六男 60M 決賽');
  await expect(final.getByTestId('certified-badge')).toHaveText('大會認證');
  await expect(final.getByTestId('photo-thumb').locator('img')).toBeVisible();
  // 上段 4 名＋下段「全部選手」4 人（依成績記錄表順序）
  const rows = final.getByTestId('board-row');
  await expect(rows).toHaveCount(8);
  await expect(final.getByTestId('board-rest')).toContainText('全部選手');
  await expect(rows.first()).toContainText('601');
  await expect(rows.first()).toContainText('王○一');
  await expect(rows.first()).not.toContainText('王公一');
  await expect(rows.first().getByTestId('board-mark')).toHaveText('8.10');

  // 接力：班級＋隊員
  const relay = board.locator('[data-unit-id="6-4×100接力-女-final"]');
  await expect(relay.getByTestId('board-row').first()).toContainText('603');

  // 預賽：上段晉級的 4 人；下段全部選手 6 人（預設打開，晉級的也標晉級）
  const heat = board.locator('[data-unit-id="6-60M-男-heat"]');
  await expect(heat.getByTestId('qualified-badge')).toHaveCount(8);
  await expect(heat.getByTestId('board-row').filter({ visible: true })).toHaveCount(10);

  // 選 601：本班的列標出來；只看本班
  await view.getByTestId('grade-classes').selectOption('601');
  await expect(final.locator('[data-own]')).toHaveCount(2); // 上段、下段各一列
  await board.getByTestId('only-mine').check();
  await expect(cards).toHaveCount(3);
  await expect(heat.getByTestId('board-row')).toHaveCount(2);
  await expect(relay.getByTestId('board-row')).toHaveCount(1);
  await expect(relay.getByTestId('board-row')).toContainText('601');

  // 切回賽程，原本的年級賽程還在
  await mode(page, '賽程').click();
  await expect(view.getByTestId('grade-day').first()).toBeVisible();
  await expect(view.getByTestId('results-board')).toHaveCount(0);
});

test('總錦標：只算已公布的決賽、全部班級都列、同分比金牌；?view=champion 直接打開', async ({ page }, testInfo) => {
  test.setTimeout(90_000);
  const mobile = testInfo.project.name === 'mobile';
  await page.goto('/?role=teacher&view=champion');
  if (!mobile) await expect(page.getByTestId('desktop-grade')).toBeVisible({ timeout: 15_000 });
  else await expect(page).toHaveURL(/\/grade/, { timeout: 15_000 });
  const view = page.getByTestId('grade-schedule');
  await expect(view).toHaveAttribute('data-mode', 'champion');
  // 參數讀到後從網址拿掉
  await expect(page).not.toHaveURL(/view=/);
  await expect(view.getByTestId('board-pick-grade')).toBeVisible();
  await view.getByTestId('grade-audiences').selectOption('六年級');
  await view.getByTestId('grade-classes').selectOption('602');

  // 管理者把總錦標關起來：導師只看到「大會計算中」；再公布就看得到
  const board = view.getByTestId('champion-board');
  await expect(board.getByTestId('champion-row')).toHaveCount(5);
  await expect(board.getByTestId('champion-hidden')).toHaveCount(0);
  let proj = await readProject(page);
  await seedProject(page, { ...proj, settings: { ...proj.settings, championHidden: true } });
  await page.reload();
  await view.getByTestId('grade-audiences').selectOption('六年級');
  await view.getByTestId('grade-classes').selectOption('602');
  await expect(board.getByTestId('champion-hidden')).toHaveText('大會計算中，閉幕典禮公布');
  await expect(board.getByTestId('champion-row')).toHaveCount(0);
  proj = await readProject(page);
  await seedProject(page, { ...proj, settings: { ...proj.settings, championHidden: false } });
  await page.reload();
  await view.getByTestId('grade-audiences').selectOption('六年級');
  await view.getByTestId('grade-classes').selectOption('602');
  await expect(board.getByTestId('champion-hidden')).toHaveCount(0);

  // 603：4 + 10 = 14；601：7 + 2 = 9（金 1）；602：5 + 4 = 9（銀 1、銅 1）；604：3 + 6 = 9（銀 1）；605：0
  const list = board.getByTestId('champion-row');
  await expect(list).toHaveCount(5);
  await expect(list.nth(0)).toHaveAttribute('data-class', '603');
  await expect(list.nth(1)).toHaveAttribute('data-class', '601');
  await expect(list.nth(2)).toHaveAttribute('data-class', '602');
  await expect(list.nth(3)).toHaveAttribute('data-class', '604');
  await expect(list.nth(4)).toHaveAttribute('data-class', '605');
  expect(await list.evaluateAll((els) => els.map((e) => [e.getAttribute('data-points'), e.getAttribute('data-rank')]))).toEqual([
    ['14', '1'], ['9', '2'], ['9', '3'], ['9', '4'], ['0', '5'],
  ]);
  await expect(list.nth(0).getByTestId('champion-title')).toHaveText('冠軍');
  await expect(list.nth(3).getByTestId('champion-title')).toHaveText('殿軍');
  await expect(list.nth(4).getByTestId('champion-title')).toHaveCount(0);
  await expect(list.nth(1).getByTestId('champion-medals')).toHaveText('金 1・銀 0・銅 0');
  await expect(list.nth(2)).toHaveAttribute('data-own', 'true');
  await expect(board.getByTestId('champion-progress')).toContainText('2 個項目已公布 / 共 3 個');
  await expect(board.getByTestId('champion-note')).toContainText('金牌、銀牌、銅牌');

  // 管理者公布跳遠（前四名 5-3-2-1：601 第 1 +5 = 14，和 603 同分，金牌 2 比 1）→ 按「更新」，601 變第 1
  await saveUnit(page, '6-跳遠-女-final', [row(JUMP[0].id, '601', '3.50'), row(JUMP[1].id, '602', '3.20')], true);
  await board.getByRole('button', { name: '更新' }).click();
  await expect(list.nth(0)).toHaveAttribute('data-class', '601');
  await expect(list.nth(0)).toHaveAttribute('data-points', '14');
  await expect(list.nth(0).getByTestId('champion-move')).toContainText('1');
  await expect(board.getByTestId('champion-progress')).toContainText('3 個項目已公布 / 共 3 個');
});

test('公告連到「成績公告」', async ({ page }, testInfo) => {
  const mobile = testInfo.project.name === 'mobile';
  const now = Date.now();
  const data = fixture();
  await seedProject(page, {
    ...data,
    settings: {
      classCounts: { 6: 5 },
      rosterNameMode: 'mask',
      announcements: [{ id: 'r1', text: '六年級 60M 決賽成績已公布', link: 'results', until: now + 3_600_000, createdAt: now }],
    },
  });
  await page.goto('/?role=teacher');
  const bar = page.getByTestId('announcement-bar');
  await expect(bar).toContainText('六年級 60M 決賽成績已公布', { timeout: 15_000 });
  if (mobile) await bar.getByRole('button', { name: /查看/ }).click();
  else await bar.getByTestId('announcement-item').click({ force: true });
  const view = page.getByTestId('grade-schedule');
  await expect(view).toHaveAttribute('data-mode', 'results');
  await view.getByTestId('grade-audiences').selectOption('六年級');
  await expect(view.getByTestId('board-unit')).toHaveCount(3);
});

test('老師只看得到勾選的名次：設前 3 名 → 上段 3 名；下段全部選手依成績記錄表順序都有成績、只標前 3 名；總錦標照算', async ({ page }, testInfo) => {
  test.setTimeout(90_000);
  const data = fixture();
  data.events.push(
    { id: 'ev-60h', dateId: 'd1', venueIds: ['A'], startMin: 480, endMin: 510, title: '六年級 60M 預賽', audienceIds: ['六年級'] },
    { id: 'ev-60f', dateId: 'd1', venueIds: ['A'], startMin: 600, endMin: 620, title: '六年級 60M 決賽', audienceIds: ['六年級'] },
  );
  await seedProject(page, { ...data, settings: { classCounts: { 6: 5 }, rosterNameMode: 'mask', resultsPublicPlaces: 3 } });

  // 一般人讀 API：每個人的成績都拿得到（導師要看本班孩子的成績）；publicPlaces 告訴畫面要標哪些名次
  type Res = { publicPlaces: number | null; units: { id: string; rows: { classCode: string; mark: string; place: number | null }[] }[] };
  const pub = (await (await page.request.get(api('/results'))).json()) as Res;
  const fourth = pub.units.find((u) => u.id === '6-60M-男-final')!.rows.find((r) => r.classCode === '604')!;
  expect(pub.publicPlaces).toEqual([1, 2, 3]);
  expect(fourth.mark).toBe('8.6');
  const adm = (await (await page.request.get(api('/results'), { headers: admin })).json()) as Res;
  expect(adm.publicPlaces).toBeNull();
  expect(adm.units.find((u) => u.id === '6-60M-男-final')!.rows.find((r) => r.classCode === '604')!.mark).toBe('8.6');

  const view = await openGrade(page, testInfo.project.name === 'mobile');
  await view.getByTestId('grade-audiences').selectOption('六年級');
  await mode(page, '成績').click();
  const board = view.getByTestId('results-board');
  await expect(board.getByTestId('public-places-note')).toContainText('只公布前 3 名');
  const final = board.locator('[data-unit-id="6-60M-男-final"]');
  // 上段：前 3 名
  const rest = final.getByTestId('board-rest');
  // 上段 3 列＋下段全部選手
  await expect(final.getByTestId('board-row')).toHaveCount(3 + (await rest.getByTestId('board-row').count()));
  // 下段：全部選手（打開的），604 有成績 8.60、沒有標名次
  await expect(rest).toContainText('全部選手');
  const r604 = rest.locator('[data-testid="board-row"][data-class="604"]');
  await expect(r604).toContainText('8.60');
  await expect(r604.getByTestId('board-place')).toHaveCount(0);
  // 下段只有前 3 名標名次
  await expect(rest.getByTestId('board-place')).toHaveCount(3);
  // 預賽：上段晉級的 4 人；下段全部選手都有成績
  const heat = board.locator('[data-unit-id="6-60M-男-heat"]');
  await expect(heat.getByTestId('board-rest')).toContainText('全部選手');

  // 總錦標照樣算到第 4 名的分數：603 = 4 + 10 = 14 第 1
  await mode(page, '總錦標').click();
  const list = view.getByTestId('champion-board').getByTestId('champion-row');
  await expect(list.nth(0)).toHaveAttribute('data-class', '603');
  await expect(list.nth(0)).toHaveAttribute('data-points', '14');
  await expect(view.getByTestId('champion-board').locator('[data-class="604"]')).toHaveAttribute('data-points', '9');
});

test('管理者把總錦標關起來、再公布（12/16）', async ({ page }) => {
  await openAsAdmin(page, '/?view=champion');
  const view = page.getByTestId('grade-schedule');
  await view.getByTestId('grade-audiences').selectOption('六年級');
  const gate = view.getByTestId('champion-gate');
  await expect(gate).toContainText('導師現在看得到總錦標');
  await gate.getByTestId('champion-publish').click();
  await page.locator('[data-confirm-ok]').click();
  await expect(gate).toContainText('總錦標關起來了');
  // 管理者自己還看得到排名
  await expect(view.getByTestId('champion-row')).toHaveCount(5);
  await expect.poll(async () => (await readProject(page)).settings?.championHidden, { timeout: 15_000 }).toBe(true);
  await gate.getByTestId('champion-publish').click();
  await page.locator('[data-confirm-ok]').click();
  await expect(gate).toContainText('導師現在看得到總錦標');
  await expect.poll(async () => (await readProject(page)).settings?.championHidden, { timeout: 15_000 }).toBeUndefined();
});
