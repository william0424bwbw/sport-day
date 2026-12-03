import { expect, test, type Page } from '@playwright/test';
import { ADMIN_TOKEN, fixture, openAsAdmin, PROJECT_ID, seedProject } from './helpers';

// 待辦小圓點：每一頁右下角，圓裡寫組別簡稱、紅點是還沒做的件數。
// 管理組看每一組（往下滑），各組只看自己這一組；可以打勾、新增；別人加待辦時跳提示。導師看不到。

const SHOTS = process.env.SHOT_DIR;
const ANNOUNCE_PASSWORD = 'mic-2026';
const admin = { Authorization: `Bearer ${ADMIN_TOKEN}`, 'Content-Type': 'application/json' };
const api = (path: string) => `/api/projects/${PROJECT_ID}${path}`;

async function clearPrep(page: Page) {
  const { todos } = (await (await page.request.get(api('/prep-todos'), { headers: admin })).json()) as { todos: { id: string }[] };
  for (const t of todos) await page.request.put(api('/prep-todos'), { headers: admin, data: { op: 'delete', id: t.id } });
  await page.request.put(api('/prep-passwords/announce'), { headers: admin, data: { password: null } });
}

const addTodo = (page: Page, id: string, text: string, groupId: string | null) =>
  page.request.put(api('/prep-todos'), { headers: admin, data: { op: 'add', id, text, groupId } });

test.beforeEach(async ({ page }) => {
  // 一筆有名單的賽程 → 賽前準備自動列出一張「印好檢錄表」（競賽組）
  const data = fixture();
  data.events.push({ id: 'ev-bubble', dateId: 'd1', venueIds: ['A'], startMin: 480, endMin: 510, title: '六年級 60M 預賽', audienceIds: ['六年級'] });
  await seedProject(page, { ...data, settings: { classCounts: { 6: 2 } } });
  const roster = [{ id: '601-60M-男-1', classCode: '601', grade: 6, item: '60M', gender: '男', slot: 1, reserve: false, seat: null, name: '王泡一' }];
  expect((await page.request.put(api('/roster'), { headers: admin, data: { classes: ['601', '602'], entries: roster } })).ok()).toBe(true);
  await clearPrep(page);
  expect((await addTodo(page, 'b-a1', '存一份正式版本（定稿）', null)).ok()).toBe(true);
  expect((await addTodo(page, 'b-c1', '借發令槍與子彈', 'competition')).ok()).toBe(true);
  expect((await addTodo(page, 'b-c2', '印好選手名單', 'competition')).ok()).toBe(true);
  expect((await addTodo(page, 'b-s1', '準備廣播稿與頒獎唱名稿', 'announce')).ok()).toBe(true);
});

test.afterEach(async ({ page }) => {
  await clearPrep(page);
});

test('管理組：小圓點「管」＋全部件數，點開看到每一組；打勾、新增', async ({ page }, testInfo) => {
  const mobile = testInfo.project.name === 'mobile';
  await openAsAdmin(page);
  const bubble = page.getByTestId('todo-bubble');
  const count = page.getByTestId('todo-bubble-count');
  await expect(bubble).toHaveText(/^管\d+$/, { timeout: 15_000 });
  if (SHOTS) await page.screenshot({ path: `${SHOTS}/b1-小圓點-${testInfo.project.name}.png` });

  await bubble.click();
  const panel = page.getByTestId('todo-panel');
  // 紅點 = 自己加的 4 項＋賽前準備依賽程列出的檢錄表（範例資料有幾筆 60M 賽程就有幾張）
  const printing = panel.locator('[data-testid="todo-section"][data-group="competition"] [data-testid="todo-printing"] [data-testid="todo-row"]');
  await expect(printing.first()).toBeVisible({ timeout: 15_000 });
  const p = await printing.count();
  await expect(count).toHaveText(String(4 + p));
  const sections = panel.getByTestId('todo-section');
  // 管理組在最前面，接著每一組（往下滑）
  await expect(sections.first()).toHaveAttribute('data-group', 'admin');
  await expect(panel.locator('[data-testid="todo-section"][data-group="competition"] [data-testid="todo-pending"] [data-testid="todo-row"]')).toHaveText([
    /借發令槍與子彈/,
    /印好選手名單/,
  ]);
  await expect(panel.locator('[data-testid="todo-section"][data-group="announce"]')).toContainText('公告組（司令台）');
  // 賽前準備依賽程列出的「印好檢錄表」也在小圓點裡
  await expect(panel.locator('[data-testid="todo-section"][data-group="competition"] [data-testid="todo-printing"]')).toContainText('印好檢錄表：六年級 60M 預賽');
  if (SHOTS) await page.screenshot({ path: `${SHOTS}/b2-管理組清單-${testInfo.project.name}.png` });

  // 打勾：件數少一
  const comp = panel.locator('[data-testid="todo-section"][data-group="competition"]');
  await comp.getByRole('button', { name: '完成：借發令槍與子彈' }).click();
  await expect(count).toHaveText(String(3 + p));
  // 檢錄表印好了：勾掉（第一次勾 = 存一筆再打勾）
  await comp.getByTestId('todo-printing').getByRole('button', { name: /完成：印好檢錄表：六年級 60M 預賽/ }).click();
  await expect(count).toHaveText(String(2 + p));
  await expect(comp.getByTestId('todo-printing')).not.toContainText('六年級 60M 預賽');
  await expect(comp.getByTestId('todo-show-done')).toHaveText(/做完的 2 項/);

  // 新增（小視窗）
  await comp.getByTestId('todo-add').click();
  const win = page.getByTestId('todo-add-window');
  await win.getByTestId('todo-add-input').fill('確認終點計時器電池');
  if (SHOTS && !mobile) await page.screenshot({ path: `${SHOTS}/b3-新增小視窗.png` });
  await win.getByTestId('todo-add-save').click();
  await expect(win).toHaveCount(0);
  await expect(count).toHaveText(String(3 + p));
  await expect(comp.getByTestId('todo-pending').getByTestId('todo-row').last()).toContainText('確認終點計時器電池');
  await page.keyboard.press('Escape');

  // 擋到東西時可以上下拖；放開不算點擊，重新整理後位置還在
  const before = (await bubble.boundingBox())!;
  await page.mouse.move(before.x + before.width / 2, before.y + before.height / 2);
  await page.mouse.down();
  await page.mouse.move(before.x + before.width / 2, before.y - 150, { steps: 8 });
  await page.mouse.up();
  await expect(page.getByTestId('todo-panel')).toHaveCount(0);
  const after = (await bubble.boundingBox())!;
  expect(before.y - after.y).toBeGreaterThan(100);
  await page.reload();
  await expect(bubble).toBeVisible({ timeout: 15_000 });
  expect(Math.abs((await bubble.boundingBox())!.y - after.y)).toBeLessThan(4);
});

test('各組（司令台）：小圓點「司」只看自己這一組；別人加待辦時跳提示；導師看不到', async ({ page }) => {
  // 導師：沒有小圓點
  await page.goto('/');
  await expect(page.getByTestId('app-header').or(page.locator('body'))).toBeVisible();
  await page.waitForTimeout(1500);
  await expect(page.getByTestId('todo-bubble')).toHaveCount(0);

  // 司令台組用組別密碼登入（記在這台裝置）
  expect((await page.request.put(api('/prep-passwords/announce'), { headers: admin, data: { password: ANNOUNCE_PASSWORD } })).ok()).toBe(true);
  await page.evaluate(
    ([key, pw]) => localStorage.setItem(key, JSON.stringify({ groupId: 'announce', password: pw })),
    [`sport-day:v1:prepLogin:${PROJECT_ID}`, ANNOUNCE_PASSWORD],
  );
  await page.reload();
  const bubble = page.getByTestId('todo-bubble');
  await expect(bubble).toHaveText(/^司1$/, { timeout: 15_000 });
  await bubble.click();
  await expect(page.getByTestId('todo-section')).toHaveCount(1);
  await expect(page.getByTestId('todo-section')).toHaveAttribute('data-group', 'announce');
  await page.keyboard.press('Escape');

  // 管理者加一項給司令台：小圓點變 2，跳提示
  expect((await addTodo(page, 'b-s2', '借音響與麥克風', 'announce')).ok()).toBe(true);
  await expect(page.getByTestId('todo-bubble-count')).toHaveText('2', { timeout: 15_000 });
  await expect(page.getByText('新的待辦：借音響與麥克風')).toBeVisible();
});
