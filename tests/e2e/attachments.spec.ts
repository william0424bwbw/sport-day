import { expect, test, type Page } from '@playwright/test';
import { fixture, openAsAdmin, readProject, seedProject } from './helpers';

// 道次表／選手名單附件存在 R2（docs/attachments-r2.md）：
// 編輯賽程 → 選擇檔案（圖片、PDF）→ 先上傳到雲端 → 賽程裡只存 { name, type, key } → 預覽用附件網址；
// 舊資料的 dataUrl 照常能看；離線時上傳失敗要清楚說明。
// 時間固定在 2026-12-14 09:30（台北）

type Att = { name: string; type: string; key?: string; dataUrl?: string };
type Ev = { id: string; title: string; attachments?: Att[] };

const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==', 'base64');
const PDF = Buffer.from('%PDF-1.4\n1 0 obj << /Type /Catalog >> endobj\ntrailer << /Root 1 0 R >>\n%%EOF\n');

test.beforeEach(async ({ page }, testInfo) => {
  test.skip(testInfo.project.name !== 'mobile', '附件流程用手機排版測試');
  await page.clock.setFixedTime(new Date('2026-12-14T09:30:00+08:00'));
});

async function openEditor(page: Page, title: string) {
  await openAsAdmin(page, '/agenda');
  await expect(page.getByRole('button', { name: '新增賽程' })).toBeVisible({ timeout: 15_000 });
  await page.getByRole('navigation', { name: '比賽日' }).getByRole('button', { name: /12\/19/ }).click();
  await page.getByTestId('event-card').filter({ hasText: title }).first().getByRole('button').first().click();
  const detail = page.getByTestId('event-detail');
  await expect(detail).toBeVisible();
  await detail.getByRole('button', { name: '編輯', exact: true }).click();
  return page.getByRole('dialog').filter({ has: page.getByRole('heading', { name: '編輯賽程' }) });
}

const attachmentsOf = async (page: Page, title: string) =>
  ((await readProject(page)) as { events: Ev[] }).events.find((e) => e.title.includes(title))?.attachments ?? [];
/** 這次上傳的附件（有 key）；測試資料的 100M 本來就有一張舊的 base64 道次表 */
const uploadedOf = async (page: Page, title: string) => (await attachmentsOf(page, title)).filter((a) => a.key);

test('上傳 PDF 與圖片：先存到 R2，賽程只存 key；預覽讀附件網址', async ({ page }) => {
  await seedProject(page);
  const form = await openEditor(page, '100M');
  await form.getByLabel('選擇道次表檔案').setInputFiles([
    { name: '選手名單.pdf', mimeType: 'application/pdf', buffer: PDF },
    { name: '新道次表.png', mimeType: 'image/png', buffer: PNG },
  ]);
  await expect(page.getByText('已加入 PDF：選手名單.pdf')).toBeVisible({ timeout: 15_000 });
  await expect(page.getByText('已加入道次圖：新道次表.png')).toBeVisible();
  await form.getByRole('button', { name: '儲存', exact: true }).click();
  await expect(form).toBeHidden();

  await expect.poll(async () => (await uploadedOf(page, '100M')).length, { timeout: 10_000 }).toBe(2);
  const list = await uploadedOf(page, '100M');
  // 原本的舊附件還在
  expect((await attachmentsOf(page, '100M')).filter((a) => a.dataUrl)).toHaveLength(1);
  expect(list.map((a) => a.type)).toEqual(['pdf', 'image']);
  for (const a of list) {
    expect(a.dataUrl).toBeUndefined();
    expect(a.key).toMatch(/^school-sports-115\/[A-Za-z0-9_-]{8,64}$/);
  }
  // 圖片是壓縮後的 JPEG、PDF 是原檔
  const [pdfKey, imgKey] = list.map((a) => a.key as string);
  const url = (key: string) => `/api/projects/${key.replace('/', '/attachments/')}`;
  const pdfRes = await page.request.get(url(pdfKey));
  expect(pdfRes.headers()['content-type']).toBe('application/pdf');
  expect(Buffer.from(await pdfRes.body()).equals(PDF)).toBe(true);
  expect((await page.request.get(url(imgKey))).headers()['content-type']).toBe('image/jpeg');

  // 細節頁的附件：點了用附件網址預覽
  const detail = page.getByTestId('event-detail');
  if (!(await detail.isVisible())) await page.getByTestId('event-card').filter({ hasText: '100M' }).first().getByRole('button').first().click();
  await detail.getByRole('button', { name: '新道次表.png' }).click();
  const preview = page.getByRole('dialog').filter({ has: page.getByRole('img', { name: '新道次表.png' }) });
  await expect(preview.getByRole('img', { name: '新道次表.png' })).toHaveAttribute('src', url(imgKey));
  await expect.poll(() => preview.getByRole('img', { name: '新道次表.png' }).evaluate((img: HTMLImageElement) => img.naturalWidth)).toBeGreaterThan(0);
});

test('舊資料的 base64 附件（dataUrl）照常能看', async ({ page }) => {
  const data = { ...fixture(), settings: { homeView: 'today' } };
  const ev = data.events.find((e: Ev) => e.title.includes('100M')) as Ev;
  ev.attachments = [{ name: '舊道次表.png', type: 'image', dataUrl: `data:image/png;base64,${PNG.toString('base64')}` }];
  await seedProject(page, data);
  await openAsAdmin(page, '/agenda');
  await page.getByRole('navigation', { name: '比賽日' }).getByRole('button', { name: /12\/19/ }).click();
  await page.getByTestId('event-card').filter({ hasText: '100M' }).first().getByRole('button').first().click();
  const detail = page.getByTestId('event-detail');
  await detail.getByRole('button', { name: '舊道次表.png' }).click();
  await expect(page.getByRole('img', { name: '舊道次表.png' })).toHaveAttribute('src', /^data:image\/png;base64,/);
});

test('離線時上傳失敗：說明沒有上傳，附件不會加進賽程', async ({ page, context }) => {
  await seedProject(page);
  const form = await openEditor(page, '100M');
  await context.setOffline(true);
  try {
    await form.getByLabel('選擇道次表檔案').setInputFiles({ name: '選手名單.pdf', mimeType: 'application/pdf', buffer: PDF });
    await expect(page.getByText(/附件沒有上傳：選手名單\.pdf/)).toBeVisible({ timeout: 15_000 });
    await expect(form.getByRole('button', { name: '選手名單.pdf' })).toHaveCount(0);
  } finally {
    await context.setOffline(false);
  }
});
