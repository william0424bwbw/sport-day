# 歷史紀錄（做過什麼、何時部署、當時怎麼決定）

> 2026-11-27 以前的內容是舊 TODO.md 原文（未刪改）。目前待辦與仍有效的決定看根目錄 `TODO.md`。新紀錄一律加在最後，一行一件：`- YYYY-MM-DD【關鍵字】做了什麼（commit）`。P1～P11、P13、H7（附件改存 R2）實際上都已部署，只是下面的核取方塊沒更新。

# TODO：遷移至 Cloudflare Workers + D1

目標：把前端（`index.html`）和後端 API 都放到 **同一個 Cloudflare Worker**，資料存在 **D1**，取代目前的 Firebase REST 同步。
之後的建立、遷移、部署和設定密鑰都交給 **腳本 / GitHub Actions** 處理，不用到 Dashboard 手動上傳。

---

## 專案規範（必須遵守）
- **腳本一律寫成 `.sh`，用 Git Bash 執行**（`#!/usr/bin/env bash`）。不寫 `.ps1`、`.bat`、`.cmd`，`package.json` 的 scripts 也只呼叫 `bash scripts/*.sh` 或跨平台指令。
- **所有文字檔一律 UTF-8（無 BOM）+ LF**。
  - `.gitattributes` 設定 `* text=auto eol=lf`，覆蓋本機的 `core.autocrlf=true`
  - `.editorconfig` 與 `.vscode/settings.json` 設定 `utf-8` 與 `lf`
  - 不要用 PowerShell 的 `Set-Content` 或 `Out-File` 寫檔，它們預設會寫成 ANSI 或帶 BOM 的檔案
- 新增腳本後執行 `git update-index --chmod=+x scripts/<名稱>.sh`，讓 CI（Linux）也能直接執行。

---

## 0. 架構總覽

```
瀏覽器 ──► https://sport-day.<子網域>.workers.dev
            │
            ├─ /            → Worker 靜態資源 (public/index.html)
            └─ /api/*       → Worker 程式 (src/worker.js)
                               └─ D1 資料庫 sport-day-db
                                  └─ projects 表（每個專案一列 JSON）
```

- **讀取**（老師、工作人員）：不用驗證，`GET /api/projects/:id`
- **寫入**（管理者）：要帶 `Authorization: Bearer <ADMIN_TOKEN>`，`PUT /api/projects/:id`
- **輪詢**：前端每 4 秒打一次輕量的 `GET /api/projects/:id/version`，版本有變才抓完整資料，可以省下 D1 讀取量（之後改為 Durable Object 即時推送，見 §J）

---

## 1. 步驟清單

### A. 一次性準備（只做一次）
- [x] 安裝 Node.js LTS（目前電腦上沒有；這台 Windows LTSC 沒有 winget）：到 https://nodejs.org 下載 **LTS 版 Windows Installer (.msi, x64)**，用預設選項安裝，裝完**完全關閉並重開 VS Code**，在 Git Bash 用 `node -v && npm -v` 確認
- [x] 註冊或登入 Cloudflare，在 Dashboard 右側記下 **Account ID**
- [x] 建立 **API Token**（My Profile → API Tokens → Create Custom Token），權限如下：
  - Account › **Workers Scripts** › Edit
  - Account › **D1** › Edit
  - Account › **Account Settings** › Read
  - User › **User Details** › Read
  - User › **Memberships** › Read
  - Account Resources：只勾自己的帳號
- [x] 產生一組管理者密碼 `ADMIN_TOKEN`（隨機字串，例如 `openssl rand -hex 24`）
- [x] 複製 `.env.example` 成 `.env`，填入上面三個值（`.env` **不可以 commit**）

### B. 調整專案結構
- [x] 把 `index.html` 移到 `public/index.html`（`git mv index.html public/index.html`）
- [x] 依照「§2 樣板」新增這些檔案：`package.json`、`wrangler.jsonc`、`src/worker.js`、`migrations/0001_init.sql`、`.env.example`、`.gitignore`、`scripts/*.sh`、`.github/workflows/deploy.yml`
- [x] `npm install`

### C. 建立 Worker 與 D1（用腳本，一次性）
- [x] `bash scripts/bootstrap.sh`，會依序：
  1. 建立 D1 資料庫 `sport-day-db`，並把 `database_id` 自動寫回 `wrangler.jsonc`
  2. 在遠端 D1 套用 migrations
  3. 第一次部署 Worker（Worker 會在這一步自動建立）
  4. 把 `ADMIN_TOKEN` 設成 Worker secret
- [x] commit 更新過的 `wrangler.jsonc`（只有 `database_id`，不是機密）

### D. 改寫前端同步邏輯（`public/index.html`）
- [x] 把 `getCloudEndpointUrl()` 改成同網域的 `/api/projects/<projectId>`
- [x] `pushLocalToCloudNow()`：PUT 時加上 `Authorization: Bearer <adminToken>` 標頭
- [x] `pollCloudUpdates()`：先打 `/version`，`updatedAt` 有變才 GET 完整資料
- [x] 「雲端同步設定」視窗：把 Firebase 網址欄位改成「管理者密碼」欄位（存在 localStorage，只有管理者需要填）
- [x] 部署在 Worker 上時，預設自動連線（不用再輸入網址）
- [x] 把 Lucide 鎖定版本，已鎖定 `lucide@1.66.0`，Tailwind 鎖定 `3.4.17`
- [x] 把舊的 Firebase 資料搬到 D1（2026-11-14 完成：7 場地、5 日、33 筆賽程）

### E. CI/CD（push 不自動部署）
- [x] push 到 `main` 或開 PR：GitHub Actions 只跑測試（`.github/workflows/test.yml`），不需要 Secrets
- [x] 部署平常用本機的 `bash scripts/deploy.sh`
- [ ] （選用）若要從 GitHub 手動部署：到 repo → Settings → Secrets and variables → Actions 新增 `CLOUDFLARE_API_TOKEN`、`CLOUDFLARE_ACCOUNT_ID`、`ADMIN_TOKEN`，之後在 Actions → Deploy to Cloudflare → Run workflow 手動執行
- [ ] 確認部署網址可以正常開啟，三種角色（admin / staff / teacher）都測試一遍

### F. 日常維護（全部用腳本）
| 要做的事 | 指令 |
|---|---|
| 本機開發（含本機 D1） | `npm run dev` |
| 新增資料表或欄位 | `npm run db:new -- <名稱>`，編輯產生的 SQL 後 push |
| 手動部署 | `bash scripts/deploy.sh` |
| 更換管理者密碼 | 改 `.env` 和 GitHub Secret 的 `ADMIN_TOKEN`，再執行 `bash scripts/deploy.sh` |
| 備份 D1 | `bash scripts/backup.sh`（輸出到 `backups/`） |
| 匯入 JSON 備份 | `bash scripts/import-json.sh <檔案.json> [projectId]` |
| 看線上 log | `npm run tail` |
| 修改 App 圖示 | 編輯 `public/icon.svg`，執行 `bash scripts/gen-icons.sh` 產生 PNG，再 commit |

### G. 注意事項
- [ ] D1 單一欄位上限約 **2 MB**。如果道次表附件用 base64 圖片存在 events 裡，資料會很快變大，之後建議把附件改存到 **R2**，D1 只存網址
- [ ] 目前寫入權限只用一組共用密碼保護。如果之後需要多位管理者，可以考慮 Cloudflare Access
- [ ] 停用舊 Firebase（`sportday-8d61c`）：目前規則是測試模式，任何人都能讀寫。確認大家都改用 Worker 網址後，把 Realtime Database 規則改成 `{".read": false, ".write": false}` 或刪除專案
- [ ] Tailwind Play CDN、Google Fonts、unpkg 仍是外部服務；若要完全只靠 Cloudflare，可改成建置時產生 CSS，並把字型與圖示放進 `public/`

### H. 資料正規化：把一整串 JSON 拆成資料表

**現況**：`projects` 表每個專案只有一列，`data` 欄位放整份 JSON（約 18 KB）。用 SQL 查不到單一賽程，在 D1 Console 也很難看、很難改。

**原則**
- **API 不變**：`GET`/`PUT /api/projects/:id` 的 JSON 格式完全不變，只改 Worker 讀寫資料庫的方式，**前端不用改**。
- **不遺失資料**：前端以後新增欄位、但資料表還沒有對應欄位時，先放進 `extra`（JSON）欄位，不會被丟掉。
- **可以回復**：搬移前先備份；測試階段經確認無誤後，已直接刪除舊的 `projects.data`（`migrations/0004`）。
- **全部自動化**：用 migration 搬資料，由 `deploy.sh` 或 CI 自動套用，不手動操作 Console。

**資料表設計**（每張表都用 `project_id` 區分不同場運動會）

| 資料表 | 一列代表 | 主要欄位 | 對應目前 JSON |
|---|---|---|---|
| `projects` | 一場運動會 | `id`, `updated_at` | 專案本身 |
| `venues` | 場地 | `id`, `sort_order`, `name`, `subtitle` | `venues[]` |
| `days` | 比賽日 | `id`, `sort_order`, `label`, `category`, `command_deck_enabled`, `staff_hosts`, `staff_recorders`, `staff_stage_control` | `dates[]` 與 `generalStaff` |
| `command_slots` | 司令台播報時段 | `id`, `day_id`, `type`, `start_min`, `end_min`, `staff`, `content` | `dates[].commandSlots[]` |
| `events` | 一個賽程方塊 | `id`, `day_id`, `title`, `color`, `start_min`, `end_min`, `check_in_offset_min`, `link_prev`, `volunteer_count`, `volunteer_task`, `student_count`, `student_task`, `lane_note`, `actual_start_min`, `actual_end_min`, `extra` | `events[]` |
| `event_venues` | 賽程使用的場地（一個賽程可跨多場地） | `event_id`, `venue_id`, `sort_order` | `events[].venueIds[]` |
| `event_referees` | 裁判／工作分配 | `event_id`, `sort_order`, `role`, `name` | `events[].referees[]` |
| `event_equipment` | 器材 | `event_id`, `sort_order`, `item` | `events[].equipment[]` |
| `event_attachments` | 道次表附件 | `event_id`, `sort_order`, `name`, `type`, `r2_key` | `events[].attachments[]`（之後改存 R2） |

- 主鍵一律是 `(project_id, id)`，因為 `A`、`12-19` 這類代號在不同專案會重複。
- 子表用外鍵加 `ON DELETE CASCADE` 指向 `events` 或 `days`。`event_venues.venue_id` **不加外鍵**，避免前端刪除場地時整次儲存失敗；改用檢查查詢找出孤兒資料。
- 時間維持「從 0:00 起算的分鐘數」，和前端一致。另外建 view `v_schedule`，把時間轉成 `HH:MM`，並帶出場地名稱，方便在 Console 閱讀。
- 不做成資料表：`currentDateId`、`simTimeMin` 屬於每台裝置自己的畫面狀態，留在 localStorage。

**寫入方式**
- `PUT` 時用一個 D1 `batch`（交易）：刪除這個專案的子資料，再整批寫入。任何一步失敗都會整批回復，不會寫到一半。
- 每張表只用 **1 條 SQL**：`INSERT ... SELECT ... FROM json_each(?)`，把整個陣列當成一個參數傳入。這樣不會碰到 D1「每條 SQL 最多 100 個參數」和免費方案「每次請求最多 50 條查詢」的限制。
- `GET` 時用幾條 `SELECT` 讀出各表，在 Worker 組回原本的 JSON 格式。

**步驟**
- [x] H1. `migrations/0002_normalized_tables.sql`：建立上面的資料表、索引、view `v_schedule`、`v_integrity_issues`
- [x] H2. `migrations/0003_copy_json_to_tables.sql`：純 SQL 用 `json_each` 把現有的 `projects.data` 拆到各表（部署時自動執行）
- [x] H3. Worker 改成從資料表讀寫（`src/db.js`）
- [x] H4. 加入自動測試，放進 repo，用 `bash scripts/test.sh` 執行：
  - **來回測試**：用目前正式資料 `PUT` 進去再 `GET` 出來，必須和原本 JSON 完全相同
  - **端對端測試**：前面用過的無頭 Chrome 測試，移進 `tests/`
  - CI 部署前先跑測試，失敗就不部署
- [x] H5. 部署前先執行 `bash scripts/backup.sh`；部署後比對正式環境的 `GET` 結果和搬移前一致
- [x] H6. `migrations/0004_drop_projects_data.sql` 移除 `projects.data`（測試階段，使用者決定直接刪除）
- [ ] H7.（之後）附件改存 R2：新增 `/api/files` 上傳 API，`event_attachments` 只存 `r2_key`
- [ ] H8.（之後，選做）細部 API，例如 `PATCH /api/projects/:id/events/:eventId`，多位管理者同時編輯時不會互相覆蓋；以及 `event_changes` 異動紀錄表，可以查「誰在何時改了什麼」

**之後可以直接用 SQL 維護**（範例）
```bash
# 列出 12/19 所有賽程
npx wrangler d1 execute sport-day-db --remote --command \
  "SELECT start_hhmm, end_hhmm, venue_names, title FROM v_schedule WHERE day_id='12-19' ORDER BY start_min"
# 查某位老師負責哪些項目
npx wrangler d1 execute sport-day-db --remote --command \
  "SELECT e.title, r.role FROM event_referees r JOIN events e USING(project_id) WHERE r.event_id=e.id AND r.name LIKE '%林老師%'"
```

### I. 前端重構（方案 C）：以長期好維護為優先

**目標**
- 拆掉 3,200 行的單一 `index.html`，改成有型別、有測試、可以分開修改的元件。
- **手機優先**：老師與工作人員用手機順暢查看，不會被切到或擋住；電腦版保留完整排程功能。
- **完全不依賴外部 CDN**：樣式、圖示、字型都由自己的 Worker 提供，學校網路擋掉外部網站也能正常使用。
- **PWA**：可以加到手機桌面，現場網路不穩時仍能看到最後同步的賽程。

**技術選型（已決定：React + Vite，2026-11-14）**
| 項目 | 選擇 | 理由 |
|---|---|---|
| 語言 | TypeScript | 前端、Worker 共用資料型別，改欄位時編輯器會指出所有要跟著改的地方 |
| 框架 | **React 19** | 生態系最大，套件、範例、教學最多；之後找人接手或用 AI 協助維護都最容易 |
| 建置 | **Vite**（前端）+ wrangler（Worker） | Vite 建置到 `dist/`，由 Worker 靜態資源提供；`npm run dev` 同時啟動 wrangler dev（API、D1、Durable Object）與 Vite，`/api` 自動轉給 Worker。未採用 `@cloudflare/vite-plugin`，架構較單純、測試沿用 wrangler dev |
| 不採用 Next.js | — | 這個專案幾乎都在瀏覽器裡運作、不需要 SEO；Next.js 要透過 OpenNext 轉接才能跑在 Workers 上，打包容易超過免費方案 3 MB 上限，PWA 較難做，大版本升級成本高 |
| 狀態管理 | Zustand | 輕量，取代現在的全域 `state` 物件 |
| 路由 | React Router（函式庫模式） | 單頁應用內的頁面切換，例如 `/day/:id`、`/event/:id` |
| 拖曳 | dnd-kit | 同時支援滑鼠與觸控，平板也能拖 |
| 樣式 | Tailwind CSS（建置時產生） | 沿用現有的 class 寫法，不再用 Play CDN |
| 圖示 | `lucide-react` | 只打包有用到的圖示 |
| 字型 | 系統字型（蘋方、微軟正黑體） | 不載入數 MB 的網路字型，手機開啟更快 |
| 資料檢查 | Zod（前端與 Worker 共用） | 一份 schema 同時用於型別、API 輸入檢查、匯入 JSON 檢查 |
| Worker 路由 | 自行撰寫（不用 Hono） | 路由只有幾條；當時鎖定的 Hono 版本有「中介層被繞過」的安全公告，修正版發布未滿兩週，因此不引入（2026-11-14） |
| 即時同步 | **Durable Object + WebSocket**（取代每 4 秒輪詢，見 §J） | 有修改時伺服器主動推送，幾乎即時；沒有修改時不產生請求 |
| 單元測試 | Vitest | 排程邏輯（磁吸、檢錄重疊、時間換算）與 Worker API |
| 端對端測試 | Playwright | 取代自寫的 CDP 腳本，可同時測桌機與手機尺寸 |
| 程式風格 | ESLint + Prettier | 搭配 `.editorconfig`，統一 UTF-8 + LF |
| PWA | `vite-plugin-pwa` | 離線快取與「有新版本，點此更新」提示 |

**專案結構（規劃）**
```
src/
  shared/          前端與 Worker 共用
    types.ts         Venue、Day、CommandSlot、ScheduleEvent…
    schema.ts        Zod schema（API 與匯入檢查）
    time.ts          分鐘 ⇄ HH:MM、時間選項
    schedule.ts      磁吸連動、檢錄重疊、延後後續賽程…（純函式，有單元測試）
    realtime.ts      WebSocket 訊息格式
  worker/
    index.ts         路由、權限
    db.ts            D1 讀寫（由現在的 src/db.js 轉成 TypeScript）
    project-room.ts  Durable Object：管理每場運動會的 WebSocket 連線與廣播
  web/
    main.tsx、App.tsx、router.tsx
    stores/          project（賽程資料）、session（角色、密碼、篩選）
    services/        api.ts、sync.ts（延遲寫入、斷線補傳）、realtime.ts（WebSocket 連線、自動重連）
    components/      EventCard、EventDetailSheet、FilterChips、TimeInput…
    views/mobile/    今日總覽、賽程列表、篩選、設定
    views/desktop/   時間軸格狀表、細節面板、司令台、場地與日期管理
    features/        細流表輸出、JSON 匯出入、附件
tests/e2e/         Playwright（桌機 + 手機尺寸）
migrations/        D1（不變）
scripts/           *.sh（不變，部署前多一步 npm run build）
```

**原則：所有功能不分裝置都要能用**（臨時找不到電腦時，手機也能完成所有管理工作）。手機與電腦只是「排版」不同，功能相同。

**手機版畫面**
- 首頁：「進行中」與「下一項（幾分鐘後檢錄）」大卡片
- 賽程列表：依時間排列，可依年級、場地、人員姓名篩選
- 點卡片從底部滑出細節：檢錄時間、場地、裁判、器材、道次表
- 底部導覽列：今日、列表、篩選、設定；按鈕至少 44px
- **管理者在手機上擁有完整功能**：
  - 新增、編輯、複製、刪除賽程：用全螢幕表單（時間、場地、裁判、器材、志工、公差、備註）
  - 單一場地時間軸：長按賽程卡片拖曳調整時間、拉動邊緣調整長度（dnd-kit 觸控）
  - 現場調度：標記開始/結束、時間 ±5 分鐘、延後後續賽程（磁吸連動）
  - 道次表附件：可直接用手機相機拍照上傳
  - 場地、比賽日、司令台時段、大會人員的新增與編輯
  - 細流表輸出、JSON 匯出與匯入、雲端同步設定

**電腦版畫面**
- 保留現在的「時間 × 場地」格狀表與右側細節面板，外觀盡量維持
- 拖曳改用 dnd-kit，滑鼠與觸控都能用（平板也能拖）
- 和手機版共用同一套表單與商業邏輯，只是排版不同

**不做的功能**
- ~~匯出獨立分享網頁~~：改由 PWA 提供「安裝到手機、離線瀏覽」，不再匯出 HTML 檔（2026-11-14 決定）

**階段與步驟**
- [x] I0. 決策與設計：手機版線框圖、功能對照表（現有 19 個功能區、6 個彈窗逐項列出，標記「保留 / 調整 / 刪除」）
- [x] I1. 工程骨架：Vite + React + TS + Tailwind（Worker 由 wrangler 建置）；ESLint、Prettier、Vitest、Playwright；更新 `scripts/*.sh` 與 `test.yml`
- [x] I2. 共用邏輯：把磁吸、檢錄重疊、時間換算等從舊檔案抽成 `src/shared/` 純函式，先寫「行為對照測試」確保結果和舊版一致
- [x] I3. 資料層：型別與 Zod schema、API client、同步服務、Zustand store；Worker 轉 TypeScript，現有 API 測試全部通過
- [x] I4. 即時同步：Durable Object + WebSocket（§J），新版一開始就用推送，不再實作輪詢
- [x] I5. 共用表單與檢視元件：賽程表單、場地／比賽日／司令台表單、細節面板，手機與電腦共用
- [x] I6. 手機版排版：今日總覽、賽程列表、單一場地時間軸（觸控拖曳）、底部導覽、全螢幕表單
- [x] I7. 電腦版排版：時間 × 場地格狀表、拖曳、右側細節面板
- [x] I8. 輸出功能：細流表（公文 / CSV）、JSON 匯出與匯入、列印樣式、附件（含手機拍照上傳）
- [x] I9. PWA 與離線：安裝到桌面、離線瀏覽、新版本提示
- [ ] I10. 切換上線：功能對照表全部完成、端對端測試（桌機 + 手機尺寸）通過、實際用手機演練管理者流程 → 新版直接取代 `/`，刪除 `public/index.html`（舊版保留在 git 歷史中）
  - [x] 2026-11-15 新版已部署到正式網址（版本 `a88db0a7`，部署前備份 `backups/sport-day-20261115-140604.sql`）；舊版保留在 `legacy/index.html`
  - [ ] 實際用手機演練管理者流程（新增、拖曳、現場調度、拍照上傳、細流表）
  - [ ] 老師試用回饋整理

**時程與風險**
- 運動會 12/14 開始。目標 **12/5 前完成 I10**，12/7 用新版做一次總預演。
- 目前是測試階段，**直接使用新版、不保留舊版**（2026-11-14 決定）。新版開發期間，舊版仍在正式網址運作，直到 I10 切換為止。
- 新舊版共用同一個 D1 與 API，資料不會分岔。

**已決定的事（2026-11-14）**
1. 框架：React + Vite（不用 Next.js）。
2. 不保留「匯出獨立分享網頁」，改由 PWA 提供離線瀏覽。
3. 直接切換到新版，不保留 `/legacy/`。
4. 管理者功能不分裝置都要完整提供。

### K. 資料保護（2026-11-16）
- [x] K1. 防覆蓋：PUT 帶 `X-Base-Version`，版本不同回 409，不覆蓋；被擋下的資料另存（`write_guard` 交易內檢查）
- [x] K2. 版本紀錄：`project_snapshots` 每次存檔保留一份，「設定 → 版本紀錄」可下載、還原；啟用前的資料存成 `initial`
- [x] K3. `backup.sh` 另存每個專案 JSON（可直接匯入還原），並複製到 `BACKUP_MIRROR_DIR`（OneDrive）
- [x] K4. `deploy.sh`：測試 → 備份 → 用正式資料預演 migrations（筆數減少就停止）→ 部署 → 部署前後資料比對
- [x] K5. `restore-time.sh`（D1 Time Travel）、`docs/data-safety.md`
- [ ] K6. 觀察 D1 容量（版本紀錄含附件，附件改存 R2 後會小很多，見 H7）

### J. 即時同步：以 Durable Object 取代輪詢

**現況**：每台裝置每 4 秒問一次「版本有沒有變」。全校 100 支手機開著，就是每分鐘約 1,500 個請求，而且最慢要 4 秒才看到更新。

**新做法**
```
管理者 PUT ──► Worker ──► 寫入 D1（資料仍以 D1 為準）
                  │
                  └──► ProjectRoom（Durable Object，每場運動會一個）
                          │  廣播 { type: "updated", updatedAt }
                          ▼
              所有開著網頁的手機／電腦（WebSocket）──► 下載最新賽程
```
- 每場運動會（`projectId`）對應一個 Durable Object，負責管理所有 WebSocket 連線。
- 管理者儲存成功後，Worker 通知 Durable Object 廣播新版本號；各裝置收到後再下載完整資料（資料量小，邏輯簡單）。
- 使用 **WebSocket Hibernation API**：沒有訊息時 Durable Object 會休眠、不計執行時間，費用極低。
- 心跳用 `setWebSocketAutoResponse` 自動回應，不喚醒 Durable Object。
- **斷線處理**：前端自動重連（指數退避）；重連成功先查一次版本號，避免漏掉斷線期間的更新。
- **備援**：WebSocket 連不上（例如網路設備擋掉）時，自動退回每 30 秒輪詢一次，確保不會「被擋住就看不到更新」。
- 之後可以順便推送「目前線上人數」、「管理者正在編輯」等狀態。

**為什麼資料仍以 D1 為準**：D1 可以直接用 SQL 查詢與維護（§H），Durable Object 只負責「通知」，職責單純。之後若需要多位管理者同時編輯，再評估讓 Durable Object 負責合併修改。

**步驟**
- [x] J1. `wrangler.jsonc` 新增 Durable Object 綁定與 migration（SQLite 型，免費方案可用）
- [x] J2. `ProjectRoom`：接受 WebSocket、Hibernation、廣播、心跳自動回應
- [x] J3. API：`GET /api/projects/:id/ws` 升級為 WebSocket；`PUT` 成功後通知廣播
- [x] J4. 前端 `realtime.ts`：連線、重連、退回輪詢的備援
- [ ] J5. 測試：兩個瀏覽器分頁，一邊修改、另一邊 1 秒內更新；中斷網路再恢復能補上更新
- [ ] J6. 舊版前端在切換前仍使用輪詢（不另外改舊版）；新版上線後，`/version` 輪詢只剩備援用途

### L. 功能升級（2026-11 使用者需求，每階段完成都要等使用者確認畫面再 commit／部署）
- [x] L1. 第 1 階段：電腦版篩選可收合；無關場地在電腦版縮成窄條、寬度自動填滿（管理者未篩選時全部展開），手機版隱藏；裁判、器材可排序（commit 3d9ffc2）
- [x] L2. 第 2 階段：受眾、裁判職務、常用器材做成可自訂的積木；受眾和標題分開設定，舊資料自動勾一次；受眾標籤一律顯示（commit 9419905）
- [x] L3. 顯示設定：管理者勾選導師、工作人員看得到哪些欄位，只影響畫面、不是保密（commit ea58c4b）
- [x] L4. （2026-11-17 部署，commit 6e989ca；檔案：src/shared/gradeSchedule.ts、src/web/features/gradeSchedule/、src/web/views/mobile/GradeView.tsx、tests/e2e/grade-schedule.spec.ts）第 3 階段：「年級賽程」查詢（手機、電腦都要）：選受眾 → 選範圍（會前賽／運動會／全部，依 day.category）→ 依日期分組的直式清單（參考使用者手繪草圖）；要遵守顯示設定。已決定：導師打開仍先到「今日」，自己點「年級」；4 個場地以上顯示「全場（N 處）」；沒勾受眾的項目（如頒獎梯次）維持每個年級都看得到，由管理者自己勾
- [x] L5. （2026-11-17 部署：簡易賽程表（A4，列印／PDF／存成圖片，所有人）＋管理者自訂匯出（器材清單、器材總表、志工表、公差表、裁判分工表、自己選欄位；Excel／PDF／圖片）；檔案：src/web/features/gradeSchedule/SimpleSchedule.tsx、venueText.ts、src/web/features/customExport/、saveImage.ts、A4Preview.tsx）第 4 階段：輸出二選一：細流表（現有，管理者／工作人員）或簡易海報版賽程（A4，可依受眾、範圍篩選）。待問：簡易版要不要也能存成圖片（傳 LINE 用）

### M. 第二波需求（2026-11-18 使用者提出，尚未開工；同樣每階段等使用者確認畫面）
> 使用者決定：四項都要在 12/7 前完成。建議順序：M4 版面 → M2 公告 → 班級設定 → M1 選手名單 → M3 總錦標。
- [x] M1. （2026-11-19 完成：名單、每項列選手、抽籤、成績登錄、表格、後台）班級賽程＋選手名單：年級賽程可選班級（選單：年級 → 班，管理者設定各年級班數），項目下顯示本班選手「班級／座號／姓名／第幾組第幾道」；初賽、複賽各為一筆賽程、各有名單；管理者從 Excel 貼上名單（另開資料表）；簡易賽程表與圖片帶入本班選手。
  - 進度（2026-11-18）：名單匯入完成（競賽資料 → 選手名單；Google 表單回覆一班一列，依班級整份取代、預覽、復原；roster_entries 表；遮名在伺服器端）；年級賽程改成兩欄選單（年級｜班），選班後每個賽程項目下面列出本班選手，簡易賽程表（PDF／圖片）也帶入，已部署（2026-11-18）。② 抽籤分組已部署（2026-11-18）：競賽資料 → 抽籤分組，印空白／結果抽籤表、照紙本輸入組-道（自動檢查、電腦抽備用、可復原），draw_codes 表；選手旁顯示第幾組第幾道、大隊接力顯示本班道次。田賽未納入抽籤（待使用者確認是否要編號）。③ 成績登錄已部署（2026-11-19）：/record 記錄組頁（記錄組密碼、照道次輸入、自動排名晉級、拍照上傳）、競賽資料 → 成績（設定密碼、公布）；田賽依班級順序編號（一班 N 名額：(班號-1)×N+名額）、直接填名次、成績選填；決賽道次手動填；同名次各得該名次分數（使用者確認）。設計見 docs/results.md。下一步：③b 成績記錄表列印、頒獎名單、自訂匯出四張表 → ④ 成績公告＋總錦標
  - 使用者要求（2026-11-18）：輸出時選手要放在**每個賽程項目的下面**（例：今天的壘球擲遠下面列出參賽選手、明天的項目下面列明天的），不是另外列一份總名單。年級賽程、簡易賽程表（圖片／PDF）都要；要做賽程 ↔ 競賽項目的對應（依受眾年級＋標題關鍵字：壘球→壘球擲遠、60M、100M、接力→4×100接力…）
  - 已看過舊資料（2026-11-18，只放 scratchpad，不進版控；測試一律用假名）：報名表為「每班一塊左右並排」（班級／參賽選手／性別／參賽項目），一人一項一列，無座號、組別、道次；決賽獲獎名單欄位為 項目／班級／姓名／sex／年級／成績／名次／備註，男女分開取前六；班級寫法混雜（1年06班、一年02班、三年2班、601）→ 匯入時統一成三碼 106／602。
  - 已決定：組別道次不一定有，有些項目只有「編號」→ 名單欄位做成選填（組別、道次、編號）；分組資料使用者之後再處理後提供。
  - 抽籤分組表格式（2026-11-18 使用者提供截圖）：每年級一張，每個項目＋性別一塊（例：六男60公尺（1、2組）／（3、4組）、六女4x100接力、六年級大隊接力），每塊兩欄「班級｜分組道次」，道次寫成「組-道」如 1-5；組別道次是**依班級**抽，一班一個項目通常兩個名額（1、2組一個、3、4組一個）→ 選手名單要能把報名的學生對到該班的名額
  - 已決定：姓名預設顯示全名，但要做成可調整模式（全名／遮名／不顯示），放在顯示設定；遮名要在伺服器端處理才算真的保護。
  - 暫定期程：M1 確認資料格式 11/18–20 → 班級設定＋個資 11/21–24 → 名單匯入 11/25–28 → 老師畫面 11/29–12/2 → 輸出＋複賽流程 12/3–5 → 緩衝驗收 12/6–7（運動會 12/14 起）
- [x] M2. 公告欄＋跑馬燈：管理者發公告（例：複賽名單已公布，到哪裡查看），畫面上方跑馬燈顯示
  - 已決定（2026-11-18）：電腦版紅色跑馬燈、手機版黃底深褐字公告條（不捲動、多則輪流）；發布時選「顯示多久」（30 分～3 天或一直顯示），時間到自動消失；連結可到年級賽程、賽程清單或外部網址；存在 settings.announcements（不需 migration）
- [x] 班級設定＋積分規則（2026-11-18 部署）：管理者「競賽資料」視窗（電腦版頂部紫色按鈕、手機版設定最上面），不加新分頁；settings.classCounts（三碼班級 601…）、settings.scoringRules（預設學校辦法）；shared/competition.ts 的 normalizeClass 統一舊檔案班級寫法。已決定：老師看的成績、總錦標放在「年級」分頁頂部切換（賽程／成績／總錦標），匯入一律「整份取代同範圍＋先預覽」以便每年重新上傳
- [x] M3. （2026-11-19 部署，commit b1044fe：年級分頁「總錦標」長條圖＋名次動畫，只算已公布決賽）田徑總錦標：管理者登錄名次積分（例：60M 第一名 6 分），自動累計各班分數；依年級列出全部班級，含長條圖／排名跑動動畫
  - 已決定：計分規則由管理者在設定裡自己填（每個名次幾分、接力是否另計）；可貼上「決賽獲獎名單」格式自動換算；舊總錦標表為各年級冠亞季殿
  - 學校積分辦法（107 週年，使用者提供 2026-11-18）：個人項目取前四名 5／3／2／1 分、取前六名 7／5／4／3／2／1 分；團體項目取前四名 10／6／4／2 分；同分時依金、銀、銅牌數依序比較；各學年取冠亞季殿。→ 設定頁預設值就用這套
- [x] M4. 電腦版版面（2026-11-18 部署）：頂部列固定一行、拿掉系統名稱（筆電寬度下原本會把標題擠成直排、頂部列變很高）；時間軸 1 小時 120→180px；打開一天自動捲到第一個賽程；場地欄最寬 380px、比重依絕對筆數（5 筆以上才 2 倍）；沒篩選時每個角色都看到完整場地，有篩選才縮細條（細條表頭改橫寫）
- [x] M5. （2026-11-19 部署，commit b1044fe：年級分頁「成績」依比賽日分組、大會認證照片；公告可連到成績公告／總錦標；手機「場地」分頁只給管理者）成績公告區（2026-11-18 使用者追加，和總錦標分開）：各項目成績、名次的公布區域，公告跑馬燈可以連到這裡。細節待討論（可沿用「決賽獲獎名單」格式：項目、班級、姓名、性別、年級、成績、名次、備註）
- 試用回饋（2026-11-19 部署，commit e3eb2af）：成績記錄表照學校紙本（徑賽橫式道次在上、決賽帶預賽成績、終點記錄／計時主任／終點主任；田賽 ○成×敗、灰底成績、規則行可在後台設定改、裁判簽名）；有預賽的決賽要等預賽公布＋排好道次才能印；表格列印・匯出改成勾選要印的項目（記在裝置）；成績記錄表可選「填入已登錄的成績」；**活動名稱**（settings.meetName）一處設定，用在網站標題、後台、所有表格抬頭（以多校客製為方向）；電腦版公告改成黃底深褐字。大會紀錄（破紀錄）使用者決定先不做。待問：電腦版頂部按鈕是否改成只顯示圖示，讓活動名稱完整顯示。
- 檢錄地點＋校園地圖（2026-11-19 部署，commit 95b3a3a、c986e50，migration 0010）：場地的檢錄地點（賽程可另改）；校園地圖上傳一次，在地圖上點位置圈出場地／檢錄處（賽程可另圈），也可直接上傳圖片；老師看到「檢錄 08:40・地點」並可點開紅圈地圖；更換地圖保留標記並提醒確認。電腦版頂部次要按鈕只顯示圖示，活動名稱完整顯示（commit fac1ffc）。
- 練習場＋時鐘等（2026-11-19 部署，commit 4125117）：練習場（<id>-practice，後台設定建立／重設，複製正式資料但不含成績，記錄組同一組密碼可登入，提示條＋【練習】標題，?project= 會記在裝置）；正式版只用真實時間（模擬只在練習場）；手機今日、電腦上方數位時鐘；列印項目改下拉多選（搜尋、全選／取消全選、已選標籤）；公告可預約開始時間（settings.announcements[].startAt）。
- 清除全部成績（2026-11-20 部署，commit 11ef83e，migration 0011）：後台「設定」最下面，輸入「清除全部成績」才能清；只清成績和照片（名單、抽籤、賽程不動），清之前整份封存，可「復原」；練習場也能用、只影響練習場。設計見 docs/results.md。
  - 構想（2026-11-18 和使用者討論）：成績由管理者登錄（從該項目的報名名單點選名次＋選填成績），登錄一次自動用在：成績公告、總錦標積分、頒獎名單（頒獎梯次底下自動列出得獎者，可列印）、預賽→決賽晉級名單。老師只看不登記。待確認：記錄組老師是否也要能登錄（另設只能登錄成績的密碼）
  - 已決定（2026-11-18）：成績由**記錄組**登錄，用另一組「記錄組密碼」（管理者在競賽資料自己設定、可換；只能寫成績）；獨立網址頁面（例 /record，不放底部分頁），選項目 → 照道次表輸入成績（Enter 跳下一格，也可整欄貼上）→ 自動排名。預賽晉級：全部小組合併取時間最快 N 名（每項可設，預設 6），同分標黃讓管理者決定，可標棄權、犯規；公布後決賽名單自動產生。田賽也輸入成績自動排名（成績可空、可直接點名次；跳高同高度手動決定）。順序：①每個項目下列選手 ②抽籤分組 ③成績登錄＋記錄組密碼＋頒獎名單 ④成績公告＋總錦標
  - 已決定（2026-11-18）：大會成績以**手寫＋蓋章的紙本**為正式依據。流程：①系統印「成績記錄表」（已帶組道、班級、姓名，空白成績欄＋紀錄員簽名＋大會章位置）②現場手寫、大會蓋章 ③記錄組在系統輸入成績＋拍照上傳蓋章紙本（照片自動縮小；也可先只傳照片、晚點補打）④管理者按「公布」才進成績公告（顯示「大會認證」＋看照片）、總錦標、頒獎名單；系統和紙本不同時以紙本為準並留修改紀錄
  - 自訂匯出要加的表（2026-11-18）：各班參賽名單（現在就做，和「每個項目下列選手」一起）、檢錄名單（抽籤後）、成績記錄表（抽籤後）、頒獎名單（成績登錄後）
- ③b 進度（2026-11-19）：成績記錄表（/record 每項、管理者整年級）、檢錄名單、頒獎名單（依頒獎梯次）、自訂匯出「競賽表格」四張已做好、完整測試通過、截圖已給使用者，已部署（2026-11-19，commit 16c09e4，含檢錄橫式每班一格、頒獎梯次手動改、大隊接力顏色人數）。待使用者決定（不決定就維持現狀）：①頒獎梯次對應：目前看頒獎賽程標題＋受眾年級，標題只寫「頒獎（一）」又沒勾受眾會全部歸到「其他」→ 要不要讓管理者自己指定每個項目在哪個梯次？②接力檢錄名單：目前一隊一列一個報到格 → 要不要每位隊員一列？③徑賽成績記錄表「備註」欄很寬 → 要不要分出風速等欄位？④標題沒寫年級的賽程（如「100M + 60M 徑賽決賽」）檢錄名單會和「六年級 60M 決賽」重複各一份 → 保留哪一份？
- 已決定（2026-11-19）：③b 問題回覆 ①頒獎梯次自動判斷＋管理者可逐項改（settings.awardSlots）②接力檢錄每位隊員一列 ③備註欄維持 ④決賽名單等預賽（使用者提供手繪檢錄表）。檢錄名單改成**橫式、每班一格**（601～605／606～610），格上「全班到齊 ☐」＋每位選手各一個 ☐；大隊接力不列姓名，改列組道、棒子顏色、號碼衣顏色、應到人數（年級統一，settings.bigRelay）、實到 ___ 人；顏色在抽籤分組抽完後輸入；導師年級賽程顯示「本班 第1組第3道・紅棒・黃衣」。  - 已決定（2026-11-19）：**後台整合**——競賽組、成績組不用給大家看，合成一個獨立後台頁（例 /admin），內分：班級、選手名單、抽籤分組、成績登錄（原 /record 搬入，舊網址轉址）、成績公布／頒獎、表格列印匯出、積分規則與記錄組密碼；管理者看全部，記錄組密碼只看成績登錄與成績記錄表；前台主畫面不加底部分頁，只放「後台」按鈕。順序：先部署檢錄名單＋大隊接力顏色，再做後台整合。 → 已部署（2026-11-19，commit ef0f02b）：/admin/<classes|roster|draw|record|awards|tables|settings>，/record 轉址到 /admin/record。

### N. 第三波：全面檢視後的改善（2026-11-20，四個 sub-agent 分析：流程、版面、穩定安全、多校）

**緊急發現（2026-11-20）**：D1 免費方案每天寫入上限 10 萬列，當天寫了 102,574 列 → 到台灣時間隔天 08:00 前全站存不了檔（看可以）。原因不是 bug（89 次存檔都是真的修改，只有 2 次重複），而是**每次存檔整份刪掉重寫**：改一個賽程也重寫全部 31 賽程、159 位裁判、89 項器材、49 個場地對應＋索引 ≈ 1,150 列（裁判佔 58%）。同帳號的 nice-family 共用額度（當天約 400 列）。用量查詢：Cloudflare GraphQL `d1AnalyticsAdaptiveGroups`、`d1QueriesAdaptiveGroups`。
- 待使用者決定：升級 Workers Paid（每月 5 美元，每月 5,000 萬列）當保險。
- 額度恢復後：把正式專案的名單改成**遮名**（settings.rosterNameMode = 'mask'，使用者已同意）。

**第一批（使用者 2026-11-20 同意開始）**
- [x] N1. **存檔只寫有變動的部分**（db.ts `writeProject`：先讀雲端現況比對，只刪改／新增有變的賽程與子表、場地、比賽日、司令台；版本檢查與版本紀錄照舊）；用正式資料快照測試改前改後內容完全相同、寫入列數大幅下降。最優先。
- [x] N2. 比賽狀態要看日期（今天不是那一天就不標「已結束」）；打開網站依日期自動選今天／下一個比賽日。設定「打開網站先顯示」：自動（預設：比賽日當天開「今日」，其他日子開「年級」）／一律年級／一律今日。
- [x] N3. 成績存檔加版本檢查：兩位記錄組同時存同一項不互相蓋掉（409＋提示重新載入）；輸入中的成績暫存在裝置，重新整理可接續。
- [x] N4. 預賽成績更正後，決賽名單和現在的晉級者不一致要提醒，可一鍵更新（保留已排道次）。
- [x] N5. 手機即時連線斷線偵測（收不到 pong 就重連）＋ 名單／抽籤／成績更新也推送；API 請求加逾時。
- [x] N6. 密碼猜錯次數限制（管理者、記錄組）；記錄組密碼最短加長。
- [x] N7. 備份與部署比對加入名單、抽籤、成績。
- [x] N8. **命名版本**：版本紀錄可「存成正式版本」並取名（例「11/20 賽程定稿」），命名的永久保留、不被自動清掉；自動存檔可事後補名字；分「命名版本」「自動存檔」兩區。
- [x] N9. 系統預設姓名顯示改成遮名。

- **已部署（2026-11-21 09:18，version e506bfb6）**：第一批 088b019、第二批 ad14d3d、第三批 839f028（決賽抽籤展示 /admin/draw-show、公布決賽道次 migration 0013、本班領獎提醒、隱藏本班沒晉級的決賽、操作卡列印、密碼限制同一錯密碼只算一次）；migrations 0012、0013 已套用，部署前後資料比對相同；正式專案名單已改遮名（存檔 rowsWritten 8）。
- **已部署（2026-11-21 11:21，commit fe0060e）**：老師回報修正——器材可分位置（發令／起點／終點，settings.equipmentLocations，字串「位置：器材」，同器材可放不同位置，總表跨位置合計）；存成圖片改成一頁一張、限制像素（iPhone 多頁檢錄表存圖會當掉）。
- **已部署（2026-11-21 15:59，commit 11705c8、f2383df）**：年級賽程「年級」選「裁判」→ 選裁判姓名，列出他負責的項目與職務（不分年級；括號當備註，例「恩揚(輪替)」→「發令（輪替）」；姓名從裁判欄拆出，正式資料 45 位）；部署前用寫入規則檢查備份（`scripts/check-schema.sh`）。提醒使用者：正式資料「宣喻」「宣諭」會變成兩個人。
- **已部署（2026-11-21 17:16，commit d51e93f）**：資料庫 schema 檢查第 2 步——整份賽程存檔收緊（時間 00:00～24:00 且結束不早於開始、比賽日／場地要存在、長度與筆數上限、設定的受眾／積木／顯示設定）；錯誤訊息寫出是哪一項；PDF 附件上限 1.8MB → 1.3MB（data URL 才放得進 D1 一格 2MB）。26 份正式備份都通過。
- [x] schema 第 3 步（2026-11-21 17:58 部署，commit 3582f7e）：`src/worker/body.ts` 統一讀請求（整份賽程 2MB、名單 1MB、抽籤／成績 256KB、小請求 4KB，超過 413）；公布、道次公布、版本名稱、地圖改名、記錄組密碼、清除成績都改用 schema；extra 每筆最多 4000 字、設定最多 100000 字（`KNOWN_KEYS` 要和 schema 一致，有測試）。
- [x] （2026-11-21 19:29 部署 43a0107，草稿依格子合併 draftMerge.ts）時間競賽：大隊接力在抽籤分組輸入棒子、號碼衣、人數後按儲存，伺服器慢時存進去的 settings.bigRelay 只剩最後輸入的號碼衣（棒子、人數不見）。推測抽籤結果與設定分兩次存，中間收到雲端更新把未存的輸入蓋掉。E2E `draw.spec.ts:97` 偶爾重現。
- [x] schema 第 4 步（2026-11-21 20:45 部署，migration 0014，sub-agent 做）：D1 trigger 擋時間範圍、結束早於開始、比賽日／場地參照、空白 id；訊息開頭「資料庫檢查：」，Worker 轉成 400。部署後正式資料原樣存回 200（rowsWritten 8）。
- [x] schema 第 5 步（同上部署，sub-agent 做）：API 測試讀回也用寫入規則檢查；`GET /api/projects/:id/integrity`（管理者）＋賽前檢查清單「雲端資料完整」。正式資料 issues 為空。
- [x] （2026-11-21 20:45 部署 6d69854：地圖清單讀取失敗重試 2/5/15 秒、讀取中不誤判）不穩定的 E2E：`venue-maps.spec.ts`「校園地圖…導師看到紅圈」在電腦慢時，編輯視窗打開時用的還是舊快取（場地檢錄處標記還沒讀到）→ 顯示「場地還沒有標檢錄處」；已 commit 的版本也會失敗，和 schema 無關。另外整輪測試後段偶爾 seedProject 被 429（前面的密碼測試留下鎖定）。
- **已部署（2026-11-22 00:07，commit 0acf1b0，migration 0015）**：後台「賽前準備」頁（/admin/prep，sub-agent 做）——自動檢查分 6 階段並標負責組別（催交名單歸競賽組）、各組進度、各組待辦（prep_todos 表，一勾一列）、組長與權責、各組密碼（project_secrets，各組只能勾自己組，管理者全部；記錄組沿用記錄組密碼）、每張檢錄表自動列成競賽組待辦（第一次勾才存）；頒獎名單「獎狀核對」版（印／核兩欄，3ad019a）。部署後正式 API 正常、存檔 rowsWritten 8。
- [ ] 使用者待做：在「賽前準備 → 管理組別」填組長、設各組密碼，交給組長。
- **已部署（2026-11-22 07:39，migration 0016）**：①自動檢查歸哪一組可由管理者調整 ②獎狀名單唯讀連結 ③異動紀錄。部署後正式存檔 rowsWritten 8、沒變動的存檔不記異動。
- [x] ④附件改存 R2（2026-11-22 11:38 部署，migration 0017，bucket sport-day-attachments 由 deploy.sh 建立）：使用者已啟用 R2 並給 API token「Workers R2 Storage：Edit」；先前的 revert 已 reapply（37ae0a2）。部署後讀不存在的附件 404（R2 已接上）、附件清單 200、存檔 rowsWritten 8。
**11/23 使用者與體育組確認後的問題總表（P 段，分四批）**
- 第一批（11/23 開工，三個 sub-agent）：
  - [ ] P1 比賽日排序：新增 12/15 會排到 12/19 後面、放會前賽又排到 12/18 後面且移不動 → 新增時依日期插入、可拖曳／上下移、可跨分類、「依日期排序」。
  - [ ] P2 抽籤表顯示姓名（601 王○○）；預賽分組四組輪流、同班盡量不同組；22 人分 6/6/5/5；5 人空第 6 道、4 人用 2～5 道（可設定）。
  - [ ] P3 檢錄表可選「依組道」（預設）或「依班級」排列。
  - [ ] P4 決賽道次規則可自己輸入（預設 第1名→3道、2→4、3→2、4→5、5→1、6→6），與原本抽籤模式並存。
  - [ ] P5 決賽名次依成績自動算；老師查成績只顯示到第 N 名（預設 6，伺服器端過濾），管理者／記錄組看全部。
- 第二批（**已部署 2026-11-23 22:5x**，commit 3410a8a、6937a97；部署前後資料比對相同）：使用者待做：在「賽前準備 → 分工」確認分工、在「管理組別」給各組設密碼。分工設定 settings.staffJobs（shared/staffJobs.ts）；後台工作＝選手名單、抽籤分組、成績登錄、成績公布・頒獎、表格列印，一個工作歸一組（或只有管理者），伺服器依同一份設定擋寫入；各組改自己頁面的設定走 PATCH /api/projects/:id/settings（只限該工作的欄位）；記錄組密碼＝記錄組的組別密碼；抽籤的自動檢查改歸競賽組。班級、設定、版本紀錄仍只有管理者。
  - [ ] P6 登入先選身分：管理者＋各組（每組一個密碼、同一處設定；記錄組密碼併入記錄組）；各組看得到哪些頁面由管理者決定；抽籤歸競賽組。
  - [ ] P7 分工用問答卡片（左右滑／點 A、B、C 組，可當場新增組別；組別可拆成成績登錄組、成績公布組、頒獎組、司令台組…）。
- **第三批已部署（2026-11-24 09:50，commit 5922c92、a19b7db；migration 0018；備份 backups/sport-day-20261124-095024.*）**。之後加的：拿掉點券文字、成績組可改大會紀錄、整天頒獎安排可拖項目與梯次、頒獎人、備忘（底部固定列）、點名「到了」（新分工工作 awardCall 頒獎點名，預設競賽組）、司儀稿（每天一份）。
- **第四批進度（2026-11-24）**：P13 演練指引已做完（docs/guide/card-practice.md、練習場提示條與設定頁「演練指引」、操作卡可印、重設練習場會清頒獎進度）；賽前準備最上方放「管理組別與各組密碼」＋「分工」（顯示還有幾組沒設密碼）；playwright webServer 等待改 5 分鐘。**已部署（2026-11-24 12:17，commit 1950d72，備份 backups/sport-day-20261124-121714.*）**；部署時不要同時跑別的測試，會逾時。之後做 P12（一鍵抽籤＋全螢幕動畫；先問使用者：依年級或依項目揭曉、要不要自動播放、要不要音效）。
- （舊紀錄）第三批（11/23 晚上做完，unit／API 測試通過，新 E2E 通過）：P8 ResultPanel.tsx 浮動面板；P9 公布／發公告分開（公告帶 unitId，成績公布組可改 announcements）；P10 shared/meetRecords.ts（設定頁「大會紀錄」、登錄橫幅、成績公告／頒獎名單標示、記錄表最下一行）；P11 後台「頒獎・司令台」（新分工工作 ceremony 預設公告組、settings.awardOrder、migration 0018 award_progress、即時推送 kind awards）。截圖腳本在 scratchpad shots3.spec.ts（複製到 tests/e2e 跑完刪掉）。
  - [ ] P8 成績公布不跳頁：從下方拉出浮動面板（可收起）看成績、公布。
  - [ ] P9 「公布成績」與「發公告」分兩個按鈕（公告自動帶文字）。
  - [ ] P10 大會紀錄：一項（項目×年級×性別）一筆，使用者自己輸入；登錄成績時判斷破紀錄、成績公告／頒獎名單標示（規則：破紀錄每人點券 100 元）；**成績記錄表最下面加一行「大會紀錄：○○」**。
  - [ ] P11 司令台／頒獎組專用頁：排頒獎順序（哪天、先念哪年級哪項，可拖曳）、唱名／叫人／檢錄清點三方看同一份順序（現在頒到哪、下一項是誰、缺誰）；梯次清單點開展開得獎名單。
- 第四批：
  - [ ] P12 一鍵抽籤（全部或一個項目）＋全螢幕動畫（建議依年級分批揭曉、可自動播放、最後總表，另有直接看結果）。
  - [ ] P13 練習場演練指引（怎麼進、各組步驟、怎麼重設）。
- 使用者 11/23 回覆：第 7 名以後名次和成績都不顯示，但改成**逐一勾選要顯示的名次**（預設 1～6，並列時可多勾）；大會紀錄一項一筆；公告用現有公告功能自動帶文字，由成績公布組按「公布」再按「公告」。
- 依學校競賽規則 PDF（11/23）：決賽道次預設應為 **3-4-2-5-6-1**（第 5 名第 6 道、第 6 名第 1 道，第一批原本設成 3-4-2-5-1-6 要改）；擇優同分依分組先後；60/100 預賽每年級 3～4 組；400 接力預賽 2 組取 6；跳遠／跳高／400 接力獎到第 4 名，其他到第 6 名；計分 前4名 5-3-2-1、前6名 7-5-4-3-2-1、團體 10-6-4-2；總錦標同分比金銀銅牌數（待確認系統有沒有）；立定跳遠同分比次優成績（系統目前只記最佳一次，待決定要不要記三次試跳）。

- 舊紀錄（2026-11-20）：第一批 commit 088b019、第二批 commit ad14d3d，完整測試通過、使用者已確認截圖與說明網頁；**等 11/21 08:00 D1 額度恢復後一起部署**，部署後把正式專案名單改遮名、提醒取消公布空白的一男立定跳遠決賽。第二批待決定：決賽道次給導師看的時機（目前管理者排好即可見）、操作卡要不要做成可列印版。之後候選：標記開始的復原、現場調度密碼、成績公告／總錦標全校畫面。

**第二批**（已完成，未部署）：導師年級賽程顯示本班晉級決賽選手與道次；後台賽前檢查清單；使用說明更新＋三張當天操作卡（記錄組、司令台、競賽組）；版面小改（手機頂部同步標籤縮小、戶外高對比、載入時不顯示「尚未建立比賽日」、提示不蓋住按鈕、離線橫幅、隱藏「磁吸」等工程用語、記住上次選的年級、時間軸字級最小 12px、細流表列印加頁碼與列印時間）；**頒獎名單取前幾名可自己設定**（2026-11-20 使用者決定：預設跟計分規則一樣，可逐項改；設計上保留之後再調整的彈性，例如上台人數、每項不同名次，不要寫死）。

**之後（挑選）**（2026-11-20 使用者說明：田賽上台是前三名，但頒獎名單仍列到第六名；不需要標「上台」）：決賽道次自動建議、檢錄廣播稿與頒獎唱名稿、成績更正原因與修改紀錄、單一選手修改（換人、退賽）、延後顯示原定時間、雨天備案、獎狀套印、現場調度密碼、總錦標手動加分項目。

**之後**：司儀稿可以上傳 PDF（2026-11-24 使用者同意之後再做；要讓 r2-cleanup 認得這類附件，不然會被當成沒用到而清掉）。

**運動會後（多校）**：建立活動精靈（2026-11-23 討論）：先選活動類型（校慶運動會、班際賽、單項比賽…）→ 帶入學校範本 → 勾要用的功能 → 分工問答只問有勾的工作；短期可先把「分工已確認」放進賽前準備第一階段（使用者尚未決定）。比賽項目改成設定（目前寫死 9 項）、每校一組管理者密碼、年級班級可設定、新增年度從去年複製、settings 集中成學校範本、附件改獨立存放（不放專案 JSON）、拆分 sheets.ts、文件與 CLAUDE.md 資料表清單更新。

---

## 2. 樣板

### `.env.example`
```bash
# 複製為 .env 後填入（.env 已列入 .gitignore）
CLOUDFLARE_API_TOKEN=
CLOUDFLARE_ACCOUNT_ID=
ADMIN_TOKEN=
```

### `.gitignore`
```gitignore
node_modules/
.env
.dev.vars
.wrangler/
backups/
.claude/settings.local.json
```

### `package.json`
```json
{
  "name": "sport-day",
  "private": true,
  "type": "module",
  "scripts": {
    "dev": "wrangler d1 migrations apply sport-day-db --local && wrangler dev",
    "deploy": "bash scripts/deploy.sh",
    "db:new": "wrangler d1 migrations create sport-day-db",
    "db:migrate": "wrangler d1 migrations apply sport-day-db --remote",
    "tail": "wrangler tail"
  },
  "devDependencies": {
    "wrangler": "4.156.0"
  }
}
```

### `wrangler.jsonc`
```jsonc
{
  "$schema": "node_modules/wrangler/config-schema.json",
  "name": "sport-day",
  "main": "src/worker.js",
  "compatibility_date": "2026-10-01",
  "assets": {
    "directory": "./public",
    "binding": "ASSETS"
  },
  "d1_databases": [
    {
      "binding": "DB",
      "database_name": "sport-day-db",
      "database_id": "REPLACE_WITH_D1_ID",   // bootstrap.sh 會自動填入
      "migrations_dir": "migrations"
    }
  ],
  "observability": { "enabled": true }
}
```

### `migrations/0001_init.sql`
```sql
-- 每個專案（例如 school-sports-115）存一份完整賽程 JSON
CREATE TABLE IF NOT EXISTS projects (
  id          TEXT PRIMARY KEY,
  data        TEXT    NOT NULL,          -- { venues, dates, events }
  updated_at  INTEGER NOT NULL           -- epoch ms，前端用來判斷有沒有新版本
);
```

### `src/worker.js`
```js
const JSON_HEADERS = {
  'Content-Type': 'application/json; charset=utf-8',
  'Cache-Control': 'no-store',
};

const json = (body, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: JSON_HEADERS });

// 用固定時間比較，避免 timing attack
function safeEqual(a = '', b = '') {
  const enc = new TextEncoder();
  const x = enc.encode(a), y = enc.encode(b);
  if (x.length !== y.length) return false;
  let diff = 0;
  for (let i = 0; i < x.length; i++) diff |= x[i] ^ y[i];
  return diff === 0;
}

function isAdmin(request, env) {
  const auth = request.headers.get('Authorization') || '';
  const token = auth.startsWith('Bearer ') ? auth.slice(7) : '';
  return Boolean(env.ADMIN_TOKEN) && safeEqual(token, env.ADMIN_TOKEN);
}

const ID_RE = /^[A-Za-z0-9_-]{1,64}$/;

async function handleApi(request, env, url) {
  // /api/health
  if (url.pathname === '/api/health') return json({ ok: true });

  // /api/projects/:id  與  /api/projects/:id/version
  const m = url.pathname.match(/^\/api\/projects\/([^/]+)(\/version)?$/);
  if (!m || !ID_RE.test(m[1])) return json({ error: 'not_found' }, 404);
  const [, id, versionOnly] = m;

  if (request.method === 'GET') {
    if (versionOnly) {
      const row = await env.DB.prepare('SELECT updated_at FROM projects WHERE id = ?')
        .bind(id).first();
      return json({ updatedAt: row?.updated_at ?? null });
    }
    const row = await env.DB.prepare('SELECT data, updated_at FROM projects WHERE id = ?')
      .bind(id).first();
    if (!row) return json(null);
    return json({ ...JSON.parse(row.data), updatedAt: row.updated_at });
  }

  if (request.method === 'PUT' && !versionOnly) {
    if (!isAdmin(request, env)) return json({ error: 'unauthorized' }, 401);

    let body;
    try { body = await request.json(); } catch { return json({ error: 'bad_json' }, 400); }
    if (!body || !Array.isArray(body.events)) return json({ error: 'invalid_payload' }, 400);

    const updatedAt = Date.now();
    const data = JSON.stringify({
      venues: body.venues ?? [],
      dates: body.dates ?? [],
      events: body.events,
    });
    await env.DB.prepare(
      `INSERT INTO projects (id, data, updated_at) VALUES (?1, ?2, ?3)
       ON CONFLICT(id) DO UPDATE SET data = excluded.data, updated_at = excluded.updated_at`
    ).bind(id, data, updatedAt).run();

    return json({ ok: true, updatedAt });
  }

  return json({ error: 'method_not_allowed' }, 405);
}

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    if (url.pathname.startsWith('/api/')) {
      try {
        return await handleApi(request, env, url);
      } catch (err) {
        console.error(err);
        return json({ error: 'internal_error' }, 500);
      }
    }
    // 其他路徑交給靜態資源（public/）
    return env.ASSETS.fetch(request);
  },
};
```

### `scripts/_env.sh`（共用：讀 `.env`）
```bash
#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")/.."
if [ -f .env ]; then set -a; . ./.env; set +a; fi
: "${CLOUDFLARE_API_TOKEN:?請在 .env 設定 CLOUDFLARE_API_TOKEN}"
: "${CLOUDFLARE_ACCOUNT_ID:?請在 .env 設定 CLOUDFLARE_ACCOUNT_ID}"
export CLOUDFLARE_API_TOKEN CLOUDFLARE_ACCOUNT_ID
WR="npx --no-install wrangler"
```

### `scripts/bootstrap.sh`（一次性：建立 D1 + Worker）
```bash
#!/usr/bin/env bash
. "$(dirname "$0")/_env.sh"

if grep -q 'REPLACE_WITH_D1_ID' wrangler.jsonc; then
  echo "▶ 建立 D1 資料庫 sport-day-db"
  OUT=$($WR d1 create sport-day-db 2>&1) || { echo "$OUT"; exit 1; }
  echo "$OUT"
  DB_ID=$(echo "$OUT" | grep -oE '[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}' | head -1)
  [ -n "$DB_ID" ] || { echo "抓不到 database_id"; exit 1; }
  sed -i "s/REPLACE_WITH_D1_ID/$DB_ID/" wrangler.jsonc
  echo "✔ 已寫入 database_id = $DB_ID"
else
  echo "✔ wrangler.jsonc 已有 database_id，略過建立"
fi

bash scripts/deploy.sh
echo "🎉 完成，記得 commit wrangler.jsonc"
```

### `scripts/deploy.sh`（日常部署：migrations → deploy → secret）
```bash
#!/usr/bin/env bash
. "$(dirname "$0")/_env.sh"

echo "▶ 套用 D1 migrations"
$WR d1 migrations apply sport-day-db --remote

echo "▶ 部署 Worker"
$WR deploy

if [ -n "${ADMIN_TOKEN:-}" ]; then
  echo "▶ 同步 ADMIN_TOKEN secret"
  printf '%s' "$ADMIN_TOKEN" | $WR secret put ADMIN_TOKEN
fi
```

### `scripts/backup.sh`
```bash
#!/usr/bin/env bash
. "$(dirname "$0")/_env.sh"
mkdir -p backups
FILE="backups/sport-day-$(date +%Y%m%d-%H%M%S).sql"
$WR d1 export sport-day-db --remote --output "$FILE"
echo "✔ 已備份到 $FILE"
```

### `scripts/import-json.sh`（把前端匯出的 JSON 備份寫進 D1）
```bash
#!/usr/bin/env bash
. "$(dirname "$0")/_env.sh"
FILE="${1:?用法: import-json.sh <檔案.json> [projectId]}"
PROJECT="${2:-school-sports-115}"
: "${WORKER_URL:?請在 .env 設定 WORKER_URL，例如 https://sport-day.xxx.workers.dev}"
: "${ADMIN_TOKEN:?請在 .env 設定 ADMIN_TOKEN}"

curl -fsS -X PUT "$WORKER_URL/api/projects/$PROJECT" \
  -H "Authorization: Bearer $ADMIN_TOKEN" \
  -H "Content-Type: application/json" \
  --data-binary "@$FILE"
echo
```

### `.github/workflows/deploy.yml`（已改為只能手動觸發，最新版本以 repo 內檔案為準）
```yaml
name: Deploy to Cloudflare

on:
  workflow_dispatch:

concurrency:
  group: deploy-production
  cancel-in-progress: false

jobs:
  deploy:
    runs-on: ubuntu-latest
    steps:
      - uses: actions/checkout@v4

      - uses: actions/setup-node@v4
        with:
          node-version: 22
          cache: npm

      - run: npm ci

      - name: Migrate, deploy, sync secret
        env:
          CLOUDFLARE_API_TOKEN: ${{ secrets.CLOUDFLARE_API_TOKEN }}
          CLOUDFLARE_ACCOUNT_ID: ${{ secrets.CLOUDFLARE_ACCOUNT_ID }}
          ADMIN_TOKEN: ${{ secrets.ADMIN_TOKEN }}
        run: bash scripts/deploy.sh
```

### 前端改寫參考（`public/index.html` 的同步函式）
```js
// 部署在 Worker 上時，API 和頁面同網域
function getCloudEndpointUrl() {
  const proj = (cloudConfig.projectId || 'school-sports-115').replace(/[^a-zA-Z0-9_-]/g, '_');
  return `/api/projects/${proj}`;
}

// PUT 時帶上管理者密碼
await fetch(getCloudEndpointUrl(), {
  method: 'PUT',
  headers: {
    'Content-Type': 'application/json',
    'Authorization': `Bearer ${cloudConfig.adminToken}`,
  },
  body: rawJson,
});

// 輪詢：先看版本號
async function pollCloudUpdates() {
  const v = await (await fetch(getCloudEndpointUrl() + '/version')).json();
  if (!v.updatedAt || String(v.updatedAt) === cloudConfig.lastCloudHash) return;
  cloudConfig.lastCloudHash = String(v.updatedAt);
  applyCloudPayload(await (await fetch(getCloudEndpointUrl())).json());
}
```
> 注意：PUT 成功後，要用回應裡的 `updatedAt` 更新 `lastCloudHash`（伺服器時間），不要用前端的 `Date.now()`，不然自己剛寫入的資料會被當成新版本再抓一次。

## 2026-11-27 之後
- 2026-11-27【TODO】拆檔：待辦與仍有效的決定留在 TODO.md，歷史搬到本檔。
- 2026-11-27【裁判】正式資料「宣喻」改成「宣諭」（400M 接力決賽第三接力區，透過 API 存檔，前後比對只差這一處）。
- 2026-11-27【總錦標】確認同分依序比金、銀、銅牌數已實作（shared/results.ts，有單元測試）。
- 2026-11-28【抽籤】P12 一鍵抽籤（動畫）＋預賽組道依年級「公布給導師」（migration 0019 draw_publish，舊的三年級設為已公布）；已部署（6fdf23c）。
- 2026-11-29【入口】前台常駐後台按鈕、五格登入、各組複製連結、合併重複入口（0296047）
- 2026-11-29【成績】成績格式提醒、公告／頒獎顯示成績與大會紀錄、破紀錄／逼近／激戰標示、點公告直接看那一項（69b4a36、7cd5e34）
- 2026-11-29【頒獎】三區（還沒頒→待頒→頒獎中／已頒）、取消都跳確認、大隊接力播報卡（437cb09，migration 0020）
- 2026-11-29【抽籤】公布後鎖定、賽程細節直接列組道；練習場卡片搬到賽前準備（77f516a）；以上 11/29 部署
- 2026-11-29【抽籤】清空這個年級／清空全部年級（7eaf320、4d04e6a）；【備份】一鍵備份到雲端＋下載，清空、重抽前自動備份（b1ec31a）；11/29 晚上部署
- 2026-11-29【後台】選單分成賽前／比賽當天／列印・匯出／系統，「設定」改名「系統」，一鍵備份、練習場搬進系統，頂部備份捷徑（b2dfd9d）；11/29 晚上部署
- 2026-11-30【地圖】校園地圖可直接上傳 PDF（瀏覽器取第 1 頁轉圖片）；各班休息區（settings.classAreas，管理場地標位置，導師在年級賽程點「本班休息區」）；正式版預填 56 班休息區、場地圈與檢錄地點文字（60/100 起點彎道處、400／大隊接力 聖火台後面中庭、全員賽跑 輔導室外空地）
- 2026-12-01【抽籤 固定組別 大隊接力 化妝組】抽籤分組的大隊接力可設定某幾班固定第幾組（settings.drawHeatPins），一鍵抽籤、電腦抽先放進指定組、道次照抽；正式專案設定 604、605、610 固定第 2 組（8dd01f0）
- 2026-12-03【記錄組 改名】全系統「紀錄組」改成「記錄組」（6fbbadd）
- 2026-12-03【司令台 道次介紹】頒獎・司令台頁最上面「現在進行・道次介紹」，取代大隊接力播報卡（9a75a89）
- 2026-12-03【待辦小圓點】每頁右下角各組待辦（含要印的檢錄表，使用者決定保留）；每組不同顏色、衡山毛筆字（管競司楷書、記成行書）（445bd9b）
- 2026-12-03【用量 壓力測試】後台系統頁「用量」卡片（Cloudflare 統計＋線上人數）、scripts/load-test.sh；正式版練習場 20 台 5 分鐘：0 錯誤、中位 0.1 秒、約 2,900 列（13ea66e）
- 2026-12-03【檢錄名單】使用者決定用原本樣式（已是預設），成績記錄表樣式留作選項
- 2026-12-03【成績記錄表 跳遠 跳高】照學校紙本：跳遠第1～3次成績＋最佳成績；跳高 A4 橫式、14 欄高度表頭空白（裁判現場寫）每格三小格；田賽標題改「○○項目競賽記錄表」（23d5280）
- 2026-12-04【檢錄名單 全名、接力姓名】競賽表格頁登入後遮名名單自動重讀全名（沒登入提醒）；接力一班一格姓名不再截斷（備註格縮小）；規則「工作人員用全名、公開才遮名」寫進 CLAUDE.md
- 2026-12-04【AI 小助手】後台「系統」頁：管理者打字 → Claude（claude-opus-5-5）提出要改的顯示設定（白名單 7 項）→ 前後對照、確定才存、可復原；金鑰 ANTHROPIC_API_KEY 用 bash scripts/ai-key.sh 設定（使用者決定運動會前就上線）
- 2026-12-04【檢錄單排版、大隊接力背心顏色】檢錄單一班一格：姓名不縮、勾選框靠右（窄格備註格縮小）；成績記錄表大隊接力每班印號碼背心顏色（之前只有對列接力有顏色）
- 2026-12-04【AI 小助手改用免費 AI】使用者不想付費 → 改用 Cloudflare Workers AI（wrangler.jsonc 的 ai 綁定，免費每天 10,000 neurons、用完當天停、不扣錢）；比較 llama-3.3-70b／mistral-small-3.1／gemma-3 後選 @cf/openai/gpt-oss-120b（中文最穩）；顯示設定只給部分欄位、文字沒加引號也接受；移除 @anthropic-ai/sdk 和 scripts/ai-key.sh
- 2026-12-07【記錄表跳頁、4×100 接力背心】老師回報五六年級 60M、100M、跳高記錄表列印時簽名欄、大會章跑到第 2 頁：原因是「大會紀錄：○○」那一行沒算進高度（之前只看預覽沒印 PDF，沒抓到）→ 重算徑賽、田賽、跳高可用高度（含大會紀錄、多留餘裕），用正式資料重印 20 張都 1 頁；A4 預覽超過一頁加紅框提醒；新增 tests/e2e/print-pages.spec.ts 真的印 PDF 數頁數。4×100 接力在抽籤分組每隊多一欄「背心」（settings.relayBibs，和大隊接力的背心不同，使用者 12/7 決定），印在 400 接力記錄表
- 2026-12-07【大會紀錄 單位、保持人】記錄表「大會紀錄：○○」加單位（田賽公尺、徑賽秒；分:秒寫法不加）；照學校《田徑紀錄表 1150303》把 48 筆大會紀錄的保持人、年度寫進正式資料（例「郭晉亘，111 年」；接力四人）；print-pages 測試加上最長的保持人仍是一頁
- 2026-12-07【司令台 決賽順序】「100M + 60M 徑賽決賽」照標題先後：先全部年級 100M（每個年級女再男），再換 60M（使用者：跟賽程一樣）；司令台道次介紹、檢錄名單都照這個順序（sheets.ts itemOrder）。用正式名單模擬：60M、100M 預賽人數和名單全部相符，決賽 16 組每組 6 人
- 2026-12-07【司令台 400 接力念背心】4×100 接力道次介紹念各隊背心顏色（「第 1 道 601 紅背心」，抽籤分組填的；已寫「背心」不重複）
- 2026-12-07【檢錄名單每張都有抬頭】一筆賽程印好幾張時，抬頭（大會名稱、項目、時間地點）和右上角「給誰」放在表格 thead，列印時每張重複（使用者：少一張會不知道是哪一項、給誰）；預覽檢錄名單只提示「約印成 N 張」不標紅框；print-pages 測試加檢錄名單
- 2026-12-07【接力記錄表姓名整齊】4×100 接力隊員不再用「、」接成一串（會斷在名字中間，例「吳／宥蓁」）：一個名字一格、不斷行，一行兩位置中，字放大到 12.5px；背心顏色移到班級同一行「604（粉背心）」；正式名單重印五六年級 4 張都 1 頁
- 2026-12-07【大會紀錄單位補齊】一分鐘以上寫「1 分 00.64 秒」（之前接力沒單位）；後台大會紀錄設定：輸入框旁寫秒／公尺、「記錄表印：」帶單位和保持人；成績登錄破紀錄提示帶單位（shared/meetRecords.ts markWithUnit）
- 2026-12-07【司令台 按錯介紹完】長按綠色組別號碼（0.6 秒）改回「還沒介紹」並跳回那一組；有介紹完的組時，號碼下方綠框標示操作方法（使用者：標注上去）
- 2026-12-07【全面列印檢查】用正式名單（1021 人次）模擬賽前→預賽公布→決賽公布，14 種表印成 PDF（約 830 頁）逐頁檢查頁數、每頁標題、姓名斷行、字超出格子。修正：頒獎名單 4×100 隊員姓名斷在中間（改一行兩位、不拆名字）、頒獎名單／各班參賽名單／抽籤表印成多張時後面沒有標題（新增 features/RepeatHeader.tsx，標題放 thead 每張重複；頒獎名單每張印梯次＋活動名稱）、跳高／田賽「參賽項目」欄加寬。使用者回報「字真的很小、姓名不置中」：田賽、跳高記錄表格子 9mm 以上時編號、姓名 18px、班級 16px，姓名置中；徑賽記錄表依姓名格高度分三級（三組以內姓名 18px，四組一頁放不下大字維持 13px）；接力隊員 14px；各班參賽名單 11.5→13px。重新全部印過：每張頁數不變、每頁有標題、沒有斷名。
- 2026-12-08【查成績用量 成績版本號】成績、照片有任何變動由 trigger 把 results_versions 加 1（migration 0021）；GET /results 帶 version，Worker 記憶體暫存全部成績（版本沒變不讀 D1；workers.dev 不能用 Cache API），?since= 沒變只回 unchanged（讀 1 列）；成績頁 5 分鐘保險重讀改先問版本；一般人版本號和設定合成一次查詢。清除成績「復原」的筆數改用封存紀錄（trigger 會讓 meta.changes 多算）
- 2026-12-12【休息區】正式版各班休息區改用學校 12/9 場地分配表（草案）：新增底圖「場地分配表（休息區）」（map-mxjtzf65-rest），56 班的圈搬過去（一4～7 在聖火台、四1～9 左邊直排、五11→4 右上、五1～3＋六 在司令台下方）；舊底圖「決賽場地表（休息區）」保留，因為場地、檢錄處的圈還在上面。改前備份 backups/sport-day-20261212-110050。AI 小助手看不到圖片、不能改休息區，使用者決定先不做。
- 2026-12-14【成績單 PDF、沒得名照編號排】蓋章成績單照片多「選檔案（圖片／PDF）」：PDF 在瀏覽器每頁轉一張圖（最多 10 頁，pdfToImages）再照原本縮小上傳，伺服器不用改。使用者回報「沒得名的還是照成績排」：11/23 只改了導師畫面（有設定公開名次時），管理者畫面和沒設定公開名次時漏改；現在 boardTable 的下段（沒得名、沒晉級）一律照成績記錄表順序（組道、班級、編號），已部署。E2E class-awards、final-advance 在比賽日（測試資料含 12/14）重新整理會回到時間表（「打開網站先顯示」自動）而失敗，測試固定 homeView: 'grade'；不是正式站問題。
- 2026-12-14【司儀稿 多位主持人】頒獎・司令台的司儀稿從「一天一份」改成一天可以有好幾位主持人（最多 8 位），各寫各的稿，可以新增、改名、刪除；每台平板記住上次選的主持人。settings.awardScripts 的值改成 [{ id, name, text }]，舊的一段文字讀成「主持人」（schema 兩種都收）。
- 2026-12-14【名次只排到前 6 名】使用者：只要知道前 6 名，第 7 名以後不排名次，避免小朋友比較。決賽名次只排到得獎名次（得獎名次和積分規則名次數取大的；placeLimitOfUnit／capRanks），成績登錄、成績頁、印的記錄表都一樣，手動填超過會擋；同分照常並列（第 5 名兩人並列就沒有第 6 名）。後台「頒獎名單取前幾名」有「鎖定」勾選（預設鎖，awardPlaces.unlocked 打開）。預賽沒晉級的人成績頁不顯示名次（晉級照算）。立定跳遠不記三次試跳，第 6 名同分由裁判決定後手動刪名次。另：E2E「蓋章成績單可以選 PDF」手機版在原本的程式也失敗（照片數多 1 張，疑似測試資料殘留），還沒修。
- 2026-12-15【獎狀套印 Excel】自訂匯出 → 競賽表格新增「獎狀套印（Excel）」：照學校 Word 合併列印用的舊檔，一個項目一個工作表（標題「大會名稱＋項目＋決賽獲獎名單」、欄 參賽項目／班級／姓名／sex／年級／成績／名次／備註、年級→男→女→名次、每塊換底色、接力一位隊員一列），加 400 公尺接力、大隊接力、田徑總錦標冠亞季殿表與破大會紀錄表（預賽破了，決賽要比預賽新紀錄好才算決賽破）。使用者決定：班級「一年06班」、成績照系統寫法加單位沒有例外、備註只寫破大會紀錄（不做次佳勝）、要保留標題（每張名單另有名稱範圍「名單_項目」給 Word 選）；配合學校獎狀範本加「分數」欄（核發體育榮譽分數），自動填體育榮譽分數（個人 10-8-5-3-2-1、團體 5-4-3-2-1，同名次同分）。自己寫的 .xlsx 產生器（不壓縮 zip，不用套件）：shared/awardMerge.ts、web/features/awardMerge/
- 2026-12-15【頒獎流程加田徑總錦標】使用者整理司儀稿時發現頒獎名單最後沒有總錦標：awardBatches 每個年級加一項「○年級 田徑總錦標」（id champion-年級），放在最後一個頒獎梯次的最後面（可手動指定梯次、拖曳排序）；內容直接用成績公告的 championBoard（使用者：同一份，不要重寫），該年級決賽全部公布才列冠亞季殿與積分。頒獎・司令台、頒獎名單、獎狀名單連結都看得到。另：12/19 程序表閉幕頒獎 15:50，系統賽程是 16:00；程序表已打成文字給使用者貼進司儀稿。E2E results.spec「第三批」不穩（同程式三次各在不同步驟失敗、第四次通過），待查
- 2026-12-16【司令台 今天流程】頒獎・司令台頁加「今天流程」卡片（道次介紹下面、司儀稿上面）：直接用那一天的賽程，當天標進行中、下一項，已過的變淡（shared/dayFlow.ts、ceremony/DayFlowCard.tsx）；正式站 12/19 閉幕頒獎改成 15:50–16:10（照程序表）；程序表的 15:40 親師大隊接力使用者說不用加。已部署。
- 2026-12-16【總錦標開關】使用者：老師提早知道總錦標就沒意義。管理者在「年級 → 總錦標」按「關起來（大會計算中）」，導師、沒登入的人只看到「大會計算中，閉幕典禮公布」（單項成績照常）；管理者、成績公布、頒獎・司令台照常看得到；閉幕時按「公布總錦標」（settings.championHidden，預設開著，由使用者決定什麼時候關）。已部署。
- 2026-12-17【同分平均分攤】使用者：田徑總錦標同名次要把佔掉的名次分數加起來平均分攤（三人並列第 1 → (5+3+2)/3 ≈ 3.33；三人並列第 2 → (3+2+1)/3 = 2），原本是每人都拿那個名次的全部分數。shared/competition.ts tiedPoints、formatPoints（顯示到小數第 2 位，計算不先進位）、samePoints（比總積分去掉浮點誤差）；awards、成績公告每列分數、總錦標、頒獎名單、匯出都改。獎牌每人照名次給。
- 2026-12-18【跳高跳遠計分 5-3-2-1】使用者發現 504 總錦標怪怪的：跳高、跳遠照學校規則取前 4 名用 5-3-2-1，系統卻用個人預設 7-5-4-3-2-1（後台「頒獎取 4 名」只管名單列幾名，不管計分）→ 504 多算 4 分（23→19），五、六年級每班都多算，六年級季軍、殿軍互換（611 升季軍、603 變殿軍）。積分規則加「適用項目」（ScoringRule.items，預設個人前四名 = 跳高、跳遠；ruleFor：單位指定 → 適用項目 → 團體／個人預設），積分規則設定頁可改；記錄表「取幾名」跟著變 4 名。
- 2026-12-18【成績登錄 未公布在上】使用者：很容易忘記哪些還沒公布 → 成績登錄的項目清單分兩段：「還沒公布 N 項」在上、「已公布 N 項」在下，段內照原本順序（features/results/RecordWorkspace.tsx）。
- 2026-12-28【獎狀套印 總錦標、大隊接力】使用者：系統的總錦標套印格式和學校舊檔不一樣。橫的冠亞季殿表改成一班一列（比賽項目／班級／成績／名次，第 1 列就是欄名），工作表「總錦標」寫「精神總錦標」（使用者：就是田徑總錦標）、成績寫總積分、名次寫冠軍～殿軍，該年級決賽全部公布才列；「大隊接力」同格式，一、二年級寫對列接力，名次寫第一名～。400 公尺接力冠亞季殿表保留（shared/awardMerge.ts）。
- 2026-12-28【獎狀套印 400 接力】使用者：400 接力也怪怪的。名單的工作表改名「400公尺接力」（照學校舊檔；原本這個名稱是橫的冠亞季殿表，Word 會選錯），冠亞季殿表拿掉；接力（400、大隊、對列）成績寫「1分04秒33」（mergeMark）；一位隊員一列、年級與分數欄保留。
- 2026-12-28【獎狀套印 分數改總錦標積分】使用者：獎狀的分數要用總錦標那一套，同名次照 12/17 的規則加總後平均分攤（跳高三人並列第 1 各 3.33）。拿掉 12/15 的體育榮譽分數（HONOR_POINTS），直接用頒獎名單算好的 points（shared/awardMerge.ts）。
- 2026-12-30【停用舊 Firebase】使用者告知 sportday-8d61c 已處理好（規則由使用者自己改）；資料備份在 backups/firebase-sportday-8d61c-20261127.json。
- 2026-12-02【統一排序】所有名單統一：比賽日 → 時間 → 年級 → 項目 → 女 → 男 → 預賽 → 決賽 → 組別 → 道次。
- 2026-12-18【升級 Workers Paid】12/18 讀取到 17:00 已 215 萬列（免費額度 43%），使用者升級付費版（每月 5 美元）。
- 2026-12-19【運動會當天 決賽道次】導師和非成績組看不到決賽道次 → 改用已公布的道次（ac789ed）；司令台道次介紹、項目詳細的道次加預賽成績（1cd8cd9）、大會紀錄和破／平紀錄標記（1c34d4e）。
- 2026-12-21【檢錄單 接力】大隊接力可依組別印，有棒子／號碼衣顏色（ce3e41a）；400 接力一組一列、依道次（87f92a2）。
- 2026-12-21【頒獎唱名卡】A4 切 4 張，每項已公布決賽一張（149db54）。
- 2026-12-21【頒獎・司令台】先選年級再列待頒項目，準備區改橫排（5e02931）；12/23 改成三個分頁：準備／點名／已頒，已頒的最新在上（f869df8）。
- 2026-12-21【用量卡片】額度改成 Workers Paid 每月額度（7a0cb06）。
- 2026-12-23【成績最新在上】成績公告、成績登錄的已公布清單都改成最新公布在上（5f9a99f）。
- 2026-12-30【用量 實測】12/19 當天讀 279 萬列、寫 7 千列；賽程 150 萬、名單 80 萬、抽籤 29 萬，成績只 8 萬。賽前估算表（75／150／400 台）和每小時看用量的待辦已從 TODO 拿掉，舊內容見 git（fead7dd 的 TODO.md）。
- 2026-12-30【收尾】正式成績 70 項完整備份；TODO.md 拿掉過期項目，改成後期工作 A～E。
- 2026-12-30【降低用量】賽程、名單、抽籤加版本檢查＋Worker 暫存：沒變就不重讀（12/19 這三項佔讀取 94%）；migration 0022 的 trigger 自動加名單、抽籤版本號；練習場複製筆數改用 COUNT（D1 的 changes 會含 trigger）；離線 E2E 改成固定日期（2435bd4，已部署）。
- 2026-12-30【列印核對】用正式資料核對自訂匯出，修 4 處：檢錄名單張數改成實際印的張數（原本寫 110，實際 224；a4Sheets.ts countSheets，和 PDF 逐筆比對一致）；大隊接力只用號碼衣或只用棒子顏色不再誤報「顏色還沒填」；成績記錄表改照比賽日 → 時間排（recordSheetsBySchedule，原本照年級）；檢錄名單的成績記錄表樣式照賽程標題的項目先後（先 100M 再 60M）。
- 2026-12-30【後台分類重整】場地、比賽日從前台設定搬到後台「系統」區的新頁「場地・比賽日」（/admin/venues），版本紀錄搬到後台「系統」頁（備份下面）；前台設定留連結；電腦版上方「管理場地」、左欄「管理」捷徑照舊。「今天該做什麼」首頁不做（使用者 11/29：有進度條就夠）。
- 2026-12-30【版面小改】電腦版頂部列：檢視身分改下拉、少用的工具（管理場地、自訂匯出、細流表、匯出入 JSON）收進「更多」（ui/MoreMenu.tsx）、工具按鈕統一白底；拿掉左下角身分說明框（聯絡窗口留著）；後台「成績公布・頒獎」改名「成績公布」、「頒獎・司令台」改名「頒獎台」；「老師看得到的名次」平常收成一行。
