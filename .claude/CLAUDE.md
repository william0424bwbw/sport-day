# sport-day 專案說明（給 Claude Code）

小學運動會視覺化賽程排程系統，部署在 Cloudflare Workers + D1（https://sport-day.teacherbear.workers.dev）。進度與待辦見 `TODO.md`（找資料的入口）；過去紀錄在 `docs/history.md`。目前是測試階段，系統仍在大幅改動。

## 專案規範（必須遵守）
- **腳本一律寫成 `.sh`，用 Git Bash 執行**
  - 第一行 `#!/usr/bin/env bash`，放在 `scripts/` 底下
  - 不寫 `.ps1`、`.bat`、`.cmd`；`package.json` 的 scripts 只呼叫 `bash scripts/*.sh` 或跨平台指令
  - 新增腳本後執行 `git update-index --chmod=+x scripts/<名稱>.sh`
- **所有文字檔一律 UTF-8（無 BOM）+ LF**
  - 由 `.gitattributes`（`* text=auto eol=lf`）、`.editorconfig`、`.vscode/settings.json` 強制
  - 不要用 PowerShell 的 `Set-Content`、`Out-File` 寫檔；用 Write、Edit 工具或 Bash
  - 終端指令優先用 Bash（Git Bash）工具，不用 PowerShell
- **機密不進版控**：`.env`、`.dev.vars` 不可以 commit；API Token 和 `ADMIN_TOKEN` 只放在 `.env` 和 GitHub Secrets。
- 部署和維護都用腳本或 CI，不要指示使用者到 Cloudflare Dashboard 手動上傳。
- **學生姓名：工作人員用的印全名，公開的才遮名**（使用者 12/4 確認）
  - 全名：各班參賽名單、檢錄名單、成績記錄表、頒獎名單等老師／工作人員用的表格；
  - 遮名（王○明）：投影的分組抽籤、公開頁、導師與沒登入的人看的名單（伺服器依「姓名顯示方式」先遮好）；
  - 競賽表格頁（`features/results/sheetData.ts`）：已登入但名單是遮名版就重讀；沒登入時提醒先登入。

## 架構
- 前端：React + Vite + TypeScript，`src/web/`（`layouts/` 手機／電腦排版、`views/`、`components/`、`features/` 細流表與匯出入、`stores/` Zustand、`services/` 同步）。建置到 `dist/` 由 Worker 提供；PWA（`vite-plugin-pwa`）。資料以 D1 為準，localStorage 只當離線快取。
- `src/shared/`：前端與 Worker 共用的型別、Zod schema、排程邏輯（純函式）。
- `src/worker/`：`index.ts` API 路由與權限；`db.ts` JSON ⇄ 資料表的讀寫；`project-room.ts` Durable Object（WebSocket 即時推送）。
- 舊版單檔前端只保留在 `legacy/index.html` 當參考，不再部署。功能對照見 `docs/feature-matrix.md`。
- D1 資料表：`venues`、`days`、`command_slots`、`events`、`event_venues`、`event_referees`、`event_equipment`、`event_attachments`，以及 view `v_schedule`、`v_integrity_issues`；另有 `prep_todos`（賽前準備各組待辦，每次勾選寫 1 列）、`change_log`（異動紀錄：有變動的存檔、公布成績等各寫 1 列摘要，保留最新約 500 筆）。寫入檢查的 trigger 在 migration 0014（見 `docs/data-safety.md`）。
- 附件（道次表、選手名單的圖片／PDF）存在 R2 bucket `sport-day-attachments`（binding `ATTACHMENTS`），`event_attachments.r2_key` 只存 key；舊資料的 base64 `data_url` 照常可讀。`deploy.sh` 會先確認 bucket（`scripts/r2-bucket.sh`）；沒用到的檔案用 `bash scripts/r2-cleanup.sh`（預設只列出）清；舊 base64 搬到 R2 用 `bash scripts/migrate-attachments-r2.sh`。見 `docs/attachments-r2.md`。
- 資料保護（詳見 `docs/data-safety.md`）：`project_snapshots` 存每次存檔的版本紀錄（後台「系統」可還原）；PUT 帶 `X-Base-Version`，雲端版本不同回 409 並把該份另存，不覆蓋；`write_guard` 讓版本檢查在同一個交易內。
- 省讀取：賽程、名單、抽籤、成績都有版本號，沒變就用 Worker 記憶體暫存（`versionCache.ts`、`results.ts`）。改賽程的寫入一定要更新 `projects.updated_at`；名單、抽籤由 migration 0022 的 trigger 自動加。直接用 SQL 改賽程資料時要一起改 `updated_at`，否則最多 10 分鐘看不到。D1 的 `meta.changes` 會含 trigger 的寫入，不要拿來當筆數。
- API 對前端仍是同一份 JSON（`{ venues, dates, events }`）。資料表沒有對應欄位的屬性會存進 `extra`。
- **新增欄位時**：新增 migration 加欄位，同時修改 `src/worker/db.ts` 的 `WRITE_SQL`（含 `json_remove` 清單）與 `readProject`，以及「只寫變動」比對用的欄位清單（`VENUE_COLUMNS`、`DAY_COLUMNS`、`EVENT_COLUMNS` 等；漏加只會多寫，不會漏寫），再執行測試。
- **D1 免費方案每天寫入 10 萬列**：存檔只重寫有變動的賽程／場地／比賽日（`writeScope`），PUT 回應帶 `rowsWritten`。新增會大量寫入的功能前先估算寫入列數（索引也算）。

## 常用指令
- 本機開發：`npm run dev`
- 測試：`bash scripts/test.sh`（獨立本機資料庫；CI 部署前也會執行）
- 部署：`bash scripts/deploy.sh`（測試 → 備份 → 用正式資料預演 migrations → 部署 → 部署前後資料比對；**push 不會自動部署**；GitHub Actions 的 `test.yml` 只跑測試，`deploy.yml` 只能手動觸發）
- 新增 D1 migration：`npm run db:new -- <名稱>`
- 導師使用介紹影片：`bash scripts/make-video.sh`（手機版＋電腦版 MP4 到桌面「運動會導師介紹影片」；旁白稿、聲音、做法見 `docs/video.md`）
- 備份：`bash scripts/backup.sh`（SQL + 每個專案 JSON，複製到 `.env` 的 `BACKUP_MIRROR_DIR`）
- 還原：網頁「後台 → 系統 → 版本紀錄」；`bash scripts/import-json.sh <json> <專案>`；整個資料庫用 `bash scripts/restore-time.sh <時間>`
- **不可以讓資料減少**：migration 若會刪除資料，deploy 的預演會擋下，需 `ALLOW_DATA_LOSS=1` 並先確認備份
