import { expect, test, type Page } from '@playwright/test';
import { ADMIN_TOKEN, fixture, PROJECT_ID, seedProject } from './helpers';

// 導師的年級賽程：決賽項目下面列「本班晉級決賽」的選手和決賽道次。
// 預賽還沒公布 → 「預賽成績公布後顯示」；公布後列晉級者（道次待排）；管理者排好決賽道次（草稿）→ 顯示組道；
// 本班沒人晉級 → 「本班沒有選手晉級決賽」。導師讀不到未公布的成績（API 只給 key、組、道）。姓名都是假的。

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

const finalRow = (page: Page) => page.getByTestId('grade-row').filter({ hasText: '六年級 60M 決賽' });

test.beforeEach(async ({ page }) => {
  const data = fixture();
  data.events.push(
    { id: 'ev-60h', dateId: 'd1', venueIds: ['A'], startMin: 480, endMin: 510, title: '六年級 60M 預賽', audienceIds: ['六年級'] },
    { id: 'ev-60f', dateId: 'd1', venueIds: ['A'], startMin: 600, endMin: 620, title: '六年級 60M 決賽', audienceIds: ['六年級'] },
  );
  await seedProject(page, { ...data, settings: { classCounts: { 6: 3 }, rosterNameMode: 'mask' } });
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
  await expect(list.getByTestId('final-lane-pending')).toHaveText('道次待排');

  // 管理者排決賽道次（草稿，還沒有決賽成績）→ 導師看得到組道
  await saveUnit(page, '6-60M-男-final', [row(RUNNERS[0].id, '601', '', 1, 3), row(RUNNERS[2].id, '602', '', 1, 4)], false);
  await page.reload();
  await expect(finalRow(page).getByTestId('final-advance').getByTestId('draw-badge')).toHaveText('第1組第3道');
  await testInfo.attach('final-advance', { body: await page.screenshot({ fullPage: true }), contentType: 'image/png' });

  // 603 沒人晉級
  await page.getByTestId('grade-classes').selectOption('603');
  await expect(finalRow(page).getByTestId('final-advance-none')).toHaveText('本班沒有選手晉級決賽');

  // 簡易賽程表也有
  await page.getByTestId('grade-classes').selectOption('601');
  await page.getByRole('button', { name: /簡易賽程表/ }).click();
  await expect(page.getByRole('dialog').getByTestId('final-advance').first()).toContainText('第1組第3道');
});

test('一般人讀成績 API：草稿決賽只拿到 key、組、道', async ({ page }) => {
  const heat = [row(RUNNERS[0].id, '601', '8.1'), row(RUNNERS[2].id, '602', '8.3')];
  await saveUnit(page, '6-60M-男-final', [row(RUNNERS[0].id, '601', '7.99', 1, 3)], false);
  // 預賽還沒公布：不公開
  await saveUnit(page, '6-60M-男-heat', heat, false, 2);
  let res = (await (await page.request.get(api('/results'))).json()) as { units: { id: string }[]; finalLanes: Record<string, unknown> };
  expect(res.units.some((u) => u.id.startsWith('6-60M'))).toBe(false);
  expect(res.finalLanes['6-60M-男-final']).toBeUndefined();

  await saveUnit(page, '6-60M-男-heat', heat, true, 2);
  res = (await (await page.request.get(api('/results'))).json()) as typeof res;
  expect(res.units.some((u) => u.id === '6-60M-男-final')).toBe(false);
  expect(res.finalLanes['6-60M-男-final']).toEqual([{ key: RUNNERS[0].id, heat: 1, lane: 3 }]);
  expect(JSON.stringify(res)).not.toContain('7.99');
});
