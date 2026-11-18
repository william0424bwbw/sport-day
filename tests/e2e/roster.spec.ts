import { expect, test } from '@playwright/test';
import { fixture, openAsAdmin, PROJECT_ID, seedProject } from './helpers';

// 選手名單匯入（管理者）：貼上表單回覆 → 預覽 → 匯入；名單陸續到齊時重新匯入只更新有交的班；復原；遮名。姓名都是假的。

const HEADER = ['時間戳記', '年級', '班級 3', '60M -- 男生-1 2', '60M -- 男生-2 2', '跳高 -- 女生', '男生組 - 選手1', '電子郵件地址'];
const tsv = (rows: string[][]) => [HEADER, ...rows].map((r) => r.join('\t')).join('\n');

const FIRST = tsv([
  ['2026/11/10', '高年級', '601', '王小明', '60103李大華', '陳美美', '王小明', 'a@example.com'],
  ['2026/11/10', '高年級', '602', '1號張一', '', '林二', '', 'b@example.com'],
]);
// 第二次：602 改名單、603 新交
const SECOND = tsv([
  ['2026/11/10', '高年級', '601', '王小明', '60103李大華', '陳美美', '王小明', 'a@example.com'],
  ['2026/11/12', '高年級', '602', '1號張一', '2號黃三', '林二', '', 'b@example.com'],
  ['2026/11/12', '高年級', '603', '周四', '', '', '', 'c@example.com'],
]);

async function openRoster(page: import('@playwright/test').Page, mobile: boolean) {
  if (mobile) {
    await openAsAdmin(page, '/settings');
    await page.getByRole('button', { name: /競賽資料/ }).click();
  } else {
    await openAsAdmin(page);
    await expect(page.getByTestId('day-title')).toBeVisible({ timeout: 15_000 });
    await page.getByRole('button', { name: '競賽資料', exact: true }).click();
  }
  const panel = page.getByTestId('competition-panel');
  await panel.getByRole('radio', { name: '選手名單' }).click();
  const roster = panel.getByTestId('roster-import');
  await expect(roster).toBeVisible();
  await roster.getByRole('radio', { name: '貼上' }).click();
  return roster;
}

async function pasteAndImport(page: import('@playwright/test').Page, roster: import('@playwright/test').Locator, text: string) {
  await roster.getByLabel('貼上表單回覆').fill(text);
  await roster.getByRole('button', { name: '讀取', exact: true }).click();
  const preview = roster.getByTestId('roster-preview');
  await expect(preview).toBeVisible();
  await preview.getByRole('button', { name: /匯入（取代/ }).click();
  await page.locator('[data-confirm-ok]').click();
  await expect(preview).toHaveCount(0);
}

test('匯入名單、重新匯入只更新有交的班、復原、遮名', async ({ page }, testInfo) => {
  const mobile = testInfo.project.name === 'mobile';
  await seedProject(page, { ...fixture(), settings: { classCounts: { 6: 4 } } });
  // 清掉其他測試留下的名單（全部班級）
  const left = (await (await page.request.get(`/api/projects/${PROJECT_ID}/roster`)).json()) as { entries: { classCode: string }[] };
  await page.request.put(`/api/projects/${PROJECT_ID}/roster`, {
    headers: { Authorization: 'Bearer e2e-admin-token', 'Content-Type': 'application/json' },
    data: { classes: [...new Set(['601', '602', '603', '604', ...left.entries.map((e) => e.classCode)])], entries: [] },
  });
  const roster = await openRoster(page, mobile);
  const status = roster.getByTestId('roster-status');

  await pasteAndImport(page, roster, FIRST);
  await expect(status.getByTestId('roster-summary')).toContainText('已匯入 2 班、6 筆');
  await expect(status.getByTestId('roster-summary')).toContainText('還沒有名單：603、604');

  // 點 601 看名單：座號從學號拆出來
  await status.getByRole('button', { name: '601', exact: true }).click();
  const table = status.getByTestId('class-roster');
  await expect(table).toContainText('李大華');
  await expect(table).toContainText('4×100接力');

  // 第二次匯入：預覽顯示新的班與有變動的班
  await roster.getByLabel('貼上表單回覆').fill(SECOND);
  await roster.getByRole('button', { name: '讀取', exact: true }).click();
  const preview = roster.getByTestId('roster-preview');
  await expect(preview).toContainText('新的班級（1）：603');
  await expect(preview).toContainText('名單有變動（1）：602（2→3）');
  await preview.getByRole('button', { name: /匯入（取代這 3 班）/ }).click();
  await page.locator('[data-confirm-ok]').click();
  await expect(status.getByTestId('roster-summary')).toContainText('已匯入 3 班、8 筆');

  // 復原上一次匯入：回到第一次的樣子
  await roster.getByRole('button', { name: '復原上一次匯入' }).click();
  await page.locator('[data-confirm-ok]').click();
  await expect(status.getByTestId('roster-summary')).toContainText('已匯入 2 班、6 筆');

  // 遮名：一般使用者讀到的是遮好的名字
  await roster.getByTestId('name-mode').getByRole('radio', { name: /遮名/ }).click();
  await expect
    .poll(async () => (await (await page.request.get(`/api/projects/${PROJECT_ID}/roster`)).json()).entries.map((e: { name: string }) => e.name), {
      timeout: 15_000,
    })
    .toContain('王○明');
});
