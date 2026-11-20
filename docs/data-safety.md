# 資料保護與還原

目標：賽程資料不會因為「改錯、同時編輯、系統升級、電腦壞掉」而不見。

## 保護機制（自動）

| 層 | 保護什麼 | 在哪裡 | 保留多久 |
| --- | --- | --- | --- |
| 防覆蓋 | 兩台裝置同時編輯時，後存的那台不會蓋掉先存的 | Worker（`X-Base-Version` 檢查） | — |
| 版本紀錄 | 每次存檔的完整資料；被擋下的修改也另存 | D1 `project_snapshots` | 最近 100 筆；14 天內每小時 1 筆；更早的每天 1 筆；被擋下的修改 180 天 |
| D1 Time Travel | 整個資料庫任一時間點 | Cloudflare | 最多 30 天（依方案） |
| 部署前備份 | SQL + 每個專案 JSON | `backups/`，並複製到 `BACKUP_MIRROR_DIR`（OneDrive） | 永久（手動清理） |
| 部署前預演 | 資料庫改版先在正式資料的副本上跑過，筆數減少就停止部署 | `scripts/deploy.sh` | — |
| 部署後比對 | 部署前後每個專案的資料完全相同 | `scripts/deploy.sh` | — |
| 清除成績的封存 | 後台「設定 → 清除全部成績」清掉的成績與成績單照片，可以「復原上一次清除」（見 `docs/results.md`） | D1 `result_clears`、`result_clear_units`、`result_clear_photos` | 永久（重設練習場時清掉練習場的） |

### 防覆蓋怎麼運作
1. 裝置存檔時帶上「我最後看到的雲端版本」。
2. 雲端版本不同（其他裝置剛存過）→ 伺服器回 409，**不寫入**，並把這份修改另存成「沒有存入的修改」版本。
3. 裝置改顯示雲端最新資料，並提示到「設定 → 版本紀錄」查看。

離線時修改、重新連線後也一樣：雲端沒被改過就補傳；改過就另存，不覆蓋。

## 怎麼還原

依情況由簡單到完整：

### 1. 改錯了、被別人蓋掉了（最常用）
網頁「設定 → 版本紀錄」（管理者、已輸入密碼）→ 找到時間 →「還原」。
還原本身也是一次存檔，目前的資料仍會留在版本紀錄裡，可以再還原回來。也可以按「下載」存成 JSON。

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

### SQL 備份的用途
`backups/*.sql` 是整個資料庫的匯出，用在部署前預演與封存。
附件（base64 圖片）讓單一指令太長，**不能**直接用 `wrangler d1 execute` 匯回；要還原請用上面的 JSON 或 Time Travel。
需要讀取時用 Node 內建的 SQLite：
```bash
node -e "const {DatabaseSync}=require('node:sqlite');const db=new DatabaseSync(':memory:');db.exec(require('fs').readFileSync('backups/<檔名>.sql','utf8'));console.log(db.prepare('SELECT COUNT(*) n FROM events').get())"
```

## 升級時的規則
- 一律用 `bash scripts/deploy.sh` 部署（測試 → 備份 → 預演 → 部署 → 比對）。
- 會刪除資料的 migration 要明確設定 `ALLOW_DATA_LOSS=1` 才能部署，並先確認備份。
- 新增欄位時照 CLAUDE.md 的步驟改 `WRITE_SQL` 與 `readProject`，API 測試的「來回相同」會抓到漏掉的欄位。
