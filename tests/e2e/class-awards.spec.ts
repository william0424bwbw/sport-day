import { expect, test, type Page } from '@playwright/test';
import { ADMIN_TOKEN, fixture, PROJECT_ID, seedProject } from './helpers';

// 導師的年級賽程（選了班級）：
//   - 頒獎梯次底下的本班領獎提醒（只用已公布的決賽成績、遮名；沒公布的寫「還有 N 項成績未公布」；沒得獎寫「本班這梯次沒有得獎」）
//   - 本班沒有晉級的決賽收起來，簡易賽程表也註明
// 姓名都是假的。

const admin = { Authorization: `Bearer ${ADMIN_TOKEN}`, 'Content-Type': 'application/json' };
const api = (path: string) => `/api/projects/${PROJECT_ID}${path}`;

const entry = (classCode: string, item: string, gender: '男' | '女', slot: number, name: string) => ({
  id: `${classCode}-${item}-${gender}-${slot}`, classCode, grade: 6, item, gender, slot, reserve: false, seat: null, name,
});
const RUNNERS = [entry('601', '60M', '男', 1, '王領一'), entry('602', '60M', '男', 1, '陳領二'), entry('603', '60M', '男', 1, '林領三')];
const JUMPERS = [entry('601', '跳遠', '女', 1, '李領四'), entry('602', '跳遠', '女', 1, '黃領五')];
const row = (key: string, classCode: string, mark: string) => ({ key, classCode, heat: null, lane: null, mark, status: '', place: null });

async function clearGrade6(page: Page) {
  const res = (await (await page.request.get(api('/results'), { headers: admin })).json()) as { units: { id: string; status: string }[] };
  for (const u of res.units) {
    if (!u.id.startsWith('6-')) continue;
    const id = encodeURIComponent(u.id);
    if (u.status === 'published') await page.request.post(api(`/results/${id}/publish`), { headers: admin, data: { published: false } });
    await page.request.put(api(`/results/${id}`), { headers: admin, data: { rows: [], qualifyN: null } });
  }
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

const ceremonyRow = (page: Page) => page.getByTestId('grade-row').filter({ hasText: '頒獎（一）' });
const finalRow = (page: Page) => page.getByTestId('grade-row').filter({ hasText: '六年級 60M 決賽' });

test.beforeEach(async ({ page }) => {
  const data = fixture();
  data.events.push(
    { id: 'ev-60h', dateId: 'd1', venueIds: ['A'], startMin: 480, endMin: 510, title: '六年級 60M 預賽', audienceIds: ['六年級'] },
    { id: 'ev-jump', dateId: 'd1', venueIds: ['A'], startMin: 520, endMin: 560, title: '六年級 跳遠', audienceIds: ['六年級'] },
    { id: 'ev-60f', dateId: 'd1', venueIds: ['A'], startMin: 600, endMin: 620, title: '六年級 60M 決賽', audienceIds: ['六年級'] },
    { id: 'ev-award1', dateId: 'd1', venueIds: ['A'], startMin: 700, endMin: 720, title: '頒獎（一）六年級 60M、跳遠', audienceIds: ['六年級'] },
  );
  await seedProject(page, { ...data, settings: { homeView: 'grade', classCounts: { 6: 3 }, rosterNameMode: 'mask' } });
  const left = (await (await page.request.get(api('/roster'))).json()) as { entries: { classCode: string }[] };
  const classes = [...new Set(['601', '602', '603', ...left.entries.map((e) => e.classCode)])];
  expect((await page.request.put(api('/roster'), { headers: admin, data: { classes, entries: [...RUNNERS, ...JUMPERS] } })).ok()).toBe(true);
  await clearGrade6(page);
});

test('頒獎梯次底下提醒本班得獎（只用已公布的決賽）', async ({ page }, testInfo) => {
  const mobile = testInfo.project.name === 'mobile';
  // 60M：預賽取 2 名（601、602 晉級）；決賽 602 第1、601 第2，已公布
  await saveUnit(page, '6-60M-男-heat', [row(RUNNERS[0].id, '601', '8.1'), row(RUNNERS[1].id, '602', '8.0'), row(RUNNERS[2].id, '603', '9.9')], true, 2);
  await saveUnit(page, '6-60M-男-final', [row(RUNNERS[1].id, '602', '7.9'), row(RUNNERS[0].id, '601', '8.0')], true);
  // 跳遠：601 第1，先存草稿（不公布）
  await saveUnit(page, '6-跳遠-女-final', [row(JUMPERS[0].id, '601', '3.50'), row(JUMPERS[1].id, '602', '3.20')], false);

  await openGrade(page, mobile, '601');
  const awards = ceremonyRow(page).getByTestId('class-awards');
  await expect(awards).toContainText('本班得獎');
  await expect(awards.getByTestId('class-award')).toHaveCount(1);
  await expect(awards.getByTestId('class-award')).toHaveText('王○一 60M 男 第2名');
  await expect(awards.getByTestId('class-awards-unpublished')).toContainText('還有 1 項成績未公布');
  await expect(ceremonyRow(page)).not.toContainText('李○四'); // 草稿不洩漏

  // 公布跳遠 → 加上去，未公布的提醒消失
  await saveUnit(page, '6-跳遠-女-final', [row(JUMPERS[0].id, '601', '3.50'), row(JUMPERS[1].id, '602', '3.20')], true);
  await page.reload();
  await expect(ceremonyRow(page).getByTestId('class-award')).toHaveText(['王○一 60M 男 第2名', '李○四 跳遠 女 第1名']);
  await expect(ceremonyRow(page).getByTestId('class-awards-unpublished')).toHaveCount(0);
  await testInfo.attach('class-awards', { body: await page.screenshot({ fullPage: true }), contentType: 'image/png' });

  // 603：預賽沒晉級、沒報跳遠 → 本班這梯次沒有得獎；60M 決賽收起來
  await page.getByTestId('grade-classes').selectOption('603');
  await expect(ceremonyRow(page).getByTestId('class-awards-none')).toHaveText('本班這梯次沒有得獎');
  await expect(finalRow(page)).toHaveCount(0);
  await expect(page.getByTestId('hidden-finals-toggle')).toContainText('本班沒有晉級的決賽');
  await testInfo.attach('hidden-finals', { body: await page.screenshot({ fullPage: true }), contentType: 'image/png' });

  // 簡易賽程表也收起來並註明
  await page.getByRole('button', { name: /簡易賽程表/ }).click();
  const dialog = page.getByRole('dialog');
  await expect(dialog.getByTestId('simple-hidden-finals').first()).toContainText('本班沒有晉級的決賽');
  await expect(dialog.getByTestId('simple-preview')).not.toContainText('六年級 60M 決賽');
  await expect(dialog.getByTestId('simple-preview').getByTestId('class-awards-none')).toHaveText('本班這梯次沒有得獎');
});

test('成績都還沒公布：寫「成績公布後顯示」', async ({ page }, testInfo) => {
  await openGrade(page, testInfo.project.name === 'mobile', '601');
  await expect(ceremonyRow(page).getByTestId('class-awards-pending')).toContainText('還有 2 項未公布');
  // 預賽還沒公布 → 決賽照常顯示
  await expect(finalRow(page)).toHaveCount(1);
});
