import { expect, test, type Page } from '@playwright/test';
import { ADMIN_TOKEN, fixture, openAdmin, PROJECT_ID, seedProject } from './helpers';

// 成績記錄表真的印成 PDF，數頁數：一張記錄表只能印一頁（12/7 老師回報：簽名欄、大會章被擠到第 2 頁，預覽看不出來）。
// 人數照正式資料：一個年級 11 班，60M 一班男生 2 人（4 組、每組 6 道）、跳高一班 1 人，都有大會紀錄。姓名都是假的。
// 另外：4×100 接力在抽籤分組填各隊背心顏色，印在記錄表上（使用者 12/7：和大隊接力的背心不同）。

const admin = { Authorization: `Bearer ${ADMIN_TOKEN}`, 'Content-Type': 'application/json' };
const api = (path: string) => `/api/projects/${PROJECT_ID}${path}`;
const CLASSES = Array.from({ length: 11 }, (_, i) => String(601 + i));

const entry = (classCode: string, item: string, gender: '男' | '女', slot: number, name: string) => ({
  id: `${classCode}-${item}-${gender}-${slot}`, classCode, grade: 6, item, gender, slot, reserve: false, seat: null, name,
});
const ENTRIES = CLASSES.flatMap((c, i) => [
  entry(c, '60M', '男', 1, `歐陽測${i}甲`),
  entry(c, '60M', '男', 2, `司馬測${i}乙`),
  entry(c, '跳高', '男', 1, `諸葛跳${i}`),
  ...[1, 2, 3, 4].map((n) => entry(c, '4×100接力', '女', n, `接力${i}之${n}`)),
]);
// 60M：22 人分 4 組（6、6、5、5）；4×100：11 隊分 2 組
const CODES: Record<string, string> = {};
CLASSES.forEach((c, i) => {
  CODES[`${c}-60M-男-1`] = `${Math.floor(i / 6) + 1}-${(i % 6) + 1}`;
  CODES[`${c}-60M-男-2`] = `${Math.floor(i / 6) + 3}-${(i % 6) + 1}`;
  CODES[`${c}-4×100接力-女-1`] = `${Math.floor(i / 6) + 1}-${(i % 6) + 1}`;
});

/** 打開某個項目的「列印成績記錄表」，印成 PDF，回傳頁數 */
async function pdfPages(page: Page, unitId: string) {
  await openAdmin(page, 'record', `?unit=${encodeURIComponent(unitId)}`);
  const editor = page.getByTestId('unit-editor');
  await editor.getByRole('button', { name: '列印成績記錄表' }).click();
  const print = editor.getByTestId('record-sheet-print');
  await expect(print.getByTestId('a4-page')).toHaveCount(1);
  // 預覽也不能標「超過一頁」
  await expect(print.getByTestId('a4-page-overflow')).toHaveCount(0);
  await page.emulateMedia({ media: 'print' });
  const pdf = await page.pdf({ preferCSSPageSize: true, printBackground: true });
  await page.emulateMedia({ media: 'screen' });
  return (pdf.toString('latin1').match(/\/Type\s*\/Page[^s]/g) ?? []).length;
}

test.beforeEach(async ({ page }, info) => {
  // page.pdf 只有桌機 Chromium 能用
  test.skip(info.project.name !== 'desktop', '只在桌機跑');
  const data = fixture();
  data.events.push(
    { id: 'ev-60h', dateId: 'd1', venueIds: ['A'], startMin: 480, endMin: 510, title: '六年級 60M 預賽', audienceIds: ['六年級'] },
    { id: 'ev-high', dateId: 'd1', venueIds: ['B'], startMin: 540, endMin: 600, title: '六年級男子組 跳高', audienceIds: ['六年級'] },
    { id: 'ev-relay', dateId: 'd2', venueIds: ['A'], startMin: 600, endMin: 630, title: '六年級 4×100接力', audienceIds: ['六年級'] },
  );
  await seedProject(page, {
    ...data,
    settings: {
      classCounts: { 6: 11 },
      drawLanes: 6,
      meetName: '測試國小運動會',
      meetRecords: {
        '6-60M-男': { mark: '8.95', holder: '郭晉亘，111 年' },
        '6-跳高-男': { mark: '1.22', holder: '林佳彥，98 年' },
        '6-4×100接力-女': { mark: '1:00.64', holder: '王韻雯、許韻羯、吳品萱、陳可芳，101 年' },
      },
    },
  });
  expect((await page.request.put(api('/roster'), { headers: admin, data: { classes: CLASSES, entries: ENTRIES } })).ok()).toBe(true);
  expect((await page.request.put(api('/draws'), { headers: admin, data: { grade: 6, codes: CODES } })).ok()).toBe(true);
});

test('成績記錄表印成 PDF 一張一頁：60M 四組、跳高 11 人、4×100 接力，都有大會紀錄（含保持人）', async ({ page }) => {
  test.setTimeout(180_000);
  expect(await pdfPages(page, '6-60M-男-heat')).toBe(1);
  expect(await pdfPages(page, '6-跳高-男-final')).toBe(1);
  expect(await pdfPages(page, '6-4×100接力-女-final')).toBe(1);
  // 大會紀錄印單位和保持人（12/7 使用者：之前只有數字）
  await expect(page.getByTestId('sheet-preview').getByTestId('record-meet-record')).toHaveText('大會紀錄：1:00.64（王韻雯、許韻羯、吳品萱、陳可芳，101 年）');
});

test('4×100 接力：抽籤分組填各隊背心顏色，記錄表印出來', async ({ page }) => {
  test.setTimeout(120_000);
  await openAdmin(page, 'draw', '?grade=6');
  const editor = page.getByTestId('draw-editor');
  const block = editor.getByTestId('draw-block').filter({ hasText: '六女 4×100接力' });
  await block.getByTestId('relaybib-601-4×100接力-女-1').fill('螢光綠');
  await block.getByTestId('relaybib-602-4×100接力-女-1').fill('橘');
  await editor.getByRole('button', { name: '儲存', exact: true }).click();
  await expect(page.getByText('已儲存六年級4×100接力的背心顏色')).toBeVisible();
  // 重新整理後還在（存在雲端）
  await page.reload();
  await expect(page.getByTestId('relaybib-601-4×100接力-女-1')).toHaveValue('螢光綠');

  await openAdmin(page, 'record', `?unit=${encodeURIComponent('6-4×100接力-女-final')}`);
  const unitEditor = page.getByTestId('unit-editor');
  await unitEditor.getByRole('button', { name: '列印成績記錄表' }).click();
  const colors = unitEditor.getByTestId('record-sheet-print').getByTestId('sheet-preview').getByTestId('record-lane-color');
  await expect(colors).toHaveText(['（螢光綠背心）', '（橘背心）']);
});
