import { writeFileSync } from 'node:fs';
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
  await expect(page.getByTestId('sheet-preview').getByTestId('record-meet-record')).toHaveText('大會紀錄：1 分 00.64 秒（王韻雯、許韻羯、吳品萱、陳可芳，101 年）');
  // 接力隊員：一個名字一格、不斷在名字中間（12/7 使用者：「吳／宥蓁」很亂），每個名字只佔一行高
  const members = page.getByTestId('sheet-preview').getByTestId('record-lane-members').first().locator('span');
  await expect(members).toHaveText(['接力0之1', '接力0之2', '接力0之3', '接力0之4']);
  const heights = await members.evaluateAll((els) => els.map((e) => e.getBoundingClientRect().height));
  expect(Math.max(...heights)).toBeLessThan(Math.min(...heights) * 1.5);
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

  // 檢錄名單（依組道，預設）：一組一排、照道次，每隊表頭有背心顏色（12/21 使用者）
  await page.goto('/?role=admin');
  await page.getByRole('button', { name: '自訂匯出' }).click();
  const panel = page.getByTestId('custom-export');
  await panel.getByTestId('export-competition').getByRole('button', { name: '檢錄名單' }).click();
  const relay = panel.getByTestId('export-preview').getByTestId('checkin-block').filter({ hasText: '六年級 女' }).filter({ has: page.getByTestId('checkin-heat') }).first();
  await expect(relay.getByTestId('checkin-heat').first()).toBeVisible();
  await expect(relay.locator('[data-class="601"]').getByTestId('checkin-bib')).toHaveText('螢光綠背心');
});

test('檢錄名單印好幾張時，每一張都有抬頭和右上角「給誰」（12/7 使用者：少一張會不知道是哪一項、給誰）', async ({ page }) => {
  test.setTimeout(180_000);
  // 三～六年級 60M 預賽，每班男女各 2 人（印成好幾張）；要給「檢錄」「起點」各一份
  const grades = [3, 4, 5, 6];
  const classes = grades.flatMap((g) => Array.from({ length: 9 }, (_, i) => `${g}0${i + 1}`));
  const entries = classes.flatMap((c, i) =>
    (['男', '女'] as const).flatMap((gender) => [1, 2].map((slot) => ({ ...entry(c, '60M', gender, slot, `測${i}${gender}${slot}`), grade: Number(c[0]) }))),
  );
  const data = fixture();
  data.events.push({
    id: 'ev-ci', dateId: 'd1', venueIds: ['A'], startMin: 480, endMin: 540, checkInOffsetMin: 10, title: '60M 徑賽預賽',
    audienceIds: ['三年級', '四年級', '五年級', '六年級'], checkInCopies: ['檢錄', '起點'],
  });
  await seedProject(page, { ...data, settings: { classCounts: { 3: 9, 4: 9, 5: 9, 6: 9 }, drawLanes: 6, meetName: '測試國小運動會' } });
  expect((await page.request.put(api('/roster'), { headers: admin, data: { classes, entries } })).ok()).toBe(true);
  for (const g of grades) {
    const codes: Record<string, string> = {};
    entries.filter((e) => e.grade === g).forEach((e, i) => (codes[e.id] = `${Math.floor(i / 6) + 1}-${(i % 6) + 1}`));
    expect((await page.request.put(api('/draws'), { headers: admin, data: { grade: g, codes } })).ok()).toBe(true);
  }

  const app = await openAdmin(page, 'tables');
  await app.getByTestId('admin-table-kinds').getByRole('button', { name: '檢錄名單' }).click();
  const preview = app.getByTestId('export-preview');
  await expect(preview.locator('[data-testid="checkin-sheet"][data-event-id="ev-ci"]')).toHaveCount(2, { timeout: 15_000 });
  // 預覽：本來就會印好幾張，只提示張數，不標紅色「超過一頁」
  await expect(preview.getByTestId('a4-page-overflow')).toHaveCount(0);
  await expect(preview.getByTestId('a4-page-sheets').first()).toContainText('每張都有抬頭');

  await page.emulateMedia({ media: 'print' });
  const pdf = await page.pdf({ preferCSSPageSize: true, printBackground: true });
  await page.emulateMedia({ media: 'screen' });
  // 要自己看 PDF 時：PDF_OUT=<路徑> 會存一份
  if (process.env.PDF_OUT) writeFileSync(process.env.PDF_OUT, pdf);
  const pages = (pdf.toString('latin1').match(/\/Type\s*\/Page[^s]/g) ?? []).length;
  // 這一筆兩份（檢錄、起點），每份至少兩張（另外還有測試資料原本的決賽一張）
  expect(pages).toBeGreaterThanOrEqual(4);
  // 每一張都有抬頭：用 Chrome 讀回 PDF 的文字不方便，改成算「抬頭在列印版面出現幾次」= 張數
  await page.emulateMedia({ media: 'print' });
  const headersPerPage = await page.evaluate(() => {
    // thead 在列印時每張重複：檢查抬頭是放在 thead 裡（瀏覽器負責重複）
    const sheets = [...document.querySelectorAll('#print-root [data-testid="checkin-sheet"][data-event-id="ev-ci"]')];
    return sheets.map((s) => !!s.querySelector('thead [data-testid="checkin-header"]') && !!s.querySelector('thead [data-testid="checkin-copy"]'));
  });
  await page.emulateMedia({ media: 'screen' });
  expect(headersPerPage).toEqual([true, true]);
});

test('頒獎點名卡：一張 A4 切 4 張，已公布的決賽一項一張，大字年級＋項目、名次＋姓名（接力只寫班級）', async ({ page }) => {
  test.setTimeout(120_000);
  const publish = async (unitId: string, rows: { key: string; classCode: string; mark: string }[]) => {
    const u = encodeURIComponent(unitId);
    const data = { rows: rows.map((r) => ({ ...r, heat: null, lane: null, status: '', place: null })) };
    expect((await page.request.put(api(`/results/${u}`), { headers: admin, data })).ok()).toBe(true);
    expect((await page.request.post(api(`/results/${u}/publish`), { headers: admin, data: { published: true } })).ok()).toBe(true);
  };
  await publish('6-跳高-男-final', CLASSES.map((c, i) => ({ key: `${c}-跳高-男-1`, classCode: c, mark: (1.3 - i * 0.02).toFixed(2) })));
  await publish('6-4×100接力-女-final', CLASSES.map((c, i) => ({ key: `${c}-4×100接力-女`, classCode: c, mark: `1:${String(5 + i).padStart(2, '0')}.00` })));

  const app = await openAdmin(page, 'tables');
  await app.getByTestId('admin-table-kinds').getByRole('button', { name: '頒獎點名卡' }).click();
  const preview = app.getByTestId('export-preview');
  const cards = preview.getByTestId('award-card');
  await expect(cards).toHaveCount(2, { timeout: 15_000 });
  await expect(preview.getByTestId('award-card-page')).toHaveCount(1);
  const high = cards.nth(0);
  await expect(high.getByTestId('award-card-grade')).toHaveText('六年級');
  await expect(high.getByTestId('award-card-item')).toHaveText('男生組 跳高');
  await expect(high.getByTestId('award-card-row').first()).toHaveText('1601諸葛跳0');
  const relay = cards.nth(1);
  await expect(relay.getByTestId('award-card-item')).toHaveText('女生組 4×100接力');
  await expect(relay.getByTestId('award-card-row').first()).toHaveText('1601');
  await expect(relay.getByTestId('award-card-name')).toHaveCount(0);
  await expect(preview.getByTestId('a4-page-overflow')).toHaveCount(0);

  await page.emulateMedia({ media: 'print' });
  const pdf = await page.pdf({ preferCSSPageSize: true, printBackground: true });
  await page.emulateMedia({ media: 'screen' });
  if (process.env.PDF_OUT) writeFileSync(process.env.PDF_OUT, pdf);
  expect((pdf.toString('latin1').match(/\/Type\s*\/Page[^s]/g) ?? []).length).toBe(1);
});
