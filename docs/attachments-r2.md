# 道次表／選手名單附件（Cloudflare R2）

賽程的附件（道次表圖片、選手名單 PDF）存在 R2 bucket `sport-day-attachments`（wrangler.jsonc 的綁定 `ATTACHMENTS`），
賽程 JSON 裡只存 `{ name, type, key }`。以前的附件是 base64 的 `dataUrl`，直接放在 D1（一格最多 2 MB，每份版本紀錄又再引用一次），舊資料照常能看。

## 資料格式

| 欄位 | 說明 |
| --- | --- |
| `name` | 檔名（圖片拍照時是「拍照 HHMMSS.jpg」） |
| `type` | `image` 或 `pdf` |
| `key` | R2 的位置 `<專案>/<附件 id>`（新格式）。D1 欄位 `event_attachments.r2_key`（migrations/0017） |
| `dataUrl` | 舊格式：檔案內容（base64）。有 `key` 的附件沒有這個欄位 |

- 讀取網址用 key 裡的專案代碼組成（`/api/projects/<專案>/attachments/<附件 id>`），練習場或匯入到別的專案的資料，指的還是原本那一份檔案。
- 同一個附件 id 的內容不會改變（上傳不能覆蓋），讀取端長期快取；PWA 看過一次就存起來，操場沒網路也打得開。

## API（src/worker/attachments.ts）

| 方法與路徑 | 權限 | 說明 |
| --- | --- | --- |
| `GET /api/projects/:id/attachments/:attId` | 所有人（和讀賽程一樣） | 檔案內容；`Cache-Control: immutable` |
| `PUT /api/projects/:id/attachments/:attId?name=…` | 管理者 | 內容是檔案本身，≤ 10 MB；依內容判斷類型（JPEG、PNG、WebP、PDF），其他 415；已經存在 409 |
| `GET /api/attachments?minAgeDays=30` | 管理者 | R2 裡全部附件，標出 `referenced`、`orphan` |
| `POST /api/attachments/cleanup` | 管理者 | `{ confirm: '刪除沒有用到的附件', minAgeDays? }` 刪除 orphan |

前端（src/web/components/event/Attachments.tsx）：選檔案 → 圖片壓縮成 JPEG（長邊 1280）、PDF 原檔（≤ 8 MB）→ 上傳 → 把 `{ name, type, key }` 加進賽程，按「儲存」才寫進賽程。
離線或上傳失敗時顯示「附件沒有上傳」，附件不會加進賽程。

## 刪除與清理

從賽程移除附件時，R2 的檔案**不會馬上刪**：版本紀錄可能還引用它（還原後要看得到），也可能有裝置離線時加了附件還沒存檔。
不再需要的檔案由管理者定期清理：

```bash
bash scripts/backup.sh                       # 先備份（會下載全部附件）
bash scripts/r2-cleanup.sh                   # 只列出，不刪除（預設）
bash scripts/r2-cleanup.sh --apply           # 刪除
bash scripts/r2-cleanup.sh --min-age-days 60 # 只刪上傳超過 60 天的（預設 30）
```

「沒有被用到」= 所有專案（含練習場）的目前賽程、所有版本紀錄（含沒有存入的修改）都沒有引用，而且上傳超過 N 天。
版本紀錄依保留規則被清掉後，它引用的附件才會變成可以刪。

## 搬移舊的 base64 附件

```bash
bash scripts/migrate-attachments-r2.sh <專案>          # 只列出
bash scripts/migrate-attachments-r2.sh <專案> --apply  # 上傳到 R2、改成 key、存檔
```

透過一般的存檔 API（帶 `X-Base-Version`，不會蓋掉別人的修改）；每個檔案上傳後讀回比對，相同才換成 key。
搬移前的資料在「設定 → 版本紀錄」可以還原（舊的 base64 內容仍在 `snapshot_blobs`）。可以重複執行（附件 id 是內容雜湊）。

## 部署與備份

- `scripts/deploy.sh` 部署前執行 `scripts/r2-bucket.sh`：bucket 不存在就用 `wrangler r2 bucket create` 建立（可以重複執行）。
  需要帳號已啟用 R2，而且 API Token 有「Workers R2 Storage：Edit」權限。
- 本機開發與測試（`wrangler dev`）自動使用本機模擬的 R2，存在 `--persist-to` 的資料夾，不會碰到正式的 bucket。
- `scripts/backup.sh`（有 `ADMIN_TOKEN` 時）把全部附件下載到 `backups/attachments/<專案>/<附件 id>`，已經下載過的略過，`index.json` 記錄類型與檔名；也會複製到 `BACKUP_MIRROR_DIR`。
  D1 的 SQL 備份和 Time Travel 不包含 R2 的檔案。
- 從備份放回一個附件：`npx wrangler r2 object put sport-day-attachments/<專案>/<附件 id> --file backups/attachments/<專案>/<附件 id> --content-type <類型> --remote`（類型見 index.json）。
