import { expect, test, type Locator, type Page } from '@playwright/test';
import { ADMIN_TOKEN, fixture, openAdmin, PROJECT_ID, readProject, seedProject } from './helpers';

// 後台「賽前準備」：自動檢查分成階段並標上負責的組別、各組進度、各組待辦（各組只能勾自己這一組）、組別密碼；
// 「班級」頁最上面只剩一行摘要，點了到賽前準備。姓名都是假的。

const RECORD_PASSWORD = 'prep-2026';
const COMPETITION_PASSWORD = 'race-2026';
const admin = { Authorization: `Bearer ${ADMIN_TOKEN}`, 'Content-Type': 'application/json' };
const api = (path: string) => `/api/projects/${PROJECT_ID}${path}`;

const entry = (classCode: string, name: string) => ({
  id: `${classCode}-60M-男-1`, classCode, grade: 6, item: '60M', gender: '男', slot: 1, reserve: false, seat: null, name,
});

/** 清掉上一個測試留下的待辦、組別密碼（待辦和組別密碼不在賽程資料裡，seedProject 不會清） */
async function clearPrep(page: Page) {
  const res = await page.request.get(api('/prep-todos'), { headers: admin });
  const { todos } = (await res.json()) as { todos: { id: string }[] };
  for (const t of todos) await page.request.put(api('/prep-todos'), { headers: admin, data: { op: 'delete', id: t.id } });
  for (const g of ['competition', 'record', 'results', 'announce']) {
    await page.request.put(api(`/prep-passwords/${g}`), { headers: admin, data: { password: null } });
  }
}

const addTodo = (page: Page, id: string, text: string, groupId: string | null) =>
  page.request.put(api('/prep-todos'), { headers: admin, data: { op: 'add', id, text, groupId } });

test.beforeEach(async ({ page }) => {
  // 六年級 3 班，只有 601、602 交名單；沒有活動名稱；組別用預設
  await seedProject(page, { ...fixture(), settings: { classCounts: { 6: 3 } } });
  const left = (await (await page.request.get(api('/roster'))).json()) as { entries: { classCode: string }[] };
  const res = await page.request.put(api('/roster'), {
    headers: admin,
    data: { classes: [...new Set(['601', '602', '603', ...left.entries.map((e) => e.classCode)])], entries: [entry('601', '王檢一'), entry('602', '李檢二')] },
  });
  expect(res.ok()).toBe(true);
  await page.request.put(api('/record-password'), { headers: admin, data: { password: null } });
  await clearPrep(page);
});

test.afterEach(async ({ page }) => {
  await page.request.put(api('/record-password'), { headers: admin, data: { password: null } });
  await clearPrep(page);
});

/** 打開收起來的階段 */
async function openPhase(phase: Locator) {
  if ((await phase.getAttribute('data-open')) !== 'true') await phase.getByTestId('prep-phase-toggle').click();
  await expect(phase).toHaveAttribute('data-open', 'true');
}

const phaseOf = (scope: Locator, id: string) => scope.locator(`[data-testid="prep-phase"][data-phase="${id}"]`);
const groupOf = (scope: Locator, key: string) => scope.locator(`[data-testid="prep-group"][data-group="${key}"]`);
/** 自己加的待辦（不含依賽程自動列出的檢錄表） */
const ownTodos = (group: Locator) => group.locator('[data-testid="prep-todo"]:not([data-auto])');
const autoTodos = (group: Locator) => group.locator('[data-testid="prep-todo"][data-auto]');

test('「班級」頁只有一行摘要（含各組剩幾項），點了到賽前準備', async ({ page }) => {
  const app = await openAdmin(page, 'classes');
  const line = app.getByTestId('premeet-checklist');
  await expect(line).toContainText('賽前準備：');
  await expect(line.getByTestId('premeet-summary')).toContainText('項待處理', { timeout: 15_000 });
  // 名單沒交齊、抽籤都是競賽組的事
  await expect(line.getByTestId('premeet-summary')).toContainText('競賽組');
  await expect(line).toHaveAttribute('data-state', 'todo');
  // 不再在班級頁列出每一項
  await expect(app.getByTestId('premeet-item')).toHaveCount(0);
  await line.click();
  await expect(page).toHaveURL(/\/admin\/prep$/);
  await expect(app).toHaveAttribute('data-section', 'prep');
  await expect(app.getByTestId('admin-section-title')).toHaveText('賽前準備');
});

test('自動檢查依階段列出、標上負責的組別，點一項到對應的後台頁面', async ({ page }) => {
  const app = await openAdmin(page, 'prep');
  const prep = app.getByTestId('prep-page');
  await expect(prep.getByTestId('premeet-summary')).toContainText('項待處理', { timeout: 15_000 });
  await expect(prep.getByTestId('prep-phase')).toHaveCount(6);
  await expect(prep.getByTestId('prep-phase').first()).toContainText('基本設定');

  // ① 基本設定：活動名稱、紀錄組密碼都還沒做，待處理排在前面；活動名稱是管理組的事
  const basics = phaseOf(prep, 'basics');
  await expect(basics).toHaveAttribute('data-open', 'true');
  await expect(basics.locator('[data-check="meetName"]')).toHaveAttribute('data-state', 'todo');
  await expect(basics.locator('[data-check="meetName"]').getByTestId('premeet-group')).toHaveText('管理組');
  await expect(basics.locator('[data-check="recordPassword"]')).toHaveAttribute('data-state', 'todo', { timeout: 15_000 });
  await expect(basics.getByTestId('premeet-item').first()).toHaveAttribute('data-state', 'todo');

  // ③ 選手名單：603 還沒交（競賽組負責催）
  const rosterPhase = phaseOf(prep, 'roster');
  await expect(rosterPhase.getByTestId('prep-phase-progress')).toContainText('0 / 1', { timeout: 15_000 });
  const roster = rosterPhase.locator('[data-testid="premeet-item"][data-check="roster"]');
  await expect(roster).toHaveAttribute('data-state', 'todo');
  await expect(roster.getByTestId('premeet-count')).toHaveText('1');
  await expect(roster.getByTestId('premeet-details')).toContainText('603');
  await expect(roster.getByTestId('premeet-group')).toHaveText('競賽組');

  // 點擊區至少 44px（手機好按）
  const box = await roster.getByRole('link').boundingBox();
  expect(box?.height ?? 0).toBeGreaterThanOrEqual(44);

  await roster.getByRole('link').click();
  await expect(page).toHaveURL(/\/admin\/roster$/);
  await expect(app).toHaveAttribute('data-section', 'roster');
});

test('處理好之後按「重新檢查」，該項變成完成', async ({ page }) => {
  const app = await openAdmin(page, 'prep');
  const prep = app.getByTestId('prep-page');
  const pw = phaseOf(prep, 'basics').locator('[data-check="recordPassword"]');
  await expect(pw).toHaveAttribute('data-state', 'todo', { timeout: 15_000 });

  expect((await page.request.put(api('/record-password'), { headers: admin, data: { password: 'check-2026' } })).ok()).toBe(true);
  await prep.getByTestId('premeet-refresh').click();
  await expect(pw).toHaveAttribute('data-state', 'ok', { timeout: 15_000 });

  // 雲端資料檢查（v_integrity_issues）：正常資料沒有問題，顯示「資料完整」
  const schedule = phaseOf(prep, 'schedule');
  await openPhase(schedule);
  const integrity = schedule.locator('[data-check="dbIntegrity"]');
  await expect(integrity).toHaveAttribute('data-state', 'ok', { timeout: 15_000 });
  await expect(integrity).toContainText('資料完整');
});

test('各組進度與篩選：只看某一組，記在這台裝置', async ({ page }) => {
  const app = await openAdmin(page, 'prep');
  const prep = app.getByTestId('prep-page');
  const rows = prep.getByTestId('prep-group-summary').getByTestId('prep-group-row');
  await expect(rows).toHaveCount(5);
  await expect(rows.first()).toContainText('管理組');
  await expect(prep.locator('[data-testid="prep-group-row"][data-group="competition"]')).toContainText('還有', { timeout: 15_000 });

  await prep.locator('[data-testid="prep-filter-chip"][data-group="competition"]').click();
  await expect(prep.locator('[data-testid="prep-filter-chip"][data-group="competition"]')).toHaveAttribute('aria-pressed', 'true');
  // 只剩競賽組負責的檢查（催交名單、抽籤）和競賽組的待辦
  await expect(prep.getByTestId('prep-group')).toHaveCount(1);
  await expect(groupOf(prep, 'competition')).toBeVisible();
  await expect(prep.locator('[data-check="meetName"]')).toHaveCount(0);
  await expect(prep.locator('[data-check="roster"]')).toHaveCount(1);
  await expect(prep.locator('[data-check="draws"]')).toHaveCount(1);

  await page.reload();
  await expect(app.locator('[data-testid="prep-filter-chip"][data-group="competition"]')).toHaveAttribute('aria-pressed', 'true', { timeout: 15_000 });
  await app.locator('[data-testid="prep-filter-chip"][data-group="all"]').click();
  await expect(app.getByTestId('prep-group')).toHaveCount(5);
});

test('管理者：建議按「加入」才存，可以打勾、修改、刪除任何一組', async ({ page }) => {
  const app = await openAdmin(page, 'prep');
  const prep = app.getByTestId('prep-page');
  const comp = groupOf(prep, 'competition');
  await expect(comp).toHaveAttribute('data-can-tick', 'true');
  await expect(comp.getByTestId('prep-group-duty')).toContainText('賽程與場地');

  // 還沒有待辦：自動顯示建議，不會自動存
  const suggestions = comp.getByTestId('prep-suggestions');
  await expect(suggestions).toBeVisible();
  await expect(suggestions.getByTestId('prep-suggestion')).toHaveCount(4);
  const before = await (await page.request.get(api('/prep-todos'), { headers: admin })).json();
  expect(before.todos).toEqual([]);

  await suggestions.getByRole('button', { name: '加入「借發令槍與子彈」' }).click();
  const item = ownTodos(comp);
  await expect(item).toHaveCount(1);
  await expect(item).toContainText('借發令槍與子彈');
  await expect(item).toHaveAttribute('data-done', 'false');
  // 有待辦之後建議收起來，按「看建議」才顯示
  await expect(comp.getByTestId('prep-suggestions')).toHaveCount(0);
  await expect(comp.getByTestId('prep-suggestions-toggle')).toHaveText('看建議');

  // 自己新增、打勾
  await comp.getByTestId('prep-todo-input').fill('借大聲公');
  await comp.getByTestId('prep-todo-add').click();
  await expect(item).toHaveCount(2);
  await item.filter({ hasText: '借發令槍與子彈' }).getByTestId('prep-todo-check').check();
  await expect(item.filter({ hasText: '借發令槍與子彈' })).toHaveAttribute('data-done', 'true');
  await expect(item.filter({ hasText: '借發令槍與子彈' })).toContainText('管理者勾的');
  // 進度：自己加的 2 項＋依賽程自動列出的檢錄表（還沒勾）
  const sheets = await autoTodos(comp).count();
  await expect(comp.getByTestId('prep-group-progress')).toContainText(`1 / ${sheets + 2}`);

  // 修改
  const loud = item.filter({ hasText: '借大聲公' });
  await loud.getByTestId('prep-todo-edit').click();
  // 進入修改後文字變成輸入框，用 hasText 找不到這一列了：直接找正在修改的輸入框（一次只會有一個）
  await comp.getByTestId('prep-todo-edit-input').fill('借大聲公兩支');
  await comp.getByTestId('prep-todo-edit-save').click();
  await expect(comp).toContainText('借大聲公兩支');

  // 存到雲端（和賽程分開存，不會動到賽程資料）
  await expect
    .poll(async () => {
      const res = await (await page.request.get(api('/prep-todos'), { headers: admin })).json();
      return (res.todos as { text: string; done: boolean; groupId: string }[]).map((t) => `${t.groupId}:${t.text}:${t.done}`).sort();
    }, { timeout: 15_000 })
    .toEqual(['competition:借大聲公兩支:false', 'competition:借發令槍與子彈:true']);
  expect((await readProject(page)).settings?.prepTodos).toBeUndefined();

  // 刪除（要確認）
  await ownTodos(comp).filter({ hasText: '借大聲公兩支' }).getByTestId('prep-todo-delete').click();
  const confirm = page.getByRole('dialog').filter({ has: page.getByRole('heading', { name: '刪除這項待辦？' }) });
  await confirm.getByRole('button', { name: '刪除', exact: true }).click();
  await expect(ownTodos(comp)).toHaveCount(1);

  // 重新打開：清單還在
  await page.reload();
  await expect(ownTodos(groupOf(app, 'competition'))).toHaveCount(1, { timeout: 15_000 });
});

test('管理者在「管理組別」設定組長、權責和組別密碼', async ({ page }) => {
  const app = await openAdmin(page, 'prep');
  const editor = app.getByTestId('prep-group-editor');
  await editor.getByTestId('prep-group-editor-toggle').click();
  const comp = editor.locator('[data-testid="prep-group-edit"][data-group="competition"]');
  await comp.getByTestId('prep-group-leader-input').fill('王老師');
  await editor.getByTestId('prep-group-save').click();
  await expect(groupOf(app, 'competition').getByTestId('prep-group-leader')).toHaveText('組長：王老師');
  await expect.poll(async () => (await readProject(page)).settings?.prepGroups?.[0]?.leader, { timeout: 15_000 }).toBe('王老師');

  // 每一組有分享連結（正式版、練習場）
  await expect(comp.getByTestId('prep-group-links')).toContainText('給競賽組的連結');
  await expect(comp.getByTestId('prep-group-copy-link')).toBeVisible();

  await comp.getByTestId('prep-group-password-input').fill(COMPETITION_PASSWORD);
  await comp.getByTestId('prep-group-password-set').click();
  await expect(comp.getByTestId('prep-group-password-state')).toHaveText('已設定密碼', { timeout: 15_000 });
  // 密碼不在大家都讀得到的設定裡
  expect(JSON.stringify((await readProject(page)).settings ?? {})).not.toContain(COMPETITION_PASSWORD);
});

/** 各組進度那一列的「還有 N 項」（沒有 = 0） */
async function remainingOf(row: Locator) {
  const m = /還有 (\d+) 項/.exec((await row.textContent()) ?? '');
  return m ? Number(m[1]) : 0;
}

test('管理者改「自動檢查歸哪一組」：標籤、各組進度跟著變，重新整理後還在，可以恢復預設', async ({ page }) => {
  const app = await openAdmin(page, 'prep');
  const prep = app.getByTestId('prep-page');
  const roster = phaseOf(prep, 'roster').locator('[data-testid="premeet-item"][data-check="roster"]');
  await expect(roster).toHaveAttribute('data-state', 'todo', { timeout: 15_000 });
  await expect(roster.getByTestId('premeet-group')).toHaveText('競賽組');
  // 紀錄組負責的抽籤也讀完了，各組剩幾項才不會再變
  await expect(phaseOf(prep, 'draws').locator('[data-check="draws"]')).not.toHaveAttribute('data-state', 'loading', { timeout: 15_000 });
  const recordRow = prep.locator('[data-testid="prep-group-row"][data-group="record"]');
  const compRow = prep.locator('[data-testid="prep-group-row"][data-group="competition"]');
  const recordBefore = await remainingOf(recordRow);
  const compBefore = await remainingOf(compRow);
  expect(compBefore).toBeGreaterThan(0);

  const editor = prep.getByTestId('prep-check-group-editor');
  await editor.getByTestId('prep-check-group-editor-toggle').click();
  const row = editor.locator('[data-testid="prep-check-group-row"][data-check="roster"]');
  await expect(row).toContainText('各班選手名單已匯入');
  await expect(row).toHaveAttribute('data-changed', 'false');
  await expect(editor.getByTestId('prep-check-group-reset')).toBeDisabled();
  await row.getByTestId('prep-check-group-select').selectOption('record');
  await expect(row).toHaveAttribute('data-changed', 'true');
  await expect(row.getByTestId('prep-check-group-default')).toContainText('預設：競賽組');

  // 標籤、各組進度跟著變
  await expect(roster.getByTestId('premeet-group')).toHaveText('紀錄組');
  await expect(recordRow).toContainText(`還有 ${recordBefore + 1} 項`);
  if (compBefore > 1) await expect(compRow).toContainText(`還有 ${compBefore - 1} 項`);
  else await expect(compRow).not.toContainText('還有');
  await expect.poll(async () => (await readProject(page)).settings?.prepCheckGroups, { timeout: 15_000 }).toEqual({ roster: 'record' });

  // 重新整理：還在
  await page.reload();
  const roster2 = phaseOf(app.getByTestId('prep-page'), 'roster').locator('[data-testid="premeet-item"][data-check="roster"]');
  await expect(roster2.getByTestId('premeet-group')).toHaveText('紀錄組', { timeout: 15_000 });

  // 恢復預設：拿掉這個設定
  const editor2 = app.getByTestId('prep-check-group-editor');
  await editor2.getByTestId('prep-check-group-editor-toggle').click();
  await expect(editor2.locator('[data-testid="prep-check-group-row"][data-check="roster"]')).toHaveAttribute('data-changed', 'true');
  await editor2.getByTestId('prep-check-group-reset').click();
  await expect(roster2.getByTestId('premeet-group')).toHaveText('競賽組');
  await expect(editor2.locator('[data-testid="prep-check-group-row"][data-check="roster"]')).toHaveAttribute('data-changed', 'false');
  await expect.poll(async () => (await readProject(page)).settings?.prepCheckGroups ?? null, { timeout: 15_000 }).toBeNull();
});

test('各組用組別密碼登入：只能勾自己這一組，別組的只能看', async ({ page }) => {
  expect((await page.request.put(api('/prep-passwords/competition'), { headers: admin, data: { password: COMPETITION_PASSWORD } })).ok()).toBe(true);
  expect((await addTodo(page, 'e2e-c1', '借發令槍與子彈', 'competition')).ok()).toBe(true);
  expect((await addTodo(page, 'e2e-r1', '匯入各班選手名單', 'record')).ok()).toBe(true);

  // 導師打開：只看到登入卡（有「各組登入」），看不到內容
  await page.goto('/admin/prep');
  const app = page.getByTestId('admin-app');
  const card = app.getByTestId('admin-login-card');
  await expect(card).toBeVisible({ timeout: 15_000 });
  await expect(app.getByTestId('prep-page')).toHaveCount(0);
  await expect(app.getByTestId('admin-nav')).toHaveCount(0);

  // 先選身分（P6），再輸入那一組的密碼
  await card.locator('[data-testid="login-identity"][data-id="competition"]').click();
  const form = card.getByTestId('group-login');
  await form.getByLabel('競賽組的密碼').fill('wrong-password');
  await form.getByRole('button', { name: '登入' }).click();
  await expect(form.getByRole('alert')).toContainText('密碼不對');
  await form.getByLabel('競賽組的密碼').fill(COMPETITION_PASSWORD);
  await form.getByRole('button', { name: '登入' }).click();

  const prep = app.getByTestId('prep-page');
  await expect(prep).toBeVisible({ timeout: 15_000 });
  await expect(app.getByTestId('admin-identity')).toHaveText('競賽組');
  // 競賽組：賽前準備＋分工預設分給競賽組的頁面
  await expect(app.getByTestId('admin-nav').getByRole('link')).toHaveText(['賽前準備', '選手名單', '抽籤分組', '頒獎・司令台', '表格列印・匯出']);

  const comp = groupOf(prep, 'competition');
  const rec = groupOf(prep, 'record');
  await expect(comp).toHaveAttribute('data-can-tick', 'true');
  await expect(rec).toHaveAttribute('data-can-tick', 'false');
  await expect(rec.getByTestId('prep-todo-check')).toBeDisabled();
  await expect(rec.getByTestId('prep-todo-input')).toHaveCount(0);
  await expect(groupOf(prep, 'admin').getByTestId('prep-todo-input')).toHaveCount(0);

  await ownTodos(comp).getByTestId('prep-todo-check').check();
  await expect(ownTodos(comp)).toHaveAttribute('data-done', 'true');
  await expect
    .poll(async () => {
      const res = await (await page.request.get(api('/prep-todos'), { headers: admin })).json();
      return (res.todos as { id: string; done: boolean; doneBy?: string }[]).find((t) => t.id === 'e2e-c1');
    }, { timeout: 15_000 })
    .toMatchObject({ done: true, doneBy: 'competition' });

  // 檢錄表依賽程自動列出（每張一項）：第一次勾才存到雲端，不能改、刪；別組（紀錄組）不會有
  // 打勾後做完的排到後面：用文字固定是哪一張
  const sheetText = (await autoTodos(comp).first().getByTestId('prep-todo-text').or(autoTodos(comp).first()).first().innerText()).split('（')[0];
  const sheet = autoTodos(comp).filter({ hasText: sheetText });
  await expect(sheet).toContainText('印好檢錄表：');
  await expect(sheet).toContainText('自動列出');
  await expect(sheet.getByTestId('prep-todo-edit')).toHaveCount(0);
  await expect(sheet.getByTestId('prep-todo-delete')).toHaveCount(0);
  await expect(autoTodos(rec)).toHaveCount(0);
  const sheetCount = await autoTodos(comp).count();
  expect(sheetCount).toBeGreaterThan(0);
  const before = (await (await page.request.get(api('/prep-todos'), { headers: admin })).json()) as { todos: { id: string }[] };
  expect(before.todos.some((t) => t.id.startsWith('checkin-'))).toBe(false);
  await sheet.getByTestId('prep-todo-check').check();
  await expect(sheet).toHaveAttribute('data-done', 'true');
  await expect(sheet).toContainText('競賽組勾的');
  await expect
    .poll(async () => {
      const res = await (await page.request.get(api('/prep-todos'), { headers: admin })).json();
      return (res.todos as { id: string; done: boolean; doneBy?: string; groupId: string }[]).filter((t) => t.id.startsWith('checkin-'));
    }, { timeout: 15_000 })
    .toEqual([expect.objectContaining({ done: true, doneBy: 'competition', groupId: 'competition' })]);
  // 進度：自己加的 1 項＋檢錄表 sheetCount 項，勾了 2 項
  await expect(comp.getByTestId('prep-group-progress')).toContainText(`2 / ${sheetCount + 1}`);

  // 管理者才讀得到的項目顯示「只有管理者看得到」；自動檢查不能點過去
  const final = phaseOf(prep, 'final');
  await openPhase(final);
  await expect(final.locator('[data-check="namedVersion"]')).toHaveAttribute('data-state', 'hidden');
  await expect(prep.getByTestId('premeet-item').getByRole('link')).toHaveCount(0);
  await expect(app.getByTestId('prep-group-editor')).toHaveCount(0);

  // 重新打開：這台裝置記得組別密碼
  await page.reload();
  await expect(app.getByTestId('admin-identity')).toHaveText('競賽組', { timeout: 15_000 });
});

test('紀錄組密碼：等同紀錄組，可以勾紀錄組的待辦，不能勾別組', async ({ page }) => {
  expect((await addTodo(page, 'e2e-r1', '匯入各班選手名單', 'record')).ok()).toBe(true);
  expect((await addTodo(page, 'e2e-s1', '確認積分規則', 'results')).ok()).toBe(true);
  expect((await page.request.put(api('/record-password'), { headers: admin, data: { password: RECORD_PASSWORD } })).ok()).toBe(true);
  await page.addInitScript((pw) => localStorage.setItem('sport-day:v1:recordPassword:school-sports-115', pw), RECORD_PASSWORD);
  await page.goto('/admin/prep');
  const app = page.getByTestId('admin-app');
  await expect(app.getByTestId('admin-identity')).toHaveText('紀錄組', { timeout: 15_000 });
  await expect(app.getByTestId('admin-section-title')).toHaveText('賽前準備');
  const prep = app.getByTestId('prep-page');

  // 紀錄組能登入 = 紀錄組密碼已設定；版本紀錄、雲端資料檢查只有管理者看得到（不會一直轉圈）
  const basics = phaseOf(prep, 'basics');
  await openPhase(basics);
  await expect(basics.locator('[data-check="recordPassword"]')).toHaveAttribute('data-state', 'ok', { timeout: 15_000 });
  const schedule = phaseOf(prep, 'schedule');
  await openPhase(schedule);
  await expect(schedule.locator('[data-check="dbIntegrity"]')).toHaveAttribute('data-state', 'hidden');
  await expect(schedule.locator('[data-check="dbIntegrity"]')).toContainText('只有管理者看得到');

  const rec = groupOf(prep, 'record');
  await expect(rec).toHaveAttribute('data-can-tick', 'true');
  await expect(groupOf(prep, 'results')).toHaveAttribute('data-can-tick', 'false');
  await expect(groupOf(prep, 'results').getByTestId('prep-todo-check')).toBeDisabled();
  // 管理者加的項目：紀錄組可以勾，不能改、刪
  await expect(rec.getByTestId('prep-todo-edit')).toHaveCount(0);
  await rec.getByTestId('prep-todo-check').check();
  await expect(rec.getByTestId('prep-todo')).toHaveAttribute('data-done', 'true');
  await expect(rec.getByTestId('prep-todo')).toContainText('紀錄組勾的');
});

test('分工問答：一題一題選、當場新增組別；分到抽籤的組別登入後看得到抽籤分組', async ({ page, browser }) => {
  const app = await openAdmin(page, 'prep');
  const section = app.getByTestId('staff-jobs');
  await section.getByTestId('staff-jobs-toggle').click();
  await expect(section.locator('[data-job="draw"] [data-testid="staff-job-owner"]')).toHaveText('競賽組');
  await section.getByTestId('staff-quiz-open').click();

  const quiz = page.getByTestId('staff-quiz');
  const card = quiz.getByTestId('staff-quiz-card');
  // 第 1 題：選手名單（不改，下一題）
  await expect(card).toHaveAttribute('data-job', 'roster');
  await page.getByTestId('staff-quiz-next').click();
  // 第 2 題：抽籤分組 → 點紀錄組（B），自動換下一題
  await expect(card).toHaveAttribute('data-job', 'draw');
  await card.getByTestId('staff-quiz-choice').filter({ hasText: '紀錄組' }).click();
  await expect(card).toHaveAttribute('data-job', 'record');
  await page.getByTestId('staff-quiz-next').click();
  // 第 4 題：成績公布 → 當場新增「頒獎組」並選它
  await expect(card).toHaveAttribute('data-job', 'awards');
  await card.getByTestId('staff-quiz-add-group').click();
  await card.getByTestId('staff-quiz-new-group').fill('頒獎組');
  await card.getByRole('button', { name: '新增並選這組' }).click();
  await expect(card).toHaveAttribute('data-job', 'ceremony');
  await page.getByTestId('staff-quiz-next').click();
  await expect(card).toHaveAttribute('data-job', 'awardCall');
  await page.getByTestId('staff-quiz-next').click();
  await expect(card).toHaveAttribute('data-job', 'tables');
  await page.getByTestId('staff-quiz-next').click();

  const summary = quiz.getByTestId('staff-quiz-summary');
  await expect(summary.locator('[data-job="draw"]')).toContainText('紀錄組');
  await expect(summary.locator('[data-job="awards"]')).toContainText('頒獎組');
  await expect(summary).toContainText('紀錄組：賽前準備、抽籤分組、成績登錄');
  await page.getByTestId('staff-quiz-save').click();
  await expect(section.locator('[data-job="draw"] [data-testid="staff-job-owner"]')).toHaveText('紀錄組');

  await expect
    .poll(async () => (await readProject(page)).settings?.staffJobs?.draw, { timeout: 15_000 })
    .toBe('record');
  const settings = (await readProject(page)).settings;
  const award = (settings.prepGroups as { id: string; name: string }[]).find((g) => g.name === '頒獎組');
  expect(award).toBeTruthy();
  expect(settings.staffJobs.awards).toBe(award!.id);

  // 紀錄組（另一台裝置、沒有管理者密碼）登入：選單多了抽籤分組，打得開
  expect((await page.request.put(api('/record-password'), { headers: admin, data: { password: RECORD_PASSWORD } })).ok()).toBe(true);
  const ctx = await browser.newContext();
  const other = await ctx.newPage();
  await other.goto('/admin');
  await other.locator('[data-testid="login-identity"][data-id="record"]').click();
  const form = other.getByTestId('group-login');
  await form.getByLabel('紀錄組的密碼').fill(RECORD_PASSWORD);
  await form.getByRole('button', { name: '登入' }).click();
  const otherApp = other.getByTestId('admin-app');
  await expect(otherApp.getByTestId('admin-nav').getByRole('link')).toHaveText(['賽前準備', '抽籤分組', '成績登錄'], { timeout: 15_000 });
  await otherApp.getByTestId('admin-nav').getByRole('link', { name: '抽籤分組' }).click();
  await expect(otherApp.getByTestId('draw-editor')).toBeVisible({ timeout: 15_000 });
  await ctx.close();
});
