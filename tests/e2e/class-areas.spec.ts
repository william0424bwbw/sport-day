import { expect, test, type Page } from '@playwright/test';
import { ADMIN_TOKEN, fixture, openAsAdmin, PROJECT_ID, readProject, seedProject } from './helpers';

// 校園地圖上傳 PDF（瀏覽器轉成圖片）＋各班休息區。五年級 3 班；桌機與手機都執行。
//  管理者：上傳 PDF 當校園地圖 → 「各班休息區」點地圖兩下（501、502，放好自動換下一班）→ 儲存
//  導師：年級賽程選五年級 501 → 「本班休息區」→ 看到地圖上的紅圈；沒有標的 503 不顯示連結

type Marker = { mapId: string; x: number; y: number; r: number };
const AUTH = { Authorization: `Bearer ${ADMIN_TOKEN}` };

test.beforeEach(async ({ page }) => {
  await page.clock.setFixedTime(new Date('2026-12-14T09:30:00+08:00'));
  await seedProject(page, { ...fixture(), settings: { classCounts: { 5: 3 } } });
  await clearMaps(page);
});
test.afterEach(async ({ page }) => clearMaps(page));

async function clearMaps(page: Page) {
  const { maps } = await (await page.request.get(`/api/projects/${PROJECT_ID}/base-maps`)).json();
  for (const m of maps as { id: string }[]) await page.request.delete(`/api/projects/${PROJECT_ID}/base-maps/${m.id}`, { headers: AUTH });
}

/** 最小的 PDF：一頁（400×300 pt），畫兩個方塊 */
function tinyPdf(): Buffer {
  const content = '0.6 0.6 0.6 rg 20 150 160 120 re f 0.5 0.9 0.5 rg 220 20 160 260 re f';
  const objs = [
    '<< /Type /Catalog /Pages 2 0 R >>',
    '<< /Type /Pages /Kids [3 0 R] /Count 1 >>',
    '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 400 300] /Contents 4 0 R /Resources << >> >>',
    `<< /Length ${content.length} >>\nstream\n${content}\nendstream`,
  ];
  let pdf = '%PDF-1.4\n';
  const offsets: number[] = [];
  objs.forEach((o, i) => {
    offsets.push(pdf.length);
    pdf += `${i + 1} 0 obj\n${o}\nendobj\n`;
  });
  const xref = pdf.length;
  pdf += `xref\n0 ${objs.length + 1}\n0000000000 65535 f \n`;
  for (const off of offsets) pdf += `${String(off).padStart(10, '0')} 00000 n \n`;
  pdf += `trailer\n<< /Size ${objs.length + 1} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF\n`;
  return Buffer.from(pdf, 'latin1');
}

const classAreas = async (page: Page) =>
  (((await readProject(page)) as { settings?: { classAreas?: Record<string, Marker> } }).settings?.classAreas ?? {}) as Record<string, Marker>;

test('上傳 PDF 當校園地圖、標各班休息區；導師點「本班休息區」看到紅圈', async ({ page }, testInfo) => {
  test.setTimeout(120_000);
  const mobile = testInfo.project.name === 'mobile';

  // ---- 管理者：上傳 PDF ----
  await openAsAdmin(page, mobile ? '/admin/venues' : '/');
  if (!mobile) await page.getByRole('button', { name: '管理場地' }).click();
  const card = page.getByTestId('base-maps');
  await expect(card).toBeVisible({ timeout: 15_000 });
  await card.getByTestId('base-map-input').setInputFiles({ name: 'field.pdf', mimeType: 'application/pdf', buffer: tinyPdf() });
  const thumb = card.getByTestId('base-map-thumb');
  await expect(thumb).toBeVisible({ timeout: 30_000 });
  // PDF 400×300 → 轉出來的圖也是 4:3
  await expect.poll(() => thumb.evaluate((el) => (el as HTMLImageElement).naturalWidth / (el as HTMLImageElement).naturalHeight)).toBeCloseTo(4 / 3, 1);

  // ---- 各班休息區：點兩下（501、502），儲存 ----
  const areas = page.getByTestId('class-areas');
  await expect(areas.getByTestId('class-areas-status')).toHaveText('已標 0 / 3 班');
  await areas.getByRole('button', { name: '在地圖上標休息區' }).click();
  const editor = page.getByTestId('class-areas-editor');
  const map = editor.getByTestId('marked-map');
  await expect.poll(() => map.getByRole('img').evaluate((el) => (el as HTMLImageElement).naturalWidth)).toBeGreaterThan(0);
  const box = (await map.boundingBox())!;
  await map.click({ position: { x: box.width * 0.2, y: box.height * 0.3 } });
  await map.click({ position: { x: box.width * 0.7, y: box.height * 0.6 } });
  await expect(map.getByTestId('class-area-circle')).toHaveCount(2);
  await expect(editor.getByRole('button', { name: '五3', pressed: true })).toBeVisible();
  await editor.getByTestId('class-areas-save').click();
  await expect(editor).toBeHidden();
  await expect(areas.getByTestId('class-areas-status')).toHaveText('已標 2 / 3 班');
  await expect.poll(async () => Object.keys(await classAreas(page)).sort(), { timeout: 10_000 }).toEqual(['501', '502']);
  const saved = await classAreas(page);
  expect(saved['501'].x).toBeCloseTo(0.2, 1);
  expect(saved['502'].y).toBeCloseTo(0.6, 1);

  // ---- 導師：選 501 → 本班休息區 ----
  await page.goto('/?role=teacher');
  if (mobile) await page.getByRole('navigation', { name: '主選單' }).getByRole('link', { name: '年級' }).click();
  else await page.getByTestId('view-grade').click();
  const view = page.getByTestId('grade-schedule');
  await view.getByTestId('grade-audiences').selectOption('五年級');
  await expect(view.getByTestId('class-area-link')).toHaveCount(0);
  await view.getByTestId('grade-classes').selectOption('501');
  await view.getByTestId('class-area-link').click();
  const viewer = page.getByTestId('photo-viewer');
  await expect(viewer).toBeVisible();
  await expect(viewer.getByTestId('photo-viewer-caption')).toHaveText('501 班休息區');
  await expect(viewer.getByTestId('map-circle').first()).toBeVisible();
  // 休息區只顯示全圖（不放大）
  await expect(viewer.getByTestId('zoomed-map')).toHaveCount(0);
  await page.getByRole('dialog').filter({ has: viewer }).getByRole('button', { name: '關閉' }).click();

  // 503 沒有標：不顯示連結
  await view.getByTestId('grade-classes').selectOption('503');
  await expect(view.getByTestId('class-area-link')).toHaveCount(0);
});
