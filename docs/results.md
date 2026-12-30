# 成績登錄（M5 ③）設計

大會成績以**手寫＋蓋章的紙本**為正式依據。系統負責：印成績記錄表 → 記錄組照紙本輸入、拍照上傳 → 自動排名、預賽晉級 → 管理者公布 → 成績公告、總錦標、頒獎名單。

## 名詞

- **比賽單位（unit）**：一個年級＋項目＋性別＋輪次。id：`{年級}-{項目}-{性別}-{輪次}`，例 `6-60M-男-heat`、`5-壘球擲遠-女-final`、`3-大隊接力-全-final`。
  - 項目：`ITEM_NAMES`（shared/roster.ts）＋ `大隊接力`。
  - 性別：`男`、`女`；大隊接力是 `全`。
  - 輪次：`heat`（預賽）、`final`（決賽）。賽程裡有這個年級、這個項目的「預賽」賽程時才有 heat；田賽只有 final。
- **一列（row）**：個人項目一位選手（key = 名單 id，例 `601-60M-男-1`）；接力、大隊接力一班（key = `{班級}-{項目}-{性別}`，例 `601-4×100接力-女`）。

## 資料（migration 0009_results.sql）

```sql
result_units  (project_id, unit_id, status 'draft'|'published', rule_id TEXT NULL, qualify_n INTEGER NULL,
               rows TEXT JSON, updated_at, updated_by 'record'|'admin', published_at NULL,
               lanes_published_at NULL,   -- 0013：決賽道次公布的時間（見「決賽抽籤與公布道次」）
               PK(project_id, unit_id))
result_log    (id AUTOINCREMENT, project_id, unit_id, at, by, previous TEXT JSON)   -- 每次寫入前的舊內容，不讓資料無聲消失
result_photos (project_id, id TEXT, unit_id, mime, data BLOB, size, created_at, PK(project_id, id))
project_secrets (project_id, name, value, updated_at, PK(project_id, name))       -- 記錄組密碼的雜湊（不放 settings，settings 所有人都讀得到）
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
- **記錄組**：`X-Record-Password: <密碼>`。管理者在後台「設定」設定（可換、可停用）。伺服器存 SHA-256(`{projectId}:{密碼}`) 的 hex 在 `project_secrets`（name = `record_password`），比對用固定時間比較。
- 記錄組**只能寫成績和照片**；已公布的單位只有管理者能改（改了留 log）。
- 記錄組讀名單時拿全名（和管理者一樣，不遮名），但讀不到匯入紀錄。

## API

| 方法 | 路徑 | 權限 | 說明 |
|---|---|---|---|
| GET | `/api/projects/:id/record-password` | 管理者 | `{ set: boolean, updatedAt: number \| null }` |
| PUT | `/api/projects/:id/record-password` | 管理者 | `{ password: string(4–64) \| null }`，null = 停用 |
| GET | `/api/projects/:id/record-check` | — | 帶 `X-Record-Password`，對 → 200 `{ ok: true }`，錯 → 401 |
| GET | `/api/projects/:id/results` | 所有人 | `{ units: ResultUnit[], finalLanes }`；一般人只拿到 published；記錄組、管理者拿到全部。`finalLanes`（所有人都一樣）：預賽已公布、決賽還是草稿、**管理者按了「公布決賽道次」**的決賽組道 `{ [決賽單位]: { key, heat, lane }[] }`，只有 key、組、道（年級賽程的「本班晉級決賽」用，shared/finalAdvance.ts） |
| PUT | `/api/projects/:id/results/:unitId` | 記錄組／管理者 | `{ rows: ResultRow[], qualifyN?: number \| null, ruleId?: string \| null }`；標頭 `X-Base-Version`（見下面「存檔版本檢查」）；版本不同 → 409 `{ error: 'conflict', unit: ResultUnit \| null }`（不寫入）；已公布且不是管理者 → 403 `published`；版本格式不對 → 400 |
| POST | `/api/projects/:id/results/:unitId/publish` | 管理者 | `{ published: boolean }` |
| POST | `/api/projects/:id/results/:unitId/lanes` | 管理者 | 公布／取消公布決賽道次 `{ published: boolean }` → `{ unit }`；不是決賽 → 400 `not_final`；還沒有這個單位 → 404 |
| POST | `/api/projects/:id/results/:unitId/photos` | 記錄組／管理者 | 原始圖片 body（image/jpeg、png、webp，≤ 1.5 MB）→ `{ id, unitUpdatedAt }`（還沒有這個單位時會建立空的單位；unitUpdatedAt 是它的版本，存成績時帶這個） |
| GET | `/api/projects/:id/photos/:photoId` | 公布後所有人；之前記錄組／管理者 | 圖片 |
| DELETE | `/api/projects/:id/photos/:photoId` | 記錄組（未公布）／管理者 | |

`ResultUnit`：`{ id, status, ruleId, qualifyN, rows, photos: { id, size, createdAt }[], updatedAt, updatedBy, publishedAt, lanesPublishedAt }`

### 存檔版本檢查（N3，worker/results.ts 的 writeUnit）

兩位記錄組同時打開同一個單位（例 `6-60M-男-heat` 含全部預賽組）時，後存的人不能無聲蓋掉先存的人。

- PUT 帶 `X-Base-Version`：這台裝置開始輸入時看到的單位 `updatedAt`；雲端還沒有這個單位時帶 `none`。
- 雲端版本不同（或帶了數字但雲端沒有這個單位、帶 `none` 但雲端已經有）→ 409 `{ error: 'conflict', unit }`，`unit` 是雲端目前的內容（沒有 = null），**不寫入、不寫 log**。
- 不帶標頭（舊版前端、腳本）→ 不檢查版本，維持原本行為。
- 版本檢查與「已公布只有管理者能改」都寫在同一個 upsert 的條件裡（`ON CONFLICT DO UPDATE ... WHERE updated_at = ? AND (status = 'draft' OR by = 'admin')`），再看 `meta.changes`；不會發生「剛檢查完、別人就存檔／公布」的空檔。result_log 也用同樣的條件，沒寫進去就不留 log。
- 新的 `updatedAt` 一定比舊的大（`MAX(現在, 舊版本 + 1)`），同一毫秒存兩次也分得出版本。公布／取消公布、照片增刪不改 `updatedAt`。
- 前端（UnitEditor）收到 409 時顯示「其他人剛存過這個項目，請按「重新載入」看最新內容，再把你的修改補上」，可以選：
  - **重新載入**：放棄這台的輸入，換成雲端的內容。
  - **保留我的輸入，合併**（shared/results.ts 的 `mergeResultRows`）：雲端那份為底；這台有輸入（成績、狀態、名次）而雲端是空的列用這台的；兩邊都有而且不同時用這台的、標黃色讓人確認。沒有不同的列就直接再存一次（帶新版本），有的話確認後再按「儲存」。

### 草稿（這台裝置）

輸入中的成績每次變更就存到 localStorage（`sport-day:v1:resultDraft:{專案}:{單位}`，含開始輸入時的版本與時間）。重新打開這個單位時，如果有和雲端不一樣的未存草稿，顯示「上次有未儲存的輸入（時間），要接續嗎？」→ 接續／捨棄。接續後存檔仍帶草稿當時的版本（雲端已經被改過就走上面的衝突流程）。存檔成功、或改回和雲端一樣時清掉草稿。

### 預賽更正後的決賽名單（N4）

決賽單位存過之後，預賽成績更正（晉級者換人）不會自動改決賽名單。shared/results.ts：

- `finalRosterDiff(item, 預賽單位, 決賽列)` → `{ added, removable, keptWithResults }`（一致 = null）：新晉級者、不再晉級且沒有決賽成績的人、不再晉級但已經有決賽成績的人。預賽最後一個名額同分、還沒決定的人不算。
- `updateFinalRoster`：保留原本的列（已排組道、已輸入成績都不動），移除 `removable`，新晉級者加在最後（組道空白）；`keptWithResults` 不刪，表格標「不再晉級」由管理者決定。
- 決賽編輯畫面不一致時顯示紅色提醒與「更新決賽名單（保留已排道次與已輸入成績）」按鈕（更新後要再按「儲存」）。
- 成績記錄表列印（單一項目、整個年級、競賽表格匯出）前用 `staleFinalNotice` 顯示提醒。

### 決賽抽籤與公布道次（migration 0013、shared/finalDraw.ts）

流程：星期五預賽跑完 → 記錄組登錄成績 → 管理者公布預賽 → 組長（管理者）在決賽的成績登錄畫面按「決賽抽籤」→ 確認後按「公布決賽道次」→ 導師才看到組道。

- 決賽編輯畫面（UnitEditor，管理者、有預賽的徑賽決賽）有「決賽道次」區塊（`final-lanes-panel`）：
  - **決賽抽籤**／**重抽**（`final-draw`）：`drawFinalLanes` 把決賽名單洗亂後分組、分道，和抽籤分組的「電腦抽」共用 `heatLaneSlots`（每組道數 = 設定的 `drawLanes`；人數超過就分多組、平均分、前面的組多一人；只有一組時不寫組）。只改畫面（還沒儲存），可重抽，也可以在表格的「組-道」直接改。
  - 不能抽（`finalDrawBlocked`）：決賽成績已公布、已經有任何決賽成績或狀態（避免打亂比完的紀錄；要改道次直接改表格）、還沒有決賽名單。預賽改過、名單不一致時先換成目前的晉級者再抽；預賽最後名額同分還沒決定時先提醒。
  - **公布決賽道次**（`final-lanes-publish`）：先檢查沒有道次、同組同道（`finalLaneIssues`，有的話提醒），還沒儲存就先儲存，再 `POST /lanes { published: true }`。
  - **取消公布道次**（`final-lanes-unpublish`）：導師改回看不到組道；排好的道次留著。
- **抽籤展示（投影用）**：`/admin/draw-show?unit=<決賽單位>`（features/results/FinalDrawShow.tsx；決賽編輯畫面的「抽籤展示（投影用）」進入，限管理者）。深色舞台、大字（最小 24px），全校老師集會投影或螢幕錄影用：
  - 「開始抽籤」→ 結果先用 `finalDrawShow`（= `drawFinalLanes`，可注入亂數）決定好並**馬上存成草稿道次**，動畫只是呈現；依名單順序（預賽名次）一位一位揭曉：數字滾動約 1.2 秒停在抽到的組道、跑道格亮起。「下一位」手動、「自動播放」、「全部揭曉」。最後顯示完整決賽道次表。
  - 「重抽」要確認；「公布決賽道次」／「取消公布道次」同上。道次已公布時開始抽籤會先取消公布。
  - 姓名一律遮名（`maskName`），班級完整；接力寫「代表隊」。「全螢幕」用 requestFullscreen（不支援就忽略）。prefers-reduced-motion 時不滾動，改成淡入。
- 公開規則（`publicFinalLanes`）：決賽草稿的組道只有在「預賽已公布」**而且**「道次已公布（`lanes_published_at` 不是 NULL）」時才放進 `finalLanes`。之前導師只看到晉級名單（由已公布的預賽算出），道次待抽籤。決賽成績公布後整個單位公開，道次一起公開。
- 道次已公布後再改道次並儲存，導師看到的會跟著更新（推送不標 draft）；道次還沒公布時的儲存只通知記錄組、管理者。
- 公布／取消公布道次：只改這個單位的 `lanes_published_at`（成績、`updatedAt` 不變，不會讓別人存檔衝突），舊內容存進 result_log。D1 寫入約 3 列（result_units 1 列 + result_log 1 列與索引）；已經是這個狀態就不寫入。預賽已公布時推送一般人也要更新。
- 檢錄名單、成績記錄表等列印用完整的單位（管理者、記錄組讀得到草稿），不受公開規則影響。
- 清除全部成績的封存（result_clear_units）也有這個欄位；備份還原（scripts/lib/import-competition.mjs）會照備份把道次公布狀態改回來。

### 決賽依預賽名次排道（settings.finalLaneRule、shared/laneRule.ts）

預賽只抽籤；決賽的排道方式在「決賽道次」區塊上方切換（存在 `settings.finalLaneRule = { mode: 'rank' | 'draw', order: number[] }`，所有決賽共用）：

- **依預賽名次排道**（`rank`，預設）：`order` = 第 1 名、第 2 名…排第幾道，預設 `[3, 4, 2, 5, 6, 1]`（學校競賽規則「1—6 名跑道序：3-4-2-5-6-1」）。
  - 還沒存過的決賽名單（由預賽晉級者產生）打開時就自動排好（`rankFinalLanes`），畫面標「已依預賽名次自動排好道次」；按「依預賽名次排道」／「重新依預賽名次排道」（`final-rank-lanes`）重排（換掉手動改的道次前要確認）。
  - 預賽同名次：依決賽名單原本的順序（報名順序）排，區塊裡列出同名次的人（`final-rank-ties`）請管理者確認。人數比規則的名次多：平均分成幾組（前面的組多一人），第 1 組是名次最前面的，每組依規則排道。
  - 不能排（`rankLanesBlocked`）：決賽已公布、已經有決賽成績、還沒有決賽名單、預賽沒有成績。
  - 規則在區塊裡「修改排道規則」改：一行一個「第 N 名 → 第 _ 道」，每一道只能用一次、道次 1～12（`laneOrderError`；伺服器的 settings schema 也檢查）。存了以後還沒存過的決賽會照新規則重排，已存過的按「重新依預賽名次排道」。
  - 抽籤展示、「決賽抽籤」按鈕只在「抽籤」模式出現；兩種方式排好後都一樣要按「公布決賽道次」導師才看得到。
- **抽籤**（`draw`）：上一節的決賽抽籤與抽籤展示。

### 老師看到的名次（settings.resultsPublicPlaces、shared/publicResults.ts）

後台「成績公布・頒獎」最上面設定「老師查成績看到前幾名」（3／4／5／6／8／10／全部；沒設定 = 前 6 名；存 `resultsPublicPlaces: number | 'all'`）。

- `GET /results` 對一般人（不是管理者、記錄組）先用 `capPublicUnits` 處理已公布的單位，**伺服器端就拿掉**，不是只在畫面上藏：
  - 決賽：第 1～N 名完整；N 名以後但還在積分名次或頒獎名單名次內的只留名次（成績、狀態清空，存成手動名次，前端算出來的名次一樣），總錦標、本班得獎才算得對；其他人成績、狀態、名次都清空（組道、班級留著，年級賽程的「本班晉級決賽」要用）。
  - 預賽：晉級的人（含最後名額同分的）一定完整（決賽名單、本班晉級要用）；沒晉級的只留前 N 名。
  - 回應多 `publicPlaces`（一般人 = N，全部或管理者、記錄組 = null）；成績公告（`boardTable` 的 `publicPlaces`）只列到第 N 名，寫「每個項目只公布前 N 名」。
- 不影響：管理者、記錄組讀到的完整成績、頒獎名單、獎狀名單連結（`readAwardList` 讀完整的已公布成績）、積分。蓋章紙本照片是原始成績單，照樣公開。

## 計算（shared/results.ts，純函式）

- 徑賽（60M、100M、4×100接力、大隊接力）時間越少越好；田賽距離／高度越大越好。
- 成績寫法：徑賽 `8.53`、`8"53`、`1:05.3`（分:秒）；田賽公尺 `3.45`。
- 排名：同成績同名次（1、2、2、4）並標「同分」；有 status 的不排名；`place` 有填的以手填為準。預賽、決賽、田賽都一樣只填成績就自動排名次；田賽同分要由裁判判定時才勾「手動指定名次」填名次（以前田賽是直接填名次，已有手填名次的單位打開時自動是手動模式）。
- 預賽晉級：全部小組合併，取成績最好的 N 名（`qualifyN`，預設 6）；第 N 名同分時全部標黃，由管理者手動指定名次決定。
- 決賽名單：預賽單位的晉級者；沒有預賽的直接用報名名單。列的順序依抽籤組道。
- 計分規則：單位的 `ruleId`；沒設定時個人項目 `individual6`、團體（接力、大隊接力）`team4`。名次數 = 規則的分數個數。
- 頒獎名單（和成績公告前面列的名次）取前幾名：`settings.awardPlaces = { all?, byRule?: { 規則 id: N }, byItem?: { 項目: N } }`（後台「設定 → 頒獎名單取前幾名」），優先順序 項目 → 積分規則 → 全部 → 單位積分規則的名次數（沒設定 = 跟以前一樣）。見 shared/competition.ts 的 `awardPlacesFor`、shared/results.ts 的 `awardPlacesOfUnit`。只影響列幾名，積分不變；超過積分名次的人得 0 分（頒獎名單、CSV 的得分欄顯示「—」）。名單不標「上台」。

## 畫面

- 後台 `/admin`（`src/web/features/admin/`）：管理者看全部區塊（班級、選手名單、抽籤分組、成績登錄、成績公布・頒獎、表格列印・匯出、設定）；記錄組密碼只看「成績登錄」。舊網址 `/record?unit=…` 會轉到 `/admin/record?unit=…`。
- 後台「成績登錄」（`/admin/record`）：記錄組輸入密碼一次後記在這台裝置。選年級 → 單位清單（未登錄／輸入中／已公布）→ 照道次表輸入成績（Enter 跳下一格、可整欄貼上）→ 自動排名 → 拍照上傳蓋章紙本 → 儲存。
- 後台「成績公布・頒獎」（管理者）：看各單位狀態與照片、按「公布」、改頒獎梯次、印成績記錄表與頒獎名單；記錄組密碼在後台「設定」。
- 之後（③b、④）：成績記錄表列印、頒獎名單、成績公告、總錦標。

### 列印前檢查（shared/printChecks.ts、web/features/results/PrintGuide.tsx）
自訂匯出的成績記錄表、檢錄名單上方：「怎麼排」寫一張放什麼、順序（規則改了這裡一起改）；「列印前檢查」看勾選的比賽單位，
提醒還不能印的決賽、沒有對到賽程、沒有選手、還沒抽籤、大隊接力／對列接力顏色沒填，「去改」跳到抽籤分組（?grade=N）或成績登錄。只提醒，不擋列印。
大隊接力的顏色：棒子、號碼衣，這個年級有人填的那一種才要每班都填。成績記錄表的順序同檢錄名單（recordSheetsBySchedule）。

## 清除全部成績（migration 0011_result_clears.sql、worker/resultClear.ts）

預演結束、正式運動會前，管理者在後台「設定」最下面的「清除全部成績」把成績清空（練習場裡也可以用，只影響練習場）。

- 只清 `result_units`、`result_photos`；選手名單、抽籤、賽程、設定、地圖都不動；`result_log`（修改紀錄）保留。
- 要在頁面上輸入「清除全部成績」才能按最後的紅色按鈕；API 也要帶同樣的確認文字。記錄組密碼不能用。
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
