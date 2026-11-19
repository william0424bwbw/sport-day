import { expect, test } from '@playwright/test';
import { fixture, openAsAdmin, readProject, seedProject } from './helpers';

// 公告：管理者發布 → 所有人畫面上方看到（電腦版黃色跑馬燈、手機版黃色公告條）；點了到年級賽程；過期不顯示；導師沒有管理入口。

test('管理者發布公告，所有人上方看到；點了到年級賽程', async ({ page }, testInfo) => {
  const mobile = testInfo.project.name === 'mobile';
  await seedProject(page);
  if (mobile) {
    await openAsAdmin(page, '/settings');
  } else {
    await openAsAdmin(page);
    await expect(page.getByTestId('day-title')).toBeVisible({ timeout: 15_000 });
    await page.getByRole('button', { name: '公告', exact: true }).click();
  }
  const manager = page.getByTestId('announcement-manager');
  await expect(manager).toBeVisible({ timeout: 15_000 });
  await manager.getByLabel('新增公告').fill('五年級 60M 複賽名單已公布');
  await manager.getByLabel('顯示多久').selectOption({ label: '1 小時' });
  await manager.getByRole('button', { name: '發布公告' }).click();
  await expect(manager.getByTestId('announcement-list')).toContainText('五年級 60M 複賽名單已公布');

  // 存到雲端，有結束時間、連到年級賽程（預設）
  await expect
    .poll(async () => (await readProject(page)).settings?.announcements?.[0]?.text, { timeout: 15_000 })
    .toBe('五年級 60M 複賽名單已公布');
  const saved = (await readProject(page)).settings.announcements[0];
  expect(saved.link).toBe('grade');
  expect(saved.until - saved.createdAt).toBe(60 * 60_000);

  // 導師打開也看得到
  await page.goto(mobile ? '/?role=teacher' : '/?role=teacher');
  const bar = page.getByTestId('announcement-bar');
  await expect(bar).toBeVisible({ timeout: 15_000 });
  await expect(bar).toHaveAttribute('data-style', mobile ? 'banner' : 'ticker');
  await expect(bar).toContainText('五年級 60M 複賽名單已公布');
  if (mobile) await bar.getByRole('button', { name: /查看/ }).click();
  else await bar.getByTestId('announcement-item').click({ force: true }); // 跑馬燈一直在動，不等它停下來
  await expect(page.getByTestId(mobile ? 'grade-audiences' : 'desktop-grade')).toBeVisible();
});

test('過期的公告不顯示；導師沒有公告管理', async ({ page }, testInfo) => {
  const now = Date.now();
  await seedProject(page, {
    ...fixture(),
    settings: {
      announcements: [
        { id: 'old', text: '已經過期的公告', until: now - 60_000, createdAt: now - 120_000 },
        { id: 'new', text: '還在顯示的公告', until: now + 3_600_000, createdAt: now - 60_000 },
      ],
    },
  });
  const mobile = testInfo.project.name === 'mobile';
  await page.goto(mobile ? '/settings?role=teacher' : '/?role=teacher');
  const bar = page.getByTestId('announcement-bar');
  await expect(bar).toContainText('還在顯示的公告', { timeout: 15_000 });
  await expect(bar).not.toContainText('已經過期的公告');
  await expect(page.getByTestId('announcement-manager')).toHaveCount(0);
  await expect(page.getByRole('button', { name: '公告', exact: true })).toHaveCount(0);
});

test('預約公告：時間還沒到不顯示，清單標「預約」', async ({ page }, testInfo) => {
  const mobile = testInfo.project.name === 'mobile';
  await seedProject(page);
  if (mobile) {
    await openAsAdmin(page, '/settings');
  } else {
    await openAsAdmin(page);
    await expect(page.getByTestId('day-title')).toBeVisible({ timeout: 15_000 });
    await page.getByRole('button', { name: '公告', exact: true }).click();
  }
  const manager = page.getByTestId('announcement-manager');
  await expect(manager).toBeVisible({ timeout: 15_000 });
  await manager.getByLabel('新增公告').fill('明天八點開始檢錄');
  await manager.getByTestId('announcement-when').selectOption('later');
  // 預約在明天 08:00
  const d = new Date();
  d.setDate(d.getDate() + 1);
  const pad = (n: number) => String(n).padStart(2, '0');
  await manager.getByTestId('announcement-start').fill(`${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T08:00`);
  await manager.getByLabel('顯示多久').selectOption({ label: '2 小時' });
  await manager.getByRole('button', { name: '發布公告' }).click();
  await expect(manager.getByTestId('announcement-scheduled')).toContainText('08:00 開始');

  await expect.poll(async () => (await readProject(page)).settings?.announcements?.[0]?.startAt, { timeout: 15_000 }).toBeTruthy();
  const saved = (await readProject(page)).settings.announcements[0];
  expect(saved.until - saved.startAt).toBe(120 * 60_000);

  // 導師現在看不到
  await page.goto('/?role=teacher');
  await expect(page.getByTestId(mobile ? 'today-view' : 'day-title').or(page.locator('main')).first()).toBeVisible({ timeout: 15_000 });
  await expect(page.getByTestId('announcement-bar')).toHaveCount(0);
});
