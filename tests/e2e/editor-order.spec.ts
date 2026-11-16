import { expect, test, type Page } from '@playwright/test';
import { fixture, openAsAdmin, readProject, seedProject } from './helpers';

// 賽程表單：用「上移／下移」按鈕調整裁判與器材順序，儲存後依新順序寫回雲端
// 桌機與手機兩種排版都執行（只是開啟表單的路徑不同）

type Referee = { role?: string; name?: string };
type Ev = { id: string; referees: Referee[]; equipment: string[] };

const REFEREES: Referee[] = [
  { role: '裁判長', name: '甲老師' },
  { role: '發令', name: '乙老師' },
  { role: '終點判定', name: '丙老師' },
  { role: '終點紀錄', name: '丁老師' },
];
const EQUIPMENT = ['起跑架 + 發令槍(起+終)', '計時碼表 + 名次牌 + 紀錄夾', '自訂：大聲公'];

test.beforeEach(async ({ page }) => {
  await page.clock.setFixedTime(new Date('2026-12-19T09:30:00+08:00'));
  const data = fixture();
  const ev = (data.events as Ev[]).find((e) => e.id === 'ev-1');
  if (!ev) throw new Error('測試資料缺少 ev-1');
  ev.referees = structuredClone(REFEREES);
  ev.equipment = EQUIPMENT.slice();
  await seedProject(page, { ...data, settings: {} });
});

/** 以管理者開啟 ev-1 的編輯表單 */
async function openEditor(page: Page, project: string) {
  if (project === 'mobile') {
    await openAsAdmin(page, '/agenda');
    await expect(page.getByRole('button', { name: '新增賽程' })).toBeVisible({ timeout: 15_000 });
    await page.getByRole('navigation', { name: '比賽日' }).getByRole('button', { name: /12\/19/ }).click();
    await page.getByTestId('event-card').filter({ hasText: '100M' }).first().getByRole('button').first().click();
    await page.getByTestId('event-detail').getByRole('button', { name: '編輯', exact: true }).click();
  } else {
    await openAsAdmin(page);
    await page.getByTestId('day-sidebar').getByRole('button', { name: /運動會正式賽/ }).click();
    await page.getByTestId('grid-event-ev-1').click();
    await page.getByTestId('inspector').getByRole('button', { name: '編輯', exact: true }).click();
  }
  const form = page.getByRole('dialog').filter({ has: page.getByRole('heading', { name: '編輯賽程' }) });
  await expect(form).toBeVisible();
  return form;
}

const ev1 = async (page: Page) => ((await readProject(page)) as { events: Ev[] }).events.find((e) => e.id === 'ev-1');

test('上移／下移調整裁判與器材順序，儲存後保留', async ({ page }, testInfo) => {
  const form = await openEditor(page, testInfo.project.name);

  // 第一列不能上移、最後一列不能下移
  await expect(form.getByRole('button', { name: '上移裁判 1', exact: true })).toBeDisabled();
  await expect(form.getByRole('button', { name: '下移裁判 4', exact: true })).toBeDisabled();
  // 每列都有拖曳把手
  await expect(form.getByRole('button', { name: /^拖曳排序裁判 / })).toHaveCount(4);

  // 裁判長往下一格 → 發令、裁判長、終點判定、終點紀錄
  await form.getByRole('button', { name: '下移裁判 1', exact: true }).click();
  // 終點紀錄往上一格 → 發令、裁判長、終點紀錄、終點判定
  await form.getByRole('button', { name: '上移裁判 4', exact: true }).click();
  await expect(form.getByLabel('裁判 1 職務')).toHaveValue('發令');
  await expect(form.getByLabel('裁判 2 姓名')).toHaveValue('甲老師');
  await expect(form.getByLabel('裁判 3 職務')).toHaveValue('終點紀錄');
  await expect(form.getByLabel('裁判 4 職務')).toHaveValue('終點判定');

  // 器材：自訂的大聲公移到第一位
  await form.getByRole('button', { name: `上移器材 ${EQUIPMENT[2]}`, exact: true }).click();
  await form.getByRole('button', { name: `上移器材 ${EQUIPMENT[2]}`, exact: true }).click();
  await expect(form.getByRole('button', { name: `上移器材 ${EQUIPMENT[2]}`, exact: true })).toBeDisabled();

  await form.getByRole('button', { name: '儲存', exact: true }).click();
  await expect(form).toBeHidden();

  await expect
    .poll(async () => (await ev1(page))?.referees.map((r) => `${r.role}/${r.name}`), { timeout: 10_000 })
    .toEqual(['發令/乙老師', '裁判長/甲老師', '終點紀錄/丁老師', '終點判定/丙老師']);
  expect((await ev1(page))?.equipment).toEqual([EQUIPMENT[2], EQUIPMENT[0], EQUIPMENT[1]]);
});
