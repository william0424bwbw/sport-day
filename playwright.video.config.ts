import { defineConfig } from '@playwright/test';

// 導師使用介紹影片：用獨立的本機 D1（和 E2E 不同的連接埠，不互相干擾）自動操作並錄影。
// 由 scripts/make-video.sh 呼叫；不屬於一般測試（test.sh 不會跑）。
const API_PORT = Number(process.env.E2E_API_PORT ?? 8799);
const WEB_PORT = Number(process.env.E2E_WEB_PORT ?? 5181);

export default defineConfig({
  testDir: 'tests/video',
  fullyParallel: false,
  workers: 1,
  reporter: 'list',
  timeout: 600_000,
  use: {
    baseURL: `http://127.0.0.1:${WEB_PORT}`,
    locale: 'zh-TW',
    timezoneId: 'Asia/Taipei',
    channel: 'chrome',
    actionTimeout: 10_000,
  },
  webServer: [
    {
      command:
        `bash scripts/serve-test.sh && npx --no-install wrangler dev --ip 127.0.0.1 --port ${API_PORT}` +
        ` --persist-to .wrangler/e2e-state-${API_PORT} --var ADMIN_TOKEN:e2e-admin-token --show-interactive-dev-session=false`,
      url: `http://127.0.0.1:${API_PORT}/api/health`,
      env: { E2E_API_PORT: String(API_PORT), WRANGLER_SEND_METRICS: 'false' },
      reuseExistingServer: false,
      timeout: 300_000,
    },
    {
      command: `npx --no-install vite --host 127.0.0.1 --port ${WEB_PORT} --strictPort`,
      url: `http://127.0.0.1:${WEB_PORT}`,
      env: { API_PORT: String(API_PORT) },
      reuseExistingServer: false,
      timeout: 300_000,
    },
  ],
});
