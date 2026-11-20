import { expect, test } from '@playwright/test';
import { ADMIN_TOKEN, fixture, PROJECT_ID, seedProject } from './helpers';

// 年級賽程選班級後，每個賽程項目下面列出本班選手（不是整份總名單）；簡易賽程表也有。姓名都是假的。

const entry = (classCode: string, item: string, gender: '男' | '女', slot: number, name: string, seat: string | null = null) => ({
  id: `${classCode}-${item}-${gender}-${slot}`, classCode, grade: Number(classCode[0]), item, gender, slot, reserve: false, seat, name,
});

test.beforeEach(async ({ page }) => {
  const data = fixture();
  // 正式資料裡 100M + 60M 決賽沒勾受眾（空陣列 = 每個年級都看得到）
  data.events.find((e: { id: string }) => e.id === 'ev-1').audienceIds = [];
  data.events.push(
    { id: 'ev-sb', dateId: 'd1', venueIds: ['A'], startMin: 480, endMin: 540, title: '五年級 壘球擲遠 (女＋男)', audienceIds: ['五年級'] },
    { id: 'ev-hj', dateId: 'd1', venueIds: ['B'], startMin: 600, endMin: 660, title: '五、六年級女子組 跳高決賽', audienceIds: ['五年級', '六年級'] },
  );
  await seedProject(page, { ...data, settings: { classCounts: { 5: 2 } } });
  const res = await page.request.put(`/api/projects/${PROJECT_ID}/roster`, {
    headers: { Authorization: `Bearer ${ADMIN_TOKEN}`, 'Content-Type': 'application/json' },
    data: {
      classes: ['501', '502'],
      entries: [
        entry('501', '壘球擲遠', '男', 1, '王壘一', '3'),
        entry('501', '壘球擲遠', '男', 2, '李壘二'),
        entry('501', '壘球擲遠', '女', 1, '陳壘三'),
        entry('501', '壘球擲遠', '女', 2, '林壘四'),
        entry('501', '跳高', '女', 1, '吳跳高'),
        entry('501', '60M', '男', 1, '張短跑'),
        entry('502', '壘球擲遠', '男', 1, '周隔壁'),
      ],
    },
  });
  expect(res.ok()).toBe(true);
});

test('選班級後每個項目下面列出本班選手', async ({ page }, testInfo) => {
  const mobile = testInfo.project.name === 'mobile';
  if (mobile) await page.goto('/grade?role=teacher');
  else {
    await page.goto('/?role=teacher');
    await page.getByTestId('view-grade').click();
  }
  await page.getByTestId('grade-audiences').selectOption('五年級');
  await page.getByTestId('grade-classes').selectOption('501');

  const row = (title: RegExp) => page.getByTestId('grade-row').filter({ hasText: title });
  const softball = row(/壘球擲遠/).getByTestId('event-roster');
  await expect(softball).toContainText('3號 王○一'); // 名單預設遮名
  await expect(softball).toContainText('李○二');
  await expect(softball).toContainText('陳○三');
  await expect(softball).toContainText('林○四');
  await expect(softball).not.toContainText('周○壁'); // 別班不列
  await expect(row(/跳高/).getByTestId('event-roster')).toContainText('吳○高');
  await expect(row(/100M \+ 60M/).getByTestId('event-roster')).toContainText('張○跑');

  // 換 502：沒報跳高的顯示提示
  await page.getByTestId('grade-classes').selectOption('502');
  await expect(row(/壘球擲遠/).getByTestId('event-roster')).toContainText('周○壁');
  await expect(row(/跳高/).getByTestId('event-roster-empty')).toContainText('502 沒有報這一項');

  // 簡易賽程表：標題預設班級，項目下面也有選手
  await page.getByTestId('grade-classes').selectOption('501');
  await page.getByRole('button', { name: /簡易賽程表/ }).click();
  const preview = page.getByTestId('simple-preview');
  await expect(preview).toContainText('501 運動會賽程表');
  await expect(preview).toContainText('王○一');
  await expect(preview).toContainText('吳○高');
});
