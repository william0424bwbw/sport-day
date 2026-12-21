import { expect, test, type Page } from '@playwright/test';
import { ADMIN_TOKEN, fixture, openAdmin, PROJECT_ID, seedProject } from './helpers';

// 抽籤分組（管理者）：照紙本輸入「組-道」→ 自動檢查 → 儲存 → 年級賽程選班級後，選手旁邊出現第幾組第幾道。姓名都是假的。

const auth = { Authorization: `Bearer ${ADMIN_TOKEN}`, 'Content-Type': 'application/json' };
const entry = (classCode: string, item: string, gender: '男' | '女', slot: number, name: string) => ({
  id: `${classCode}-${item}-${gender}-${slot}`, classCode, grade: 6, item, gender, slot, reserve: false, seat: null, name,
});

test.beforeEach(async ({ page }) => {
  const data = fixture();
  data.events.push(
    { id: 'ev-60', dateId: 'd1', venueIds: ['A'], startMin: 480, endMin: 510, title: '六年級 60M 預賽', audienceIds: ['六年級'] },
    { id: 'ev-relay', dateId: 'd1', venueIds: ['A'], startMin: 540, endMin: 570, title: '六年級女子組 4×100接力', audienceIds: ['六年級'] },
    { id: 'ev-big', dateId: 'd1', venueIds: ['A'], startMin: 600, endMin: 630, title: '六年級 大隊接力', audienceIds: ['六年級'] },
  );
  await seedProject(page, { ...data, settings: { classCounts: { 6: 3 } } });
  // 名單：清掉其他測試留下的班，再放這次的
  const left = (await (await page.request.get(`/api/projects/${PROJECT_ID}/roster`)).json()) as { entries: { classCode: string }[] };
  const res = await page.request.put(`/api/projects/${PROJECT_ID}/roster`, {
    headers: auth,
    data: {
      classes: [...new Set(['601', '602', '603', ...left.entries.map((e) => e.classCode)])],
      entries: [
        entry('601', '60M', '男', 1, '王跑一'),
        entry('602', '60M', '男', 1, '李跑二'),
        ...[1, 2, 3, 4].map((n) => entry('601', '4×100接力', '女', n, `陳接${n}`)),
      ],
    },
  });
  expect(res.ok()).toBe(true);
  expect((await page.request.put(`/api/projects/${PROJECT_ID}/draws`, { headers: auth, data: { grade: 6, codes: {} } })).ok()).toBe(true);
  // 每次從「還沒公布」開始（桌機、手機共用同一個專案）
  expect((await page.request.post(`/api/projects/${PROJECT_ID}/draws/publish`, { headers: auth, data: { grade: 6, published: false } })).ok()).toBe(true);
});

async function openDraw(page: Page) {
  const app = await openAdmin(page, 'draw');
  const editor = app.getByTestId('draw-editor');
  await expect(editor).toBeVisible();
  return editor;
}

test('照紙本輸入抽籤結果、檢查重複、儲存後老師看得到道次', async ({ page }, testInfo) => {
  const mobile = testInfo.project.name === 'mobile';
  const editor = await openDraw(page);
  await editor.getByRole('button', { name: '六年級', exact: true }).click();

  // 依名單列出：60M 男女各一塊（一班兩格，旁邊寫姓名）、4×100 接力男女、大隊接力
  const blocks = editor.getByTestId('draw-block');
  await expect(blocks.first().getByRole('heading')).toHaveText('六男 60M');
  const nameOf = (id: string) => editor.getByTestId('draw-row').filter({ has: page.getByTestId(id) }).getByTestId('draw-name');
  await expect(nameOf('draw-601-60M-男-1')).toHaveText('王跑一');
  await expect(nameOf('draw-602-60M-男-1')).toHaveText('李跑二');
  await expect(nameOf('draw-601-60M-男-2')).toHaveText('第 2 位'); // 名單上沒有這一位
  await expect(editor.getByRole('region', { name: '六年級 大隊接力' })).toBeVisible();
  await expect(editor.getByTestId('draw-status')).toContainText('還有');

  // 打「15」按 Enter：自動變成 1-5，跳到下一格（同一班的第 2 位）
  const cell601 = editor.getByTestId('draw-601-60M-男-1');
  await cell601.fill('15');
  await cell601.press('Enter');
  await expect(cell601).toHaveValue('1-5');
  await expect(editor.getByTestId('draw-601-60M-男-2')).toBeFocused();

  // 602 也打 1-5：兩格都標紅
  await editor.getByTestId('draw-602-60M-男-1').fill('1-5');
  await expect(editor.getByTestId('draw-status')).toContainText('2 格有問題');
  await expect(cell601).toHaveAttribute('aria-invalid', 'true');
  await editor.getByTestId('draw-602-60M-男-1').fill('2-3');
  await expect(cell601).not.toHaveAttribute('aria-invalid', 'true');

  await editor.getByTestId('draw-601-4×100接力-女-1').fill('1-2');
  await editor.getByTestId('draw-601-大隊接力-全-1').fill('3');
  await editor.getByRole('button', { name: '儲存', exact: true }).click();
  await expect(editor.getByTestId('draw-status')).not.toContainText('還沒儲存');

  // 公布給導師（沒公布，導師看不到組道）
  await expect(editor.getByTestId('draw-publish-status')).toContainText('還沒公布');
  await editor.getByTestId('draw-publish').click();
  await page.getByRole('button', { name: '公布', exact: true }).last().click();
  await expect(editor.getByTestId('draw-publish-status')).toContainText('已公布');
  await expect(editor.getByTestId('draw-publish')).toHaveText('取消公布');

  // 公布後鎖住：不能改、不能儲存、不能開一鍵抽籤；解除鎖定要再確認一次（按「不要改」維持鎖住）
  await expect(editor.getByTestId('draw-locked')).toBeVisible();
  await expect(cell601).toBeDisabled();
  await expect(editor.getByTestId('draw-open-show')).toBeDisabled();
  await editor.getByTestId('draw-unlock').click();
  await page.getByRole('button', { name: '不要改', exact: true }).click();
  await expect(editor.getByTestId('draw-locked')).toBeVisible();
  await editor.getByTestId('draw-unlock').click();
  await page.getByRole('button', { name: '解除鎖定', exact: true }).last().click();
  await expect(editor.getByTestId('draw-locked')).toHaveCount(0);
  await expect(cell601).toBeEnabled();
  await expect(editor.getByTestId('draw-open-show')).toBeEnabled();

  // 列印：空白表與填入結果
  await editor.getByRole('radio', { name: '列印抽籤表' }).click();
  const preview = editor.getByTestId('draw-preview');
  await expect(preview).toContainText('六年級 徑賽抽籤分組表');
  await expect(preview).not.toContainText('2-3');
  // 空白表也印姓名（管理者用，全名）
  const sheetRow601 = preview.getByTestId('draw-sheet-block').filter({ hasText: '六男 60M' }).getByTestId('draw-sheet-row').first();
  await expect(sheetRow601).toHaveText('601王跑一');
  await editor.getByRole('radio', { name: '填入抽籤結果' }).click();
  await expect(preview).toContainText('2-3');
  await expect(sheetRow601).toHaveText('601王跑一1-5');

  // 老師：年級賽程選 601，名字旁邊出現道次
  if (mobile) await page.goto('/grade?role=teacher');
  else {
    await page.goto('/?role=teacher');
    await page.getByTestId('view-grade').click();
  }
  await page.getByTestId('grade-audiences').selectOption('六年級');
  await page.getByTestId('grade-classes').selectOption('601');
  const row = (title: RegExp) => page.getByTestId('grade-row').filter({ hasText: title });
  await expect(row(/60M 預賽/).getByTestId('event-roster')).toContainText('王○一'); // 名單預設遮名
  await expect(row(/60M 預賽/).getByTestId('draw-badge')).toHaveText('第1組第5道');
  await expect(row(/4×100接力/).getByTestId('draw-badge')).toHaveText(['第1組第2道']); // 整隊一個
  await expect(row(/大隊接力/).getByTestId('event-roster')).toContainText('本班');
  await expect(row(/大隊接力/).getByTestId('draw-badge')).toHaveText('第3道');

  // 賽程細節直接列組別道次（不用再上傳道次表的照片）
  await row(/60M 預賽/).first().click();
  const list = page.getByTestId('event-draw-list');
  await expect(list).toBeVisible();
  await expect(list.getByTestId('event-draw-row').filter({ hasText: '601' }).first()).toContainText('1-5');
  await expect(list).toContainText('王○一');
});

test('大隊接力：抽籤分組輸入棒子／號碼衣顏色和每班人數，檢錄名單、老師畫面看得到', async ({ page }, testInfo) => {
  test.setTimeout(90_000); // 輸入、檢錄預覽、老師畫面三段，比一般測試長
  const mobile = testInfo.project.name === 'mobile';
  const editor = await openDraw(page);
  await editor.getByRole('button', { name: '六年級', exact: true }).click();
  const block = editor.getByRole('region', { name: '六年級 大隊接力' });
  await block.getByTestId('bigrelay-count').fill('16');
  // Enter 依序跳：組道 → 棒子 → 號碼衣 → 下一班組道
  const code = block.getByTestId('draw-601-大隊接力-全-1');
  await code.fill('1-3');
  await code.press('Enter');
  await expect(block.getByTestId('bigrelay-baton-601')).toBeFocused();
  await block.getByTestId('bigrelay-baton-601').fill('紅');
  await block.getByTestId('bigrelay-baton-601').press('Enter');
  await expect(block.getByTestId('bigrelay-bib-601')).toBeFocused();
  await block.getByTestId('bigrelay-bib-601').fill('黃');
  await block.getByTestId('bigrelay-bib-601').press('Enter');
  await expect(block.getByTestId('draw-602-大隊接力-全-1')).toBeFocused();
  await expect(editor.getByTestId('draw-status')).toContainText('還沒儲存');
  await editor.getByRole('button', { name: '儲存', exact: true }).click();
  await expect(editor.getByTestId('draw-status')).not.toContainText('還沒儲存');
  // 存進專案設定
  await expect
    .poll(async () => ((await (await page.request.get(`/api/projects/${PROJECT_ID}`)).json()) as { settings?: { bigRelay?: unknown } }).settings?.bigRelay, {
      timeout: 10_000,
    })
    .toEqual({ '6': { count: 16, colors: { '601': { baton: '紅', bib: '黃' } } } });
  // 只改顏色也能儲存
  await block.getByTestId('bigrelay-baton-602').fill('藍');
  await expect(editor.getByTestId('draw-status')).toContainText('還沒儲存');
  await editor.getByRole('button', { name: '儲存', exact: true }).click();
  await expect(editor.getByTestId('draw-status')).not.toContainText('還沒儲存');

  // 抽籤表（填入結果）多「棒子｜號碼衣」欄
  await editor.getByRole('radio', { name: '列印抽籤表' }).click();
  await editor.getByRole('radio', { name: '填入抽籤結果' }).click();
  const sheetBlock = editor.getByTestId('draw-preview').getByTestId('draw-sheet-block').filter({ hasText: '大隊接力' });
  await expect(sheetBlock).toContainText('每班 16 人');
  await expect(sheetBlock.getByRole('row').filter({ hasText: '601' })).toHaveText(/6011-3紅黃/);

  // 檢錄名單：大隊接力組-道、顏色、應到／實到，沒有姓名
  if (mobile) {
    await page.goto('/settings?role=admin');
    await page.getByRole('button', { name: /自訂匯出/ }).click();
  } else {
    await page.goto('/?role=admin');
    await page.getByRole('button', { name: '自訂匯出' }).click();
  }
  const panel = page.getByTestId('custom-export');
  await panel.getByTestId('export-competition').getByRole('button', { name: '檢錄名單' }).click();
  const big = panel.getByTestId('export-preview').getByTestId('checkin-sheet').filter({ hasText: '六年級 大隊接力' });
  // 依組道（預設）：一組一張表，每列棒子、號碼衣顏色
  const r601 = big.getByTestId('checkin-heat').locator('[data-class="601"]');
  await expect(r601).toContainText('1-3');
  await expect(r601.getByTestId('checkin-baton')).toHaveText('紅');
  await expect(r601.getByTestId('checkin-bib')).toHaveText('黃');
  await expect(r601.getByTestId('checkin-expected')).toHaveText('16 人');
  // 依班級：一班一格
  await panel.getByTestId('checkin-order').getByRole('radio', { name: /依班級/ }).click();
  const c601 = big.locator('[data-class="601"]');
  await expect(c601.getByTestId('checkin-team-code')).toHaveText('1-3');
  await expect(c601.getByTestId('checkin-baton')).toHaveText('紅');
  await expect(c601.getByTestId('checkin-bib')).toHaveText('黃');
  await expect(c601.getByTestId('checkin-expected')).toHaveText('16 人');
  await expect(c601.getByTestId('checkin-actual')).toBeVisible();
  await expect(c601.getByTestId('checkin-tick')).toHaveText('全班到齊☐');
  await expect(big.locator('[data-class="602"]').getByTestId('checkin-baton')).toHaveText('藍');
  await expect(big.getByTestId('checkin-line')).toHaveCount(0);

  // 老師：年級賽程「本班 第1組第3道・紅棒・黃衣」（先公布）
  expect((await page.request.post(`/api/projects/${PROJECT_ID}/draws/publish`, { headers: auth, data: { grade: 6, published: true } })).ok()).toBe(true);
  if (mobile) await page.goto('/grade?role=teacher');
  else {
    await page.goto('/?role=teacher');
    await page.getByTestId('view-grade').click();
  }
  await page.getByTestId('grade-audiences').selectOption('六年級');
  await page.getByTestId('grade-classes').selectOption('601');
  const line = page.getByTestId('grade-row').filter({ hasText: /大隊接力/ }).getByTestId('event-roster');
  await expect(line).toHaveText('本班第1組第3道・紅棒・黃衣');
});

test('網路慢：抽籤資料還沒讀到就開始輸入，輸入的不會被洗掉，三樣都存得進去', async ({ page }) => {
  // 雲端已經有 602 的大隊接力組道（別人先存的）；讀抽籤資料延遲 3 秒
  expect((await page.request.put(`/api/projects/${PROJECT_ID}/draws`, { headers: auth, data: { grade: 6, codes: { '602-大隊接力-全-1': '1-4' } } })).ok()).toBe(true);
  let release!: () => void;
  const loaded = new Promise<void>((r) => (release = r));
  await page.route(`**/api/projects/${PROJECT_ID}/draws`, async (route) => {
    if (route.request().method() !== 'GET') return route.continue();
    await loaded;
    await route.continue();
  });
  const editor = await openDraw(page);
  await editor.getByRole('button', { name: '六年級', exact: true }).click();
  const block = editor.getByRole('region', { name: '六年級 大隊接力' });
  await block.getByTestId('bigrelay-count').fill('16');
  await block.getByTestId('draw-601-大隊接力-全-1').fill('1-3');
  await block.getByTestId('bigrelay-baton-601').fill('紅');
  // 抽籤資料這時才讀到
  release();
  await expect(block.getByTestId('draw-602-大隊接力-全-1')).toHaveValue('1-4');
  await block.getByTestId('bigrelay-bib-601').fill('黃');
  await expect(block.getByTestId('bigrelay-count')).toHaveValue('16');
  await expect(block.getByTestId('draw-601-大隊接力-全-1')).toHaveValue('1-3');
  await expect(block.getByTestId('bigrelay-baton-601')).toHaveValue('紅');

  await editor.getByRole('button', { name: '儲存', exact: true }).click();
  await expect(editor.getByTestId('draw-status')).not.toContainText('還沒儲存');
  await expect
    .poll(async () => ((await (await page.request.get(`/api/projects/${PROJECT_ID}`)).json()) as { settings?: { bigRelay?: unknown } }).settings?.bigRelay, {
      timeout: 10_000,
    })
    .toEqual({ '6': { count: 16, colors: { '601': { baton: '紅', bib: '黃' } } } });
  const codes = ((await (await page.request.get(`/api/projects/${PROJECT_ID}/draws`, { headers: auth })).json()) as { codes: Record<string, string> }).codes;
  expect(codes['601-大隊接力-全-1']).toBe('1-3');
  expect(codes['602-大隊接力-全-1']).toBe('1-4');
});

test('電腦抽籤：11 班 22 人每組 6 道 → 4 組 6、6、5、5，同一班不同組；人少的組用哪幾道可以設定', async ({ page }) => {
  const classes = Array.from({ length: 11 }, (_, i) => String(601 + i));
  const data = fixture();
  await seedProject(page, { ...data, settings: { classCounts: { 6: 11 }, drawLanes: 6 } });
  const left = (await (await page.request.get(`/api/projects/${PROJECT_ID}/roster`)).json()) as { entries: { classCode: string }[] };
  const res = await page.request.put(`/api/projects/${PROJECT_ID}/roster`, {
    headers: auth,
    data: {
      classes: [...new Set([...classes, ...left.entries.map((e) => e.classCode)])],
      entries: classes.flatMap((c, i) => [entry(c, '60M', '男', 1, `甲生${i + 1}`), entry(c, '60M', '男', 2, `乙生${i + 1}`)]),
    },
  });
  expect(res.ok()).toBe(true);

  const editor = await openDraw(page);
  await editor.getByRole('button', { name: '六年級', exact: true }).click();
  const block = editor.getByRole('region', { name: '六男 60M', exact: true });
  await expect(block.getByTestId('draw-row')).toHaveCount(22);
  await expect(block.getByTestId('draw-name').first()).toHaveText('甲生1');

  await block.getByRole('button', { name: '六男 60M 電腦抽籤' }).click();
  await page.getByRole('button', { name: '抽籤', exact: true }).click();
  await expect(block.getByTestId('draw-601-60M-男-1')).not.toHaveValue('');

  const codes: Record<string, string> = {};
  for (const c of classes) for (const s of [1, 2]) codes[`${c}-${s}`] = await block.getByTestId(`draw-${c}-60M-男-${s}`).inputValue();
  const heats = new Map<string, { cls: string; lane: number }[]>();
  for (const [key, code] of Object.entries(codes)) {
    const [h, l] = code.split('-');
    heats.set(h, [...(heats.get(h) ?? []), { cls: key.slice(0, 3), lane: Number(l) }]);
  }
  expect([...heats.values()].map((m) => m.length).sort()).toEqual([5, 5, 6, 6]);
  for (const m of heats.values()) {
    expect(new Set(m.map((x) => x.cls)).size).toBe(m.length); // 同一組沒有同一班
    const lanes = m.map((x) => x.lane).sort();
    expect(lanes).toEqual(m.length === 6 ? [1, 2, 3, 4, 5, 6] : [1, 2, 3, 4, 5]); // 5 人的組不用第 6 道
  }
  // 名額 1 的人不是都在前兩組
  expect(new Set(classes.map((c) => codes[`${c}-1`].split('-')[0])).size).toBeGreaterThan(2);
  await expect(block).not.toContainText('盡量分開');
  await expect(block).not.toContainText('通常不用');
  await expect(block.locator('[aria-invalid="true"]')).toHaveCount(0);

  // 設定：5 人的組改用 2～6 道 → 原本用第 1 道的格子變黃色提醒
  const usage = editor.getByTestId('draw-lane-usage');
  await usage.locator('summary').click();
  await usage.getByLabel('5 人的組用哪幾道').selectOption({ label: '第 2～6 道' });
  await expect(usage).toContainText('改過 1 項');
  await expect
    .poll(async () => ((await (await page.request.get(`/api/projects/${PROJECT_ID}`)).json()) as { settings?: { drawLaneUsage?: unknown } }).settings?.drawLaneUsage, {
      timeout: 10_000,
    })
    .toEqual({ '5': [2, 3, 4, 5, 6] });
  const lane1In5 = Object.entries(codes).find(([, code]) => code.endsWith('-1') && heats.get(code.split('-')[0])!.length === 5)!;
  const [cls, slot] = lane1In5[0].split('-');
  await expect(block.getByTestId('draw-row').filter({ has: page.getByTestId(`draw-${cls}-60M-男-${slot}`) })).toContainText('通常不用第 1 道');
  // 改回預設
  await usage.getByLabel('5 人的組用哪幾道').selectOption({ label: '第 1～5 道（預設）' });
  await expect(usage).toContainText('用預設');
});

test('大隊接力固定組別：11 班每組 6 道，化妝組 604、605、610 固定第 2 組，電腦抽後都在第 2 組', async ({ page }, testInfo) => {
  test.setTimeout(90_000);
  const classes = Array.from({ length: 11 }, (_, i) => String(601 + i));
  const data = fixture();
  data.events.push({ id: 'ev-big', dateId: 'd1', venueIds: ['A'], startMin: 600, endMin: 630, title: '六年級 大隊接力', audienceIds: ['六年級'] });
  await seedProject(page, { ...data, settings: { classCounts: { 6: 11 }, drawLanes: 6 } });
  const left = (await (await page.request.get(`/api/projects/${PROJECT_ID}/roster`)).json()) as { entries: { classCode: string }[] };
  const res = await page.request.put(`/api/projects/${PROJECT_ID}/roster`, {
    headers: auth,
    data: { classes: [...new Set([...classes, ...left.entries.map((e) => e.classCode)])], entries: [] },
  });
  expect(res.ok()).toBe(true);

  const editor = await openDraw(page);
  await editor.getByRole('button', { name: '六年級', exact: true }).click();
  const block = editor.getByRole('region', { name: '六年級 大隊接力' });
  await expect(block.getByTestId('draw-row')).toHaveCount(11);
  const pins = block.getByTestId('heat-pins');
  await expect(pins).toContainText('全部用抽的');
  await pins.locator('summary').click();
  for (const c of ['604', '605', '610']) {
    await pins.getByTestId(`heat-pin-${c}`).selectOption('2');
    await expect(pins.getByTestId(`heat-pin-${c}`)).toHaveValue('2');
  }
  await expect(pins).toContainText('3 班固定');
  await expect(pins.getByTestId('heat-pins-summary')).toHaveText('第 2 組固定 604、605、610（5 道，2 個位子用抽的）');
  await expect
    .poll(async () => ((await (await page.request.get(`/api/projects/${PROJECT_ID}`)).json()) as { settings?: { drawHeatPins?: unknown } }).settings?.drawHeatPins, {
      timeout: 10_000,
    })
    .toEqual({ '604-大隊接力-全-1': 2, '605-大隊接力-全-1': 2, '610-大隊接力-全-1': 2 });

  await block.getByRole('button', { name: '六年級 大隊接力 電腦抽籤' }).click();
  await page.getByRole('button', { name: '抽籤', exact: true }).click();
  await expect(block.getByTestId('draw-601-大隊接力-全-1')).not.toHaveValue('');
  const codes = Object.fromEntries(await Promise.all(classes.map(async (c) => [c, await block.getByTestId(`draw-${c}-大隊接力-全-1`).inputValue()] as const)));
  for (const c of ['604', '605', '610']) expect(codes[c]).toMatch(/^2-[1-5]$/);
  expect(Object.values(codes).filter((v) => v.startsWith('2-'))).toHaveLength(5);
  expect(Object.values(codes).filter((v) => v.startsWith('1-'))).toHaveLength(6);
  await expect(block.locator('[aria-invalid="true"]')).toHaveCount(0);
  await expect(block).not.toContainText('設定固定第');
  await block.scrollIntoViewIfNeeded();
  await block.screenshot({ path: testInfo.outputPath('heat-pins.png') });

  // 手動把 604 改到別組（第 1 組滿了，改第 3 組免得撞道）：黃色提醒
  await block.getByTestId('draw-604-大隊接力-全-1').fill('3-1');
  await block.getByTestId('draw-604-大隊接力-全-1').blur();
  await expect(block).toContainText('設定固定第 2 組');

  // 改回「抽」：設定清掉
  await pins.getByTestId('heat-pin-604').selectOption('0');
  await pins.getByTestId('heat-pin-605').selectOption('0');
  await pins.getByTestId('heat-pin-610').selectOption('0');
  await expect(pins).toContainText('全部用抽的');
});

test('清空這個年級：公布後鎖住不能清；解除鎖定後清空，組道清掉、取消公布，名單不動', async ({ page }) => {
  expect((await page.request.put(`/api/projects/${PROJECT_ID}/draws`, { headers: auth, data: { grade: 6, codes: { '601-60M-男-1': '1-3', '602-60M-男-1': '2-4' } } })).ok()).toBe(true);
  expect((await page.request.post(`/api/projects/${PROJECT_ID}/draws/publish`, { headers: auth, data: { grade: 6, published: true } })).ok()).toBe(true);
  const editor = await openDraw(page);
  await editor.getByRole('button', { name: '六年級', exact: true }).click();
  await expect(editor.getByTestId('draw-601-60M-男-1')).toHaveValue('1-3');
  await expect(editor.getByTestId('draw-clear')).toBeDisabled();

  await editor.getByTestId('draw-unlock').click();
  await page.getByRole('button', { name: '解除鎖定', exact: true }).last().click();
  await editor.getByTestId('draw-clear').click();
  const dialog = page.getByRole('dialog');
  await expect(dialog).toContainText('2 格');
  await expect(dialog).toContainText('取消公布');
  await dialog.getByRole('button', { name: '清空', exact: true }).click();

  await expect(editor.getByTestId('draw-601-60M-男-1')).toHaveValue('');
  await expect(editor.getByTestId('draw-publish-status')).toContainText('還沒公布');
  await expect(editor.getByTestId('draw-clear')).toBeDisabled();
  const draws = (await (await page.request.get(`/api/projects/${PROJECT_ID}/draws`, { headers: auth })).json()) as { codes: Record<string, string> };
  expect(Object.keys(draws.codes).filter((id) => id.startsWith('6'))).toHaveLength(0);
  const roster = (await (await page.request.get(`/api/projects/${PROJECT_ID}/roster`, { headers: auth })).json()) as { entries: { classCode: string }[] };
  expect(roster.entries.some((e) => e.classCode === '601')).toBe(true);
});

test('清空全部年級：已公布的先問要不要解除鎖定，再確認一次，全部清掉、取消公布', async ({ page }) => {
  expect((await page.request.put(`/api/projects/${PROJECT_ID}/draws`, { headers: auth, data: { grade: 6, codes: { '601-60M-男-1': '1-3' } } })).ok()).toBe(true);
  expect((await page.request.post(`/api/projects/${PROJECT_ID}/draws/publish`, { headers: auth, data: { grade: 6, published: true } })).ok()).toBe(true);
  const editor = await openDraw(page);
  await editor.getByRole('button', { name: '六年級', exact: true }).click();
  await expect(editor.getByTestId('draw-601-60M-男-1')).toHaveValue('1-3');
  await editor.getByTestId('draw-clear-all').click();
  await expect(page.getByRole('dialog')).toContainText('鎖定中');
  await page.getByRole('button', { name: '不要改', exact: true }).click();
  await expect(editor.getByTestId('draw-601-60M-男-1')).toHaveValue('1-3');

  await editor.getByTestId('draw-clear-all').click();
  await page.getByRole('button', { name: '解除鎖定', exact: true }).last().click();
  await page.getByRole('button', { name: '全部清空', exact: true }).click();
  await expect(editor.getByTestId('draw-601-60M-男-1')).toHaveValue('');
  await expect(editor.getByTestId('draw-publish-status')).toContainText('還沒公布');
  const draws = (await (await page.request.get(`/api/projects/${PROJECT_ID}/draws`, { headers: auth })).json()) as { codes: Record<string, string> };
  expect(Object.keys(draws.codes)).toHaveLength(0);
});
