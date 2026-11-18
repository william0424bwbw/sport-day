import { expect, test, type Page } from '@playwright/test';
import { ADMIN_TOKEN, fixture, openAsAdmin, PROJECT_ID, seedProject } from './helpers';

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
});

async function openDraw(page: Page, mobile: boolean) {
  if (mobile) {
    await openAsAdmin(page, '/settings');
    await page.getByRole('button', { name: /競賽資料/ }).click();
  } else {
    await openAsAdmin(page);
    await expect(page.getByTestId('day-title')).toBeVisible({ timeout: 15_000 });
    await page.getByRole('button', { name: '競賽資料', exact: true }).click();
  }
  const panel = page.getByTestId('competition-panel');
  await panel.getByRole('radio', { name: '抽籤分組' }).click();
  const editor = panel.getByTestId('draw-editor');
  await expect(editor).toBeVisible();
  return editor;
}

test('照紙本輸入抽籤結果、檢查重複、儲存後老師看得到道次', async ({ page }, testInfo) => {
  const mobile = testInfo.project.name === 'mobile';
  const editor = await openDraw(page, mobile);
  await editor.getByRole('button', { name: '六年級', exact: true }).click();

  // 依名單列出：60M 男女各兩塊、4×100 接力男女、大隊接力
  const blocks = editor.getByTestId('draw-block');
  await expect(blocks.first()).toContainText('六男 60M（1、2組）');
  await expect(editor.getByRole('region', { name: '六年級 大隊接力' })).toBeVisible();
  await expect(editor.getByTestId('draw-status')).toContainText('還有');

  // 打「15」按 Enter：自動變成 1-5，跳到下一格
  const cell601 = editor.getByTestId('draw-601-60M-男-1');
  await cell601.fill('15');
  await cell601.press('Enter');
  await expect(cell601).toHaveValue('1-5');
  await expect(editor.getByTestId('draw-602-60M-男-1')).toBeFocused();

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

  // 列印：空白表與填入結果
  await editor.getByRole('radio', { name: '列印抽籤表' }).click();
  const preview = editor.getByTestId('draw-preview');
  await expect(preview).toContainText('六年級 徑賽抽籤分組表');
  await expect(preview).not.toContainText('2-3');
  await editor.getByRole('radio', { name: '填入抽籤結果' }).click();
  await expect(preview).toContainText('2-3');

  // 老師：年級賽程選 601，名字旁邊出現道次
  if (mobile) await page.goto('/grade?role=teacher');
  else {
    await page.goto('/?role=teacher');
    await page.getByTestId('view-grade').click();
  }
  await page.getByTestId('grade-audiences').selectOption('六年級');
  await page.getByTestId('grade-classes').selectOption('601');
  const row = (title: RegExp) => page.getByTestId('grade-row').filter({ hasText: title });
  await expect(row(/60M 預賽/).getByTestId('event-roster')).toContainText('王跑一');
  await expect(row(/60M 預賽/).getByTestId('draw-badge')).toHaveText('第1組第5道');
  await expect(row(/4×100接力/).getByTestId('draw-badge')).toHaveText(['第1組第2道']); // 整隊一個
  await expect(row(/大隊接力/).getByTestId('event-roster')).toContainText('本班');
  await expect(row(/大隊接力/).getByTestId('draw-badge')).toHaveText('第3道');
});
