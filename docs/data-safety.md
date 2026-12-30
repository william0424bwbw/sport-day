# 資料保護與還原

目標：賽程資料不會因為「改錯、同時編輯、系統升級、電腦壞掉」而不見。

## 保護機制（自動）

| 層 | 保護什麼 | 在哪裡 | 保留多久 |
| --- | --- | --- | --- |
| 防覆蓋 | 兩台裝置同時編輯時，後存的那台不會蓋掉先存的 | Worker（`X-Base-Version` 檢查） | — |
| 雲端資料檢查 | 賽程指到已刪除的比賽日、場地時，後台「賽前檢查清單」的「雲端資料完整」會列出來（只讀，不寫入） | D1 view `v_integrity_issues`；`GET /api/projects/:id/integrity`（管理者） | — |
| 版本紀錄 | 每次存檔的完整資料；被擋下的修改也另存 | D1 `project_snapshots` | 最近 100 筆；14 天內每小時 1 筆；更早的每天 1 筆；被擋下的修改 180 天；**有取名的（命名版本）永久保留** |
| 異動紀錄 | 誰（管理者／記錄組／某一組＋裝置名稱）、什麼時候、改了什麼：存檔的差異摘要（哪幾筆賽程、場地、比賽日、哪些欄位，最多 50 筆明細）、公布／取消公布成績與決賽道次、匯入／復原名單、儲存／復原抽籤、還原版本、清除／復原成績。只記摘要，不能用來還原（還原用版本紀錄） | D1 `change_log`（migration 0016）；網頁「設定 → 異動紀錄」；`GET /api/projects/:id/changes?before=&limit=`（管理者） | 每個專案最新約 500 筆（重設練習場不複製） |
| D1 Time Travel | 整個資料庫任一時間點 | Cloudflare | 最多 30 天（依方案） |
| 部署前備份 | SQL + 每個專案的賽程 JSON，以及名單、抽籤、成績 JSON（管理者讀的全名、含未公布成績） | `backups/`，並複製到 `BACKUP_MIRROR_DIR`（OneDrive） | 永久（手動清理） |
| 部署前預演 | 資料庫改版先在正式資料的副本上跑過，筆數減少就停止部署 | `scripts/deploy.sh` | — |
| 部署後比對 | 部署前後每個專案的賽程完全相同；名單、抽籤、成績的筆數、公布數與內容雜湊相同 | `scripts/deploy.sh` | — |
| 清除成績的封存 | 後台「設定 → 清除全部成績」清掉的成績與成績單照片，可以「復原上一次清除」（見 `docs/results.md`） | D1 `result_clears`、`result_clear_units`、`result_clear_photos` | 永久（重設練習場時清掉練習場的） |

### 異動紀錄怎麼記
- 管理者密碼大家共用，所以「誰」只分得出身分和裝置：每台裝置可以在「設定 → 異動紀錄」替自己取名（例如「體育組長的手機」，存在那台裝置的 localStorage，請求時帶 `X-Device-Name`，最多 30 字）；沒取名顯示「未命名裝置」。
- 存檔：Worker 和存檔前的雲端資料比對（和「只寫變動」用同一套比對），**有變動才**在同一個交易裡寫 1 列；沒變動的存檔不寫。還原版本時前端帶 `X-Restore-From`，紀錄寫「還原到版本〔名稱或時間〕」。
- 寫入額度：每次有變動的存檔多寫 1 列（`WITHOUT ROWID`、主鍵 `(project_id, id)`，沒有其他索引）；流水號是 50 的倍數時順便刪掉比最新 500 筆更舊的（約 50 列），平均每次存檔 ≈ 2 列。其他動作（公布成績等）各寫 1 列（不和原本的動作同一個交易，寫不進去不影響原本的動作）。

### 防覆蓋怎麼運作
1. 裝置存檔時帶上「我最後看到的雲端版本」。
2. 雲端版本不同（其他裝置剛存過）→ 伺服器回 409，**不寫入**，並把這份修改另存成「沒有存入的修改」版本。
3. 裝置改顯示雲端最新資料，並提示到「後台 → 系統 → 版本紀錄」查看。

離線時修改、重新連線後也一樣：雲端沒被改過就補傳；改過就另存，不覆蓋。

### 寫入檢查（擋下明顯錯誤的資料）
1. **Worker 的 Zod schema**（`src/shared/schema.ts`）：每個寫入 API 都先檢查（時間 00:00～24:00、結束不早於開始、檢錄提早 0～240 分鐘、賽程的比賽日與場地要存在、長度與筆數上限），不對就回 400 並寫出哪一項不對。平常都在這一關擋下。
2. **D1 觸發器**（migration 0014，最後一道防線）：Worker 程式有錯、漏檢查時，資料庫本身也拒絕明顯壞掉的列，整次存檔回復、舊資料不變，API 回 400（訊息開頭「資料庫檢查：」）。
   - `events`：開始／結束、實際開始／結束在 0～1440 分鐘；結束不早於開始；檢錄提早 0～240；比賽日要存在（空白不檢查）
   - `event_venues`：場地要存在
   - `command_slots`：開始／結束在 0～1440 分鐘
   - 場地、比賽日、賽程、司令台時段的編號不能是空白
   - 條件都比 Zod 寬（Zod 允許的資料一定過得了）；觸發器只讀不寫，**不佔 D1 每天寫入額度**。
   - 刪除比賽日／場地時不會檢查還有沒有賽程指著它（Zod 已擋；萬一有，用 `v_integrity_issues` 查）。
   - 存檔的寫入順序是場地 → 比賽日 → 司令台 → 賽程 → 賽程的場地，所以「要存在」的檢查不會擋下正常存檔；改 `WRITE_SQL` 順序時要保持父表先寫（`src/worker/triggers.test.ts` 會檢查）。

## 怎麼還原

依情況由簡單到完整：

### 1. 改錯了、被別人蓋掉了（最常用）
網頁「後台 → 系統 → 版本紀錄」（管理者、已輸入密碼）→ 找到時間 →「還原」。
還原本身也是一次存檔，目前的資料仍會留在版本紀錄裡，可以再還原回來。也可以按「下載」存成 JSON。

**命名版本**：覺得目前的賽程是對的（定稿、送印前），在「後台 → 系統 → 版本紀錄」按「存成正式版本」取名（例如「11/20 賽程定稿」）；自動存檔也可以事後按「命名」。有名字的版本永久保留、列在最上面，不會被自動清掉（migration 0012，`PUT /api/projects/:id/snapshots/:snapshotId { name }`）。

### 2. 用備份檔還原單一專案
```bash
bash scripts/import-json.sh backups/sport-day-<時間>-school-sports-115.json school-sports-115
```
或在網頁「匯入 JSON」選同一個檔案。

### 3. 整個資料庫回到某個時間點
```bash
bash scripts/restore-time.sh 2026-11-16T18:00:00+08:00
```
會先備份目前的資料，再要求輸入 `yes` 確認。

### 4. 用備份檔還原單一專案的名單／抽籤／成績
```bash
bash scripts/import-competition.sh school-sports-115 results backups/sport-day-<時間>-school-sports-115-results.json
```
第二個參數是 `roster`（名單）、`draws`（抽籤）或 `results`（成績）。見下一節「運動會當天出事怎麼救」。

### SQL 備份的用途
`backups/*.sql` 是整個資料庫的匯出，用在部署前預演與封存。
附件（base64 圖片）讓單一指令太長，**不能**直接用 `wrangler d1 execute` 匯回；要還原請用上面的 JSON 或 Time Travel。
需要讀取時用 Node 內建的 SQLite：
```bash
node -e "const {DatabaseSync}=require('node:sqlite');const db=new DatabaseSync(':memory:');db.exec(require('fs').readFileSync('backups/<檔名>.sql','utf8'));console.log(db.prepare('SELECT COUNT(*) n FROM events').get())"
```

## 備份檔
`bash scripts/backup.sh`（部署前會自動執行）每次產生，時間戳記相同：

| 檔案 | 內容 | 還原方式 |
| --- | --- | --- |
| `sport-day-<時間>.sql` | 整個資料庫（含成績單照片） | 預演、封存；不能直接匯回 |
| `sport-day-<時間>-<專案>.json` | 賽程 | `import-json.sh` 或網頁「匯入」 |
| `sport-day-<時間>-<專案>-roster.json` | 選手名單（全名） | `import-competition.sh <專案> roster` |
| `sport-day-<時間>-<專案>-draws.json` | 抽籤結果 | `import-competition.sh <專案> draws` |
| `sport-day-<時間>-<專案>-results.json` | 成績（含未公布）、照片清單（不含圖片） | `import-competition.sh <專案> results` |
| `sport-day-<時間>-<專案>-photos/` | 成績單照片（`BACKUP_PHOTOS=1` 才下載） | 手動重新上傳（見下方） |

- 名單、抽籤、成績要用 `.env` 的 `ADMIN_TOKEN` 讀（沒設定時只警告、不匯出；設定了但不對會停止）。
- **備份檔含學生姓名**：`backups/` 列在 `.gitignore`，不進版控；`BACKUP_MIRROR_DIR` 也要是只有自己能看的資料夾。
- 和 SQL 備份的筆數不同時只警告（運動會當天成績一直在寫，兩次讀取之間有變動是正常的）。

### 網頁上的一鍵備份（11/29）
後台「賽前準備 → 一鍵備份」（只有管理者）：按「立刻備份」會把賽程（含設定）、名單、抽籤、成績存一個 JSON 到 R2（`backup~/<專案>/<時間>.json`，每個專案留最近 60 份），同時下載到這台裝置；抽籤「清空這個年級／清空全部年級」、一鍵抽籤會換掉組道時也會自動先備份。只寫 R2、不寫 D1。附件清理（`r2-cleanup.sh`）會跳過 `backup~/`。
還原不做成按鈕：檔案裡的 `roster`、`draws`、`results` 和 API 回傳的格式一樣，拆出來用 `import-competition.sh` 匯回；`project` 用 `import-json.sh`。程式：`src/worker/fullBackup.ts`。

## 運動會當天出事怎麼救

先判斷是「資料錯了」還是「程式壞了」，再挑影響最小的方法。**任何還原前都先跑一次 `bash scripts/backup.sh`**（下面的腳本會自動做）。

### 資料錯了

| 狀況 | 先試 | 再不行 |
| --- | --- | --- |
| 賽程改錯、被蓋掉 | 網頁「後台 → 系統 → 版本紀錄」還原 | `bash scripts/import-json.sh <賽程.json> <專案>` |
| 名單匯錯班級 | 網頁名單頁「復原上一次匯入」（只能復原最近一次） | `bash scripts/import-competition.sh <專案> roster <roster.json>` |
| 抽籤存錯 | 網頁抽籤頁「復原上一次儲存」（只能復原最近一次） | `bash scripts/import-competition.sh <專案> draws <draws.json>` |
| 某一項成績打錯 | 記錄組／管理者直接在成績頁改（已公布的只有管理者能改） | `bash scripts/import-competition.sh <專案> results <results.json>` |
| 誤按「清除全部成績」 | 「設定 → 清除全部成績 → 復原上一次清除」（含照片，見 `docs/results.md`） | `import-competition.sh … results`（照片要另外處理） |
| 很多東西一起壞、不知道從哪裡壞 | `bash scripts/restore-time.sh <出事前的時間>`（整個資料庫回到那個時間，之後所有人的修改都會不見） | — |

`import-competition.sh` 的行為：
1. 檢查備份檔格式；檔名不是這個專案、這種資料時警告。
2. 自動執行 `backup.sh`，把目前狀態存起來（還原錯了可以用這份再還原回來，腳本最後會印出指令）。
3. 先列出會改什麼（不寫入），**要輸入專案代碼**才會寫入；只寫入和備份不同的部分（省 D1 寫入額度）。
4. 寫入後重新讀取，和備份比對。

各種資料的細節與限制：
- **名單**：依班級整份取代（`PUT /roster`）。目前有、備份裡沒有的班級會被清空。之後網頁的「復原上一次匯入」會復原這次還原。
- **抽籤**：依年級整份取代（`PUT /draws`），只寫有差異的年級。
- **成績**：逐單位 `PUT /results/:unitId`（成績列、晉級人數、規則），再依備份的狀態公布或取消公布。
  - 公布時間會變成還原的時間（API 不能指定公布時間）。
  - 目前有、備份裡沒有的單位：API 不能刪除單位，所以改成「清空成績、改回未公布」。
  - 每次改動的舊內容仍會記進 `result_log`。
  - **照片不會還原也不會刪除**：API 上傳照片會產生新的 id。照片原檔在 SQL 備份的 `result_photos` 表（`BACKUP_PHOTOS=1` 時也會存成 `-photos/` 資料夾裡的圖檔，檔名是 `<單位>__<照片id>.<副檔名>`），需要時在成績頁手動重新上傳；整批照片不見時，優先用「復原上一次清除」或 `restore-time.sh`。
- `restore-time.sh` 備份失敗會停止；緊急時（例如 D1 讀取也出問題）可以 `FORCE=1 bash scripts/restore-time.sh <時間>` 跳過備份，**此時「還原前」的資料沒有新的備份**，腳本會印出現在的時間，之後只能再用 Time Travel 回到那個時間。

### 程式壞了（剛部署的新版有問題）
資料沒問題、只是新版程式有錯時，把 Worker 回滾到上一版（前端 `dist/` 也一起回到那一版）：
```bash
set -a; . ./.env; set +a          # 讀 .env 的 Cloudflare token
npx wrangler deployments list     # 找到出問題前的版本（Version ID）
npx wrangler rollback <版本ID> -m "運動會當天回滾：原因"
```
- 不帶版本 ID 時回到上一個版本；指令會要求確認。
- **D1 migration 不會跟著回滾**：資料庫的欄位、資料表維持新版。我們的 migration 大多只「新增」欄位或資料表，舊版程式通常還能用；但若新版 migration 改了舊程式依賴的結構，回滾後的舊版可能出錯，這時只能修好程式再部署，或用 `restore-time.sh` 把整個資料庫回到部署前（**部署後所有人的修改都會不見**）。
- 回滾不會改資料；回滾前後都可以用 `bash scripts/backup.sh` 留底。
- 已開著網頁的裝置要重新整理（PWA 會在下次載入時換成回滾後的前端）。
- 回滾只是暫時處理：修好程式後照常 `bash scripts/deploy.sh`；不修好就再部署，會把有問題的版本再部署上去。

## 升級時的規則
- 一律用 `bash scripts/deploy.sh` 部署（測試 → 備份 → 預演 → 部署 → 比對）。
- 會刪除資料的 migration 要明確設定 `ALLOW_DATA_LOSS=1` 才能部署，並先確認備份。
- 新增欄位時照 CLAUDE.md 的步驟改 `WRITE_SQL` 與 `readProject`，API 測試的「來回相同」會抓到漏掉的欄位。
