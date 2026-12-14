import { expect, test, type Page } from '@playwright/test';
import { ADMIN_TOKEN, fixture, PROJECT_ID, seedProject } from './helpers';

// 導師的年級賽程：決賽項目下面列「本班晉級決賽」的選手和決賽道次。
// 預賽還沒公布 → 「預賽成績公布後顯示」；公布後列晉級者（道次待抽籤）；管理者抽籤／排好決賽道次（草稿）還不顯示，
// 按了「公布決賽道次」才顯示組道；
// 本班沒人晉級 → 整筆決賽收起來（清單最後「已隱藏 N 個…」，點開顯示「本班沒有選手晉級決賽」）。導師讀不到未公布的成績（API 只給 key、組、道）。姓名都是假的。

const admin = { Authorization: `Bearer ${ADMIN_TOKEN}`, 'Content-Type': 'application/json' };
const api = (path: string) => `/api/projects/${PROJECT_ID}${path}`;

const entry = (classCode: string, slot: number, name: string) => ({
  id: `${classCode}-60M-男-${slot}`, classCode, grade: 6, item: '60M', gender: '男', slot, reserve: false, seat: null, name,
});
const RUNNERS = [entry('601', 1, '王晉一'), entry('601', 2, '李晉二'), entry('602', 1, '陳晉三'), entry('603', 1, '林晉四')];
const row = (key: string, classCode: string, mark: string, heat: number | null = null, lane: number | null = null) => ({
  key, classCode, heat, lane, mark, status: '', place: null,
});

async function clearGrade6(page: Page) {
  const res = (await (await page.request.get(api('/results'), { headers: admin })).json()) as { units: { id: string; status: string }[] };
  for (const u of res.units) {
    if (!u.id.startsWith('6-')) continue;
    const id = encodeURIComponent(u.id);
    if (u.status === 'published') await page.request.post(api(`/results/${id}/publish`), { headers: admin, data: { published: false } });
    if (u.id.endsWith('-final')) await page.request.post(api(`/results/${id}/lanes`), { headers: admin, data: { published: false } });
    await page.request.put(api(`/results/${id}`), { headers: admin, data: { rows: [], qualifyN: null } });
  }
}

/** 公布／取消公布決賽道次（管理者） */
async function publishLanes(page: Page, unitId: string, published: boolean) {
  const res = await page.request.post(api(`/results/${encodeURIComponent(unitId)}/lanes`), { headers: admin, data: { published } });
  expect(res.ok()).toBe(true);
}

async function saveUnit(page: Page, unitId: string, rows: ReturnType<typeof row>[], publish: boolean, qualifyN: number | null = null) {
  const id = encodeURIComponent(unitId);
  expect((await page.request.put(api(`/results/${id}`), { headers: admin, data: { rows, qualifyN } })).ok()).toBe(true);
  if (publish) expect((await page.request.post(api(`/results/${id}/publish`), { headers: admin, data: { published: true } })).ok()).toBe(true);
}

async function openGrade(page: Page, mobile: boolean, classCode: string) {
  if (mobile) await page.goto('/grade?role=teacher');
  else {
    await page.goto('/?role=teacher');
    await page.getByTestId('view-grade').click();
  }
  await page.getByTestId('grade-audiences').selectOption('六年級');
  await page.getByTestId('grade-classes').selectOption(classCode);
}

const finalRow = (page: Page) => page.getByTestId('grade-row').filter({ hasText: '六年級 60M 決賽' });

test.beforeEach(async ({ page }) => {
  const data = fixture();
  data.events.push(
    { id: 'ev-60h', dateId: 'd1', venueIds: ['A'], startMin: 480, endMin: 510, title: '六年級 60M 預賽', audienceIds: ['六年級'] },
    { id: 'ev-60f', dateId: 'd1', venueIds: ['A'], startMin: 600, endMin: 620, title: '六年級 60M 決賽', audienceIds: ['六年級'] },
  );
  await seedProject(page, { ...data, settings: { homeView: 'grade', classCounts: { 6: 3 }, rosterNameMode: 'mask' } });
  const left = (await (await page.request.get(api('/roster'))).json()) as { entries: { classCode: string }[] };
  const classes = [...new Set(['601', '602', '603', ...left.entries.map((e) => e.classCode)])];
  expect((await page.request.put(api('/roster'), { headers: admin, data: { classes, entries: RUNNERS } })).ok()).toBe(true);
  await clearGrade6(page);
});

test('預賽公布後列本班晉級者；排了決賽道次才顯示組道', async ({ page }, testInfo) => {
  const mobile = testInfo.project.name === 'mobile';
  // 預賽（取 2 名）：601 王晉一、602 陳晉三晉級；先存草稿、不公布
  const heat = [row(RUNNERS[0].id, '601', '8.1'), row(RUNNERS[1].id, '601', '9.5'), row(RUNNERS[2].id, '602', '8.3'), row(RUNNERS[3].id, '603', '9.0')];
  await saveUnit(page, '6-60M-男-heat', heat, false, 2);

  await openGrade(page, mobile, '601');
  await expect(finalRow(page).getByTestId('event-roster-pending')).toContainText('預賽成績公布後顯示');
  await expect(finalRow(page)).not.toContainText('王○一'); // 草稿不洩漏

  // 公布預賽：列本班晉級者（遮名），道次待排
  await saveUnit(page, '6-60M-男-heat', heat, true, 2);
  await page.reload();
  const list = finalRow(page).getByTestId('final-advance');
  await expect(list).toContainText('本班晉級決賽');
  await expect(list.getByTestId('final-advance-person')).toHaveCount(1);
  await expect(list).toContainText('王○一');
  await expect(list).not.toContainText('李○二');
  await expect(list.getByTestId('final-lane-pending')).toHaveText('道次待抽籤');

  // 管理者排好決賽道次（草稿，還沒按「公布決賽道次」）→ 導師還看不到組道
  await saveUnit(page, '6-60M-男-final', [row(RUNNERS[0].id, '601', '', 1, 3), row(RUNNERS[2].id, '602', '', 1, 4)], false);
  await page.reload();
  await expect(finalRow(page).getByTestId('final-advance').getByTestId('final-lane-pending')).toBeVisible();
  await expect(finalRow(page)).not.toContainText('第1組第3道');

  // 管理者按「公布決賽道次」→ 導師看得到組道
  await publishLanes(page, '6-60M-男-final', true);
  await page.reload();
  await expect(finalRow(page).getByTestId('final-advance').getByTestId('draw-badge')).toHaveText('第1組第3道');
  await testInfo.attach('final-advance', { body: await page.screenshot({ fullPage: true }), contentType: 'image/png' });

  // 603 沒人晉級：整筆決賽先收起來，清單最後註明，點開才看得到
  await page.getByTestId('grade-classes').selectOption('603');
  await expect(finalRow(page)).toHaveCount(0);
  const toggle = page.getByTestId('hidden-finals-toggle');
  // 測試資料另有一筆不分年級的「100M + 60M 徑賽決賽」，也會一起收起來
  await expect(toggle).toHaveText(/^已隱藏 \d+ 個本班沒有晉級的決賽（點一下顯示）$/);
  await toggle.click();
  await expect(finalRow(page).getByTestId('final-advance-none')).toHaveText('本班沒有選手晉級決賽');
  await toggle.click();
  await expect(finalRow(page)).toHaveCount(0);
  // 只選年級（整個年級）不隱藏
  await page.getByTestId('grade-classes').selectOption('');
  await expect(finalRow(page)).toHaveCount(1);
  await expect(page.getByTestId('hidden-finals-toggle')).toHaveCount(0);

  // 簡易賽程表也有
  await page.getByTestId('grade-classes').selectOption('601');
  await page.getByRole('button', { name: /簡易賽程表/ }).click();
  await expect(page.getByRole('dialog').getByTestId('final-advance').first()).toContainText('第1組第3道');
});

test('一般人讀成績 API：公布決賽道次後才拿到草稿決賽的 key、組、道', async ({ page }) => {
  const heat = [row(RUNNERS[0].id, '601', '8.1'), row(RUNNERS[2].id, '602', '8.3')];
  await saveUnit(page, '6-60M-男-final', [row(RUNNERS[0].id, '601', '7.99', 1, 3)], false);
  // 預賽還沒公布：道次公布了也不公開
  await saveUnit(page, '6-60M-男-heat', heat, false, 2);
  await publishLanes(page, '6-60M-男-final', true);
  let res = (await (await page.request.get(api('/results'))).json()) as { units: { id: string }[]; finalLanes: Record<string, unknown> };
  expect(res.units.some((u) => u.id.startsWith('6-60M'))).toBe(false);
  expect(res.finalLanes['6-60M-男-final']).toBeUndefined();

  // 預賽公布、道次還沒公布：只有晉級名單（由預賽算），沒有組道
  await publishLanes(page, '6-60M-男-final', false);
  await saveUnit(page, '6-60M-男-heat', heat, true, 2);
  res = (await (await page.request.get(api('/results'))).json()) as typeof res;
  expect(res.units.some((u) => u.id === '6-60M-男-heat')).toBe(true);
  expect(res.finalLanes['6-60M-男-final']).toBeUndefined();

  // 公布決賽道次：只拿到 key、組、道
  await publishLanes(page, '6-60M-男-final', true);
  res = (await (await page.request.get(api('/results'))).json()) as typeof res;
  expect(res.units.some((u) => u.id === '6-60M-男-final')).toBe(false);
  expect(res.finalLanes['6-60M-男-final']).toEqual([{ key: RUNNERS[0].id, heat: 1, lane: 3 }]);
  expect(JSON.stringify(res)).not.toContain('7.99');
});

test('管理者在決賽按「決賽抽籤」：先看結果、可重抽，按「公布決賽道次」後導師才看到', async ({ page, browser }, testInfo) => {
  const mobile = testInfo.project.name === 'mobile';
  // 預賽（取 3 名）並公布：601 王晉一、602 陳晉三、603 林晉四晉級
  const heat = [row(RUNNERS[0].id, '601', '8.1'), row(RUNNERS[1].id, '601', '9.5'), row(RUNNERS[2].id, '602', '8.3'), row(RUNNERS[3].id, '603', '8.6')];
  await saveUnit(page, '6-60M-男-heat', heat, true, 3);

  await page.addInitScript((t) => localStorage.setItem('sport-day:v1:adminToken', t), ADMIN_TOKEN);
  await page.goto(`/admin/record?role=admin&unit=${encodeURIComponent('6-60M-男-final')}`);
  const editor = page.getByTestId('unit-editor');
  const panel = editor.getByTestId('final-lanes-panel');
  await expect(panel).toBeVisible({ timeout: 15_000 });
  await expect(panel.getByTestId('final-lanes-status')).toContainText('還沒公布');
  await expect(editor.getByTestId('result-table').locator('tbody tr')).toHaveCount(3);

  // 預設是依預賽名次排道（已自動排好）；排道方式改成「抽籤」
  await expect(panel.getByTestId('final-rank-auto')).toBeVisible();
  await panel.getByTestId('final-lane-mode-draw').click();
  await expect(panel.getByTestId('final-lane-mode-draw')).toHaveAttribute('aria-checked', 'true');
  await expect(panel.getByTestId('final-draw')).toHaveText('決賽抽籤');

  // 抽籤：三個人都有組道（只有一組 → 只寫道次），還沒儲存
  await panel.getByTestId('final-draw').click();
  await expect(panel.getByTestId('final-draw-result')).toBeVisible();
  for (const r of [RUNNERS[0], RUNNERS[2], RUNNERS[3]]) await expect(editor.getByTestId(`lane-${r.id}`)).toHaveValue(/^[1-5]$/);
  await testInfo.attach('final-draw', { body: await page.screenshot({ fullPage: true }), contentType: 'image/png' });

  // 重抽（剛抽完、還沒儲存，不用確認）
  await panel.getByTestId('final-draw').click();
  await expect(panel.getByTestId('final-draw-result')).toBeVisible();

  // 還沒公布：導師的 API 看不到組道
  let res = (await (await page.request.get(api('/results'))).json()) as { finalLanes: Record<string, { key: string; lane: number }[]> };
  expect(res.finalLanes['6-60M-男-final']).toBeUndefined();

  // 公布決賽道次（先儲存再公布）
  await panel.getByTestId('final-lanes-publish').click();
  await page.locator('[data-confirm-ok]').click();
  await expect(panel.getByTestId('final-lanes-status')).toContainText('已公布');
  await expect(panel.getByTestId('final-lanes-unpublish')).toBeVisible();
  res = (await (await page.request.get(api('/results'))).json()) as typeof res;
  expect(res.finalLanes['6-60M-男-final']).toHaveLength(3);
  const lane601 = res.finalLanes['6-60M-男-final'].find((l) => l.key === RUNNERS[0].id)!.lane;

  // 導師的年級賽程顯示組道
  // 導師用另一個瀏覽器（沒有管理者密碼）
  const teacher = await (await browser.newContext()).newPage();
  await openGrade(teacher, mobile, '601');
  await expect(finalRow(teacher).getByTestId('final-advance').getByTestId('draw-badge')).toHaveText(`第${lane601}道`);
  await testInfo.attach('final-lanes-teacher', { body: await teacher.screenshot({ fullPage: true }), contentType: 'image/png' });

  // 取消公布道次 → 導師看不到（推送後自動刷新）
  await panel.getByTestId('final-lanes-unpublish').click();
  await page.locator('[data-confirm-ok]').click();
  await expect(panel.getByTestId('final-lanes-status')).toContainText('還沒公布');
  await expect(finalRow(teacher).getByTestId('final-advance').getByTestId('final-lane-pending')).toBeVisible({ timeout: 15_000 });

  // 有決賽成績後不能再抽
  const saved = (await (await page.request.get(api('/results'), { headers: admin })).json()) as { units: { id: string; rows: ReturnType<typeof row>[] }[] };
  const finalRows = saved.units.find((u) => u.id === '6-60M-男-final')!.rows.map((r, i) => (i === 0 ? { ...r, mark: '8.0' } : r));
  await saveUnit(page, '6-60M-男-final', finalRows, false);
  await page.reload();
  await expect(panel.getByTestId('final-draw')).toBeDisabled();
  await expect(panel.getByTestId('final-draw-blocked')).toContainText('已經有決賽成績');
});

test('決賽依預賽名次排道（預設）：自動排好 → 改規則 → 公布 → 手動改了可以重新排', async ({ page }, testInfo) => {
  // 預賽（取 3 名）並公布：王晉一 8.1（第 1）、陳晉三 8.3（第 2）、林晉四 8.6（第 3）晉級
  const heat = [row(RUNNERS[0].id, '601', '8.1'), row(RUNNERS[1].id, '601', '9.5'), row(RUNNERS[2].id, '602', '8.3'), row(RUNNERS[3].id, '603', '8.6')];
  await saveUnit(page, '6-60M-男-heat', heat, true, 3);

  await page.addInitScript((t) => localStorage.setItem('sport-day:v1:adminToken', t), ADMIN_TOKEN);
  await page.goto(`/admin/record?role=admin&unit=${encodeURIComponent('6-60M-男-final')}`);
  const editor = page.getByTestId('unit-editor');
  const panel = editor.getByTestId('final-lanes-panel');
  await expect(panel).toBeVisible({ timeout: 15_000 });
  await expect(panel.getByTestId('final-lane-mode-rank')).toHaveAttribute('aria-checked', 'true');
  await expect(panel.getByTestId('final-draw')).toHaveCount(0);
  await expect(panel.getByTestId('final-rank-help')).toContainText('第1名→3道、第2名→4道、第3名→2道');

  // 還沒存過的決賽名單：自動依預賽名次排好（第 1 名第 3 道、第 2 名第 4 道、第 3 名第 2 道）
  await expect(panel.getByTestId('final-rank-auto')).toBeVisible();
  const lane = (i: number) => editor.getByTestId(`lane-${RUNNERS[i].id}`);
  await expect(lane(0)).toHaveValue('3');
  await expect(lane(2)).toHaveValue('4');
  await expect(lane(3)).toHaveValue('2');

  // 改規則：同一道用兩次不能存；改好後道次跟著重排
  await panel.getByTestId('lane-rule').locator('summary').click();
  await panel.getByTestId('lane-rule-1').selectOption('4');
  await expect(panel.getByTestId('lane-rule-error')).toContainText('每一道只能用一次');
  await expect(panel.getByTestId('lane-rule-save')).toBeDisabled();
  await panel.getByTestId('lane-rule-2').selectOption('3');
  await expect(panel.getByTestId('lane-rule-error')).toHaveCount(0);
  await panel.getByTestId('lane-rule-save').click();
  await expect(panel.getByTestId('final-rank-help')).toContainText('第1名→4道、第2名→3道');
  await expect(lane(0)).toHaveValue('4');
  await expect(lane(2)).toHaveValue('3');
  await testInfo.attach('final-rank-lanes', { body: await page.screenshot({ fullPage: true }), contentType: 'image/png' });

  // 公布決賽道次（先儲存再公布）→ 導師拿到組道
  await panel.getByTestId('final-lanes-publish').click();
  await page.locator('[data-confirm-ok]').click();
  await expect(panel.getByTestId('final-lanes-status')).toContainText('已公布');
  const res = (await (await page.request.get(api('/results'))).json()) as { finalLanes: Record<string, { key: string; heat: number | null; lane: number }[]> };
  expect(res.finalLanes['6-60M-男-final']).toEqual(
    expect.arrayContaining([
      { key: RUNNERS[0].id, heat: null, lane: 4 },
      { key: RUNNERS[2].id, heat: null, lane: 3 },
      { key: RUNNERS[3].id, heat: null, lane: 2 },
    ]),
  );

  // 手動改了道次，可以按「重新依預賽名次排道」排回來（要確認）
  await lane(2).fill('6');
  await lane(2).blur();
  await panel.getByTestId('final-rank-lanes').click();
  await page.locator('[data-confirm-ok]').click();
  await expect(lane(2)).toHaveValue('3');
});
