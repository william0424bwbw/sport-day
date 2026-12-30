import { expect, test, type Page } from '@playwright/test';
import { ADMIN_TOKEN, fixture, openAsAdmin, PROJECT_ID, readProject, seedProject } from './helpers';

// 檢錄地點與地圖。時間固定在 2026-12-19 09:30；測試資料 ev-1（A 場地，08:40 檢錄）、ev-2（A、B、S，10:10 檢錄），都給五年級。桌機與手機都執行。
//  1. 校園地圖＋圈（主要做法）：管理者上傳校園地圖、在圖上圈 A 場地與檢錄處、更換圖片後確認位置、替 ev-2 另外圈檢錄處；
//     導師點場地名稱、檢錄地點，看到地圖上的紅圈。
//  2. 上傳圖片（備用做法）：管理者上傳 A 的場地地圖、檢錄處地圖，另外指定 ev-2 的檢錄地點並上傳它自己的檢錄處地圖；
//     導師看到「檢錄 時間・地點」，點了看到對應的圖片（賽程自己的優先）。

type Marker = { mapId: string; x: number; y: number; r: number };
type Ev = { id: string; audienceIds?: string[]; checkInPlace?: string; checkInMarker?: Marker };
type Venue = { id: string; checkInPlace?: string; mapMarker?: Marker; checkInMarker?: Marker };
const AUTH = { Authorization: `Bearer ${ADMIN_TOKEN}` };

test.beforeEach(async ({ page }) => {
  await page.clock.setFixedTime(new Date('2026-12-14T09:30:00+08:00'));
  const data = fixture();
  for (const v of data.venues as Venue[]) {
    delete v.checkInPlace;
    delete v.mapMarker;
    delete v.checkInMarker;
  }
  for (const e of data.events as Ev[]) {
    delete e.checkInPlace;
    delete e.checkInMarker;
    if (e.id === 'ev-1' || e.id === 'ev-2') e.audienceIds = ['五年級'];
  }
  await seedProject(page, { ...data, settings: {} });
  await clearMaps(page);
});

// 地圖和賽程分開存（存賽程不會清掉）：前後都清掉，不影響其他測試（例如點整列開細節）
test.afterEach(async ({ page }) => clearMaps(page));

async function clearMaps(page: Page) {
  for (const kind of ['venue', 'checkin']) await page.request.delete(`/api/projects/${PROJECT_ID}/venue-images/A/${kind}`, { headers: AUTH });
  await page.request.delete(`/api/projects/${PROJECT_ID}/event-images/ev-2/checkin`, { headers: AUTH });
  const { maps } = await (await page.request.get(`/api/projects/${PROJECT_ID}/base-maps`)).json();
  for (const m of maps as { id: string }[]) await page.request.delete(`/api/projects/${PROJECT_ID}/base-maps/${m.id}`, { headers: AUTH });
}

/** 假的學校平面圖（幾個方塊），在瀏覽器裡畫成 PNG；大小不同才分得出是哪一張 */
async function fakeMapPng(page: Page, width = 400, height = 300): Promise<Buffer> {
  const b64 = await page.evaluate(
    ([w, h]) => {
      const c = document.createElement('canvas');
      c.width = w;
      c.height = h;
      const g = c.getContext('2d')!;
      g.fillStyle = '#f1f5f9';
      g.fillRect(0, 0, w, h);
      g.fillStyle = '#94a3b8';
      g.fillRect(w * 0.05, h * 0.07, w * 0.4, h * 0.27);
      g.fillRect(w * 0.55, h * 0.07, w * 0.4, h * 0.4);
      g.fillStyle = '#86efac';
      g.fillRect(w * 0.05, h * 0.47, w * 0.9, h * 0.46);
      return c.toDataURL('image/png').split(',')[1];
    },
    [width, height],
  );
  return Buffer.from(b64, 'base64');
}

/** 打開「管理場地」（電腦：上方的地圖釘按鈕；手機：後台「場地・比賽日」），回傳第一個場地（A） */
async function openVenueManager(page: Page, mobile: boolean) {
  await openAsAdmin(page, mobile ? '/admin/venues' : '/');
  if (!mobile) await page.getByRole('button', { name: '管理場地' }).click();
  const row = page.getByTestId('venue-row').first();
  await expect(row).toBeVisible({ timeout: 15_000 });
  return row;
}

async function openGrade(page: Page, mobile: boolean, role: 'teacher' | 'admin') {
  if (role === 'admin') await openAsAdmin(page, '/');
  else await page.goto('/?role=teacher');
  if (mobile) await page.getByRole('navigation', { name: '主選單' }).getByRole('link', { name: '年級' }).click();
  else await page.getByTestId('view-grade').click();
  const view = page.getByTestId('grade-schedule');
  await expect(view).toBeVisible();
  await view.getByTestId('grade-audiences').selectOption('五年級');
  await view.getByTestId('grade-ranges').getByRole('button', { name: '運動會正式賽', exact: true }).click();
  return view;
}

/** 在標位置的對話框裡點地圖上的某一點（比例）後儲存 */
async function placeMarker(page: Page, x: number, y: number) {
  const editor = page.getByTestId('marker-editor');
  const map = editor.getByTestId('marked-map');
  await expect(map.getByRole('img')).toBeVisible();
  // 本機 R2 讀圖片有時超過 5 秒（12/4 全面檢查時偶爾逾時）
  await expect.poll(() => map.getByRole('img').evaluate((el) => (el as HTMLImageElement).naturalWidth), { timeout: 15_000 }).toBeGreaterThan(0);
  const box = (await map.boundingBox())!;
  await map.click({ position: { x: box.width * x, y: box.height * y } });
  await expect(map.getByTestId('map-circle')).toBeVisible();
  await editor.getByTestId('marker-save').click();
  await expect(editor).toBeHidden();
}

const venueA = async (page: Page) => ((await readProject(page)) as { venues: Venue[] }).venues.find((v) => v.id === 'A')!;
const eventOf = async (page: Page, id: string) => ((await readProject(page)) as { events: Ev[] }).events.find((e) => e.id === id)!;
const closeViewer = async (page: Page) => {
  const viewer = page.getByTestId('photo-viewer');
  await page.getByRole('dialog').filter({ has: viewer }).getByRole('button', { name: '關閉' }).click();
  await expect(viewer).toBeHidden();
};

test('校園地圖：圈出場地與檢錄處、更換圖片後確認位置、賽程另外圈檢錄處；導師看到紅圈', async ({ page }, testInfo) => {
  test.setTimeout(120_000);
  const mobile = testInfo.project.name === 'mobile';
  await page.goto('/?role=teacher');
  const map = await fakeMapPng(page);
  const wider = await fakeMapPng(page, 400, 200); // 長寬比不同的新版地圖

  // ---- 管理者：上傳校園地圖、圈場地與檢錄處 ----
  const row = await openVenueManager(page, mobile);
  const card = page.getByTestId('base-maps');
  await card.getByTestId('base-map-input').setInputFiles({ name: 'campus.png', mimeType: 'image/png', buffer: map });
  await expect(card.getByTestId('base-map-thumb')).toBeVisible({ timeout: 15_000 });
  await expect(card.getByLabel('地圖名稱')).toHaveValue('全校配置圖');

  await row.getByLabel('檢錄地點').fill('司令台左側');
  await row.getByTestId('venue-marker-map').getByRole('button', { name: '在地圖上標位置' }).click();
  await placeMarker(page, 0.25, 0.5);
  await expect(row.getByTestId('venue-marker-map').getByTestId('marker-status')).toHaveText('已標在「全校配置圖」');
  await row.getByTestId('venue-marker-checkin').getByRole('button', { name: '在地圖上標位置' }).click();
  await placeMarker(page, 0.75, 0.3);
  await expect.poll(async () => (await venueA(page)).mapMarker?.x ?? 0, { timeout: 10_000 }).toBeCloseTo(0.25, 1);
  await expect.poll(async () => (await venueA(page)).checkInMarker?.y ?? 0, { timeout: 10_000 }).toBeCloseTo(0.3, 1);
  expect((await venueA(page)).checkInPlace).toBe('司令台左側');

  // ---- 更換圖片（長寬比不同）：id 不變，提醒確認 2 個標記 ----
  const mapIdBefore = (await venueA(page)).mapMarker!.mapId;
  await card.getByTestId('base-map-replace-input').setInputFiles({ name: 'campus-v2.png', mimeType: 'image/png', buffer: wider });
  const notice = card.getByTestId('base-map-replaced');
  await expect(notice).toContainText('這張地圖上有 2 個標記，請確認位置', { timeout: 15_000 });
  await expect(notice).toHaveAttribute('data-shifted', 'true');
  await notice.getByRole('button', { name: '確認位置' }).first().click();
  await placeMarker(page, 0.25, 0.5);
  await notice.getByRole('button', { name: '知道了' }).click();
  expect((await venueA(page)).mapMarker!.mapId).toBe(mapIdBefore);

  // ---- 管理者：ev-2 另外圈檢錄處（按「儲存」才存） ----
  const adminView = await openGrade(page, mobile, 'admin');
  await adminView.getByTestId('grade-row').filter({ hasText: '跨三個場地' }).getByText('跨三個場地').click();
  await page.getByTestId(mobile ? 'event-detail' : 'inspector').getByRole('button', { name: '編輯', exact: true }).click();
  const form = page.getByRole('dialog').filter({ has: page.getByRole('heading', { name: '編輯賽程' }) });
  const evMarker = form.getByTestId('event-checkin-marker');
  await expect(evMarker.getByTestId('marker-status')).toHaveText('使用場地預設：「A 跑道區」的檢錄處位置');
  await evMarker.getByRole('button', { name: '在地圖上標位置' }).click();
  await placeMarker(page, 0.6, 0.6);
  await expect(evMarker.getByTestId('marker-status')).toHaveText('已標在「全校配置圖」');
  await form.getByRole('button', { name: '儲存', exact: true }).click();
  await expect(form).toBeHidden();
  await expect.poll(async () => (await eventOf(page, 'ev-2')).checkInMarker?.x ?? 0, { timeout: 10_000 }).toBeCloseTo(0.6, 1);

  // ---- 導師：點場地名稱 → 校園地圖上的紅圈（先放大到圈附近，下面再放全圖） ----
  const view = await openGrade(page, mobile, 'teacher');
  const row1 = view.getByTestId('grade-row').filter({ hasText: '100M + 60M' });
  const row2 = view.getByTestId('grade-row').filter({ hasText: '跨三個場地' });
  await expect(row1.getByTestId('checkin-text')).toHaveText('檢錄 08:40・司令台左側');
  await row1.getByTestId('venue-map-link').click();
  const viewer = page.getByTestId('photo-viewer');
  await expect(viewer.getByTestId('photo-viewer-caption')).toContainText('A 跑道區');
  await expect(viewer.getByTestId('zoomed-map')).toBeVisible();
  await expect(viewer.getByTestId('map-circle')).toHaveCount(2);
  const leftOf = () => viewer.getByTestId('map-circle').last().evaluate((el) => parseFloat((el as HTMLElement).style.left));
  await expect.poll(leftOf).toBeCloseTo(25, 0);
  await closeViewer(page);
  await expect(page.getByTestId(mobile ? 'event-detail' : 'inspector')).toHaveCount(0);

  // 點檢錄地點：ev-1 用場地的檢錄處圈，ev-2 用自己的
  await row1.getByTestId('checkin-map-link').click();
  await expect(viewer.getByTestId('photo-viewer-caption')).toHaveText('檢錄處：司令台左側');
  await expect.poll(leftOf).toBeCloseTo(75, 0);
  await closeViewer(page);
  await row2.getByTestId('checkin-map-link').click();
  await expect.poll(leftOf).toBeCloseTo(60, 0);
  await closeViewer(page);

  // 賽程細節也能點
  await row1.getByText('100M + 60M').click();
  const detail = page.getByTestId(mobile ? 'event-detail' : 'inspector');
  await expect(detail.getByTestId('detail-checkin-place')).toHaveText('檢錄地點：司令台左側');
  await detail.getByTestId('venue-map-link').click();
  await expect(viewer.getByTestId('map-circle').first()).toBeVisible();
});

test('上傳圖片（備用）：場地的圖片、賽程自己的檢錄處圖片優先', async ({ page }, testInfo) => {
  test.setTimeout(90_000);
  const mobile = testInfo.project.name === 'mobile';
  await page.goto('/?role=teacher');
  const png = await fakeMapPng(page);
  const evPng = await fakeMapPng(page, 320);

  // ---- 管理者：管理場地 → 或上傳圖片 ----
  const row = await openVenueManager(page, mobile);
  await row.getByLabel('檢錄地點').fill('司令台左側');
  await row.getByText('或上傳圖片').click();
  for (const kind of ['venue', 'checkin']) {
    const slot = row.getByTestId(`venue-image-${kind}`);
    await slot.getByTestId('image-slot-input').setInputFiles({ name: `${kind}.png`, mimeType: 'image/png', buffer: png });
    await expect(slot.getByTestId('image-slot-thumb')).toBeVisible({ timeout: 15_000 });
  }
  await expect.poll(async () => (await venueA(page)).checkInPlace, { timeout: 10_000 }).toBe('司令台左側');
  const list = await (await page.request.get(`/api/projects/${PROJECT_ID}/venue-images`)).json();
  expect(list.images.map((m: { kind: string }) => m.kind).sort()).toEqual(['checkin', 'venue']);

  // ---- 管理者：ev-2 另外指定檢錄地點、上傳自己的檢錄處圖片 ----
  const adminView = await openGrade(page, mobile, 'admin');
  await adminView.getByTestId('grade-row').filter({ hasText: '跨三個場地' }).getByText('跨三個場地').click();
  await page.getByTestId(mobile ? 'event-detail' : 'inspector').getByRole('button', { name: '編輯', exact: true }).click();
  const form = page.getByRole('dialog').filter({ has: page.getByRole('heading', { name: '編輯賽程' }) });
  const placeInput = form.getByLabel('檢錄地點');
  await expect(placeInput).toHaveAttribute('placeholder', '預設：司令台左側');
  await placeInput.fill('穿堂前');
  await form.getByText('或上傳這個賽程的檢錄處圖片').click();
  const evSlot = form.getByTestId('event-checkin-image');
  await expect(evSlot).toContainText('使用場地預設：「A 跑道區」的檢錄處地圖');
  await evSlot.getByTestId('image-slot-input').setInputFiles({ name: 'ev2-checkin.png', mimeType: 'image/png', buffer: evPng });
  await expect(evSlot.getByTestId('image-slot-thumb')).toBeVisible({ timeout: 15_000 });
  await form.getByRole('button', { name: '儲存', exact: true }).click();
  await expect(form).toBeHidden();
  await expect.poll(async () => (await eventOf(page, 'ev-2')).checkInPlace, { timeout: 10_000 }).toBe('穿堂前');

  // ---- 導師 ----
  const view = await openGrade(page, mobile, 'teacher');
  const row1 = view.getByTestId('grade-row').filter({ hasText: '100M + 60M' });
  const row2 = view.getByTestId('grade-row').filter({ hasText: '跨三個場地' });
  await expect(row1.getByTestId('checkin-text')).toHaveText('檢錄 08:40・司令台左側');
  await expect(row2.getByTestId('checkin-text')).toHaveText('檢錄 10:10・穿堂前');
  const viewer = page.getByTestId('photo-viewer');
  const img = viewer.getByRole('img');

  await row1.getByTestId('venue-map-link').click();
  await expect(viewer.getByTestId('photo-viewer-caption')).toContainText('A 跑道區');
  await expect.poll(() => img.evaluate((el) => (el as HTMLImageElement).naturalWidth)).toBe(400);
  await closeViewer(page);

  await row1.getByTestId('checkin-map-link').click();
  await expect(viewer.getByTestId('photo-viewer-caption')).toHaveText('檢錄處：司令台左側');
  await closeViewer(page);

  await row2.getByTestId('checkin-map-link').click();
  await expect(viewer.getByTestId('photo-viewer-caption')).toHaveText('檢錄處：穿堂前');
  await expect.poll(() => img.evaluate((el) => (el as HTMLImageElement).naturalWidth)).toBe(320);
  await closeViewer(page);
});
