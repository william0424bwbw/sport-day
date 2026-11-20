# 成績登錄（M5 ③）設計

大會成績以**手寫＋蓋章的紙本**為正式依據。系統負責：印成績記錄表 → 紀錄組照紙本輸入、拍照上傳 → 自動排名、預賽晉級 → 管理者公布 → 成績公告、總錦標、頒獎名單。

## 名詞

- **比賽單位（unit）**：一個年級＋項目＋性別＋輪次。id：`{年級}-{項目}-{性別}-{輪次}`，例 `6-60M-男-heat`、`5-壘球擲遠-女-final`、`3-大隊接力-全-final`。
  - 項目：`ITEM_NAMES`（shared/roster.ts）＋ `大隊接力`。
  - 性別：`男`、`女`；大隊接力是 `全`。
  - 輪次：`heat`（預賽）、`final`（決賽）。賽程裡有這個年級、這個項目的「預賽」賽程時才有 heat；田賽只有 final。
- **一列（row）**：個人項目一位選手（key = 名單 id，例 `601-60M-男-1`）；接力、大隊接力一班（key = `{班級}-{項目}-{性別}`，例 `601-4×100接力-女`）。

## 資料（migration 0009_results.sql）

```sql
result_units  (project_id, unit_id, status 'draft'|'published', rule_id TEXT NULL, qualify_n INTEGER NULL,
               rows TEXT JSON, updated_at, updated_by 'record'|'admin', published_at NULL, PK(project_id, unit_id))
result_log    (id AUTOINCREMENT, project_id, unit_id, at, by, previous TEXT JSON)   -- 每次寫入前的舊內容，不讓資料無聲消失
result_photos (project_id, id TEXT, unit_id, mime, data BLOB, size, created_at, PK(project_id, id))
project_secrets (project_id, name, value, updated_at, PK(project_id, name))       -- 紀錄組密碼的雜湊（不放 settings，settings 所有人都讀得到）
```

`rows` 的每一列（shared/results.ts 的 `ResultRow`）：

```ts
{ key: string; classCode: string; heat: number | null; lane: number | null;
  mark: string;                       // 照紙本輸入的成績原字，空字串 = 還沒有
  status: '' | 'DNS' | 'DNF' | 'DQ';  // 棄權、未跑完、犯規
  place: number | null }              // 手動指定名次（同分時由管理者決定）；null = 依成績自動
```

## 權限

- **管理者**：`Authorization: Bearer <ADMIN_TOKEN>`（現有）。
- **紀錄組**：`X-Record-Password: <密碼>`。管理者在後台「設定」設定（可換、可停用）。伺服器存 SHA-256(`{projectId}:{密碼}`) 的 hex 在 `project_secrets`（name = `record_password`），比對用固定時間比較。
- 紀錄組**只能寫成績和照片**；已公布的單位只有管理者能改（改了留 log）。
- 紀錄組讀名單時拿全名（和管理者一樣，不遮名），但讀不到匯入紀錄。

## API

| 方法 | 路徑 | 權限 | 說明 |
|---|---|---|---|
| GET | `/api/projects/:id/record-password` | 管理者 | `{ set: boolean, updatedAt: number \| null }` |
| PUT | `/api/projects/:id/record-password` | 管理者 | `{ password: string(4–64) \| null }`，null = 停用 |
| GET | `/api/projects/:id/record-check` | — | 帶 `X-Record-Password`，對 → 200 `{ ok: true }`，錯 → 401 |
| GET | `/api/projects/:id/results` | 所有人 | `{ units: ResultUnit[] }`；一般人只拿到 published；紀錄組、管理者拿到全部 |
| PUT | `/api/projects/:id/results/:unitId` | 紀錄組／管理者 | `{ rows: ResultRow[], qualifyN?: number \| null, ruleId?: string \| null }`；已公布且不是管理者 → 403 `published` |
| POST | `/api/projects/:id/results/:unitId/publish` | 管理者 | `{ published: boolean }` |
| POST | `/api/projects/:id/results/:unitId/photos` | 紀錄組／管理者 | 原始圖片 body（image/jpeg、png、webp，≤ 1.5 MB）→ `{ id }` |
| GET | `/api/projects/:id/photos/:photoId` | 公布後所有人；之前紀錄組／管理者 | 圖片 |
| DELETE | `/api/projects/:id/photos/:photoId` | 紀錄組（未公布）／管理者 | |

`ResultUnit`：`{ id, status, ruleId, qualifyN, rows, photos: { id, size, createdAt }[], updatedAt, updatedBy, publishedAt }`

## 計算（shared/results.ts，純函式）

- 徑賽（60M、100M、4×100接力、大隊接力）時間越少越好；田賽距離／高度越大越好。
- 成績寫法：徑賽 `8.53`、`8"53`、`1:05.3`（分:秒）；田賽公尺 `3.45`。
- 排名：同成績同名次（1、2、2、4）並標「同分」；有 status 的不排名；`place` 有填的以手填為準。
- 預賽晉級：全部小組合併，取成績最好的 N 名（`qualifyN`，預設 6）；第 N 名同分時全部標黃，由管理者手動指定名次決定。
- 決賽名單：預賽單位的晉級者；沒有預賽的直接用報名名單。列的順序依抽籤組道。
- 計分規則：單位的 `ruleId`；沒設定時個人項目 `individual6`、團體（接力、大隊接力）`team4`。名次數 = 規則的分數個數（頒獎名單也取這麼多名）。

## 畫面

- 後台 `/admin`（`src/web/features/admin/`）：管理者看全部區塊（班級、選手名單、抽籤分組、成績登錄、成績公布・頒獎、表格列印・匯出、設定）；紀錄組密碼只看「成績登錄」。舊網址 `/record?unit=…` 會轉到 `/admin/record?unit=…`。
- 後台「成績登錄」（`/admin/record`）：紀錄組輸入密碼一次後記在這台裝置。選年級 → 單位清單（未登錄／輸入中／已公布）→ 照道次表輸入成績（Enter 跳下一格、可整欄貼上）→ 自動排名 → 拍照上傳蓋章紙本 → 儲存。
- 後台「成績公布・頒獎」（管理者）：看各單位狀態與照片、按「公布」、改頒獎梯次、印成績記錄表與頒獎名單；紀錄組密碼在後台「設定」。
- 之後（③b、④）：成績記錄表列印、頒獎名單、成績公告、總錦標。

## 清除全部成績（migration 0011_result_clears.sql、worker/resultClear.ts）

預演結束、正式運動會前，管理者在後台「設定」最下面的「清除全部成績」把成績清空（練習場裡也可以用，只影響練習場）。

- 只清 `result_units`、`result_photos`；選手名單、抽籤、賽程、設定、地圖都不動；`result_log`（修改紀錄）保留。
- 要在頁面上輸入「清除全部成績」才能按最後的紅色按鈕；API 也要帶同樣的確認文字。紀錄組密碼不能用。
- 清除前整份搬到封存表（同一個 `db.batch` 交易，封存和刪除不會只做一半）：

```sql
result_clears       (id AUTOINCREMENT, project_id, kind 'clear'|'undo', created_at, unit_count, photo_count, restored_at NULL)
result_clear_units  (clear_id, project_id, 和 result_units 相同的欄位, PK(clear_id, unit_id))
result_clear_photos (clear_id, project_id, 和 result_photos 相同的欄位, PK(clear_id, id))
```

- **復原**：放回最近一次還沒復原的封存（公布狀態、公布時間照舊），標記 `restored_at`；封存內容留著當紀錄。
  清除後才登錄、而且和封存裡**同一個項目**的成績（含那些項目的照片）會被蓋掉，所以先另外封存成一筆 `kind = undo`，再按一次「復原」就能拿回來；其他項目的新成績不動。
- 重設練習場時，練習場的封存也一起清掉（和練習場的成績一樣）。

| 方法 | 路徑 | 權限 | 說明 |
|---|---|---|---|
| GET | `/api/projects/:id/results/clear` | 管理者 | `{ units, published, withMarks, photos, lastClear: { id, kind, createdAt, unitCount, photoCount, restoredAt } \| null }`；lastClear = 可以復原的那一筆，都復原過了就是最近一筆 |
| POST | `/api/projects/:id/results/clear` | 管理者 | `{ confirm: '清除全部成績' }`（不對 → 400）→ `{ clearId, units, photos }`；沒有東西可以清 → `clearId: null`、不新增封存 |
| POST | `/api/projects/:id/results/clear/undo` | 管理者 | → `{ restoredId, units, photos, setAside: { id, units, photos } \| null }`；沒有可以復原的 → 404 |
