import { readFileSync } from 'node:fs';
import { expect, type Page } from '@playwright/test';

// 端對端測試共用工具
export const ADMIN_TOKEN = 'e2e-admin-token';
export const PROJECT_ID = 'school-sports-115';

/** 測試資料（tests/fixtures/sample-project.json，不含正式資料） */
export function fixture() {
  return JSON.parse(readFileSync(new URL('../fixtures/sample-project.json', import.meta.url), 'utf8'));
}

/** 透過 API 寫入專案資料（經由 Vite 的 /api 轉送到測試用 Worker） */
// 預設帶空的 settings：沒帶 settings 時伺服器會保留原值，測試之間會互相影響
// homeView 'today'：維持「打開先到今日」，舊測試不受「比賽日還沒到先到年級」影響（新行為在 meet-date.spec.ts 測）
export async function seedProject(page: Page, data: unknown = { ...fixture(), settings: { homeView: 'today' } }, projectId = PROJECT_ID) {
  const res = await page.request.put(`/api/projects/${projectId}`, {
    headers: { Authorization: `Bearer ${ADMIN_TOKEN}`, 'Content-Type': 'application/json' },
    data,
  });
  if (!res.ok()) throw new Error(`seedProject 失敗：${res.status()} ${await res.text()}`);
  return (await res.json()) as { updatedAt: number };
}

/** 讀取目前雲端資料 */
export async function readProject(page: Page, projectId = PROJECT_ID) {
  const res = await page.request.get(`/api/projects/${projectId}`);
  return res.json();
}

/** 以管理者身分開啟（在載入前寫入 localStorage 的密碼與角色） */
export async function openAsAdmin(page: Page, path = '/') {
  await page.addInitScript((token) => {
    localStorage.setItem('sport-day:v1:adminToken', token);
  }, ADMIN_TOKEN);
  await page.goto(`${path}${path.includes('?') ? '&' : '?'}role=admin`);
}

/** 後台的區塊（網址 /admin/<區塊>） */
export type AdminSection = 'prep' | 'classes' | 'roster' | 'draw' | 'record' | 'awards' | 'tables' | 'venues' | 'settings';

/** 以管理者身分直接打開後台的某個區塊（query 例如 '?unit=…'），回傳後台頁面 */
export async function openAdmin(page: Page, section: AdminSection = 'classes', query = '') {
  await openAsAdmin(page, `/admin/${section}${query}`);
  const app = page.getByTestId('admin-app');
  await expect(app).toHaveAttribute('data-section', section, { timeout: 15_000 });
  // 成績登錄打開項目時不顯示區塊標題（編輯畫面有自己的標題）
  await expect(app.getByTestId('admin-section-title').or(app.getByTestId('unit-editor'))).toBeVisible({ timeout: 15_000 });
  return app;
}

/** 在後台選單切換區塊 */
export async function gotoAdminSection(page: Page, label: string) {
  await page.getByTestId('admin-nav').getByRole('link', { name: label, exact: true }).click();
  await expect(page.getByTestId('admin-section-title')).toHaveText(label);
}

/** 電腦版頂部列「更多」選單裡的工具（管理場地、自訂匯出、輸出細流表、匯出／匯入 JSON） */
export async function openTool(page: Page, name: string) {
  await page.getByTestId('more-menu').click();
  await page.getByTestId('more-menu-list').getByRole('button', { name, exact: true }).click();
}
