# 導師使用介紹影片

給導師看的系統操作影片，手機版、電腦版各一支（約 1 分 40 秒，MP4，有字幕和中文語音旁白）。系統改版後可以一鍵重錄。

## 重新產生

```bash
bash scripts/make-video.sh        # 或 npm run video
```

約 6～8 分鐘。完成後兩支影片在 **桌面「運動會導師介紹影片」資料夾**：`導師介紹-手機版.mp4`（780×1686）、`導師介紹-電腦版.mp4`（1920×1080）。舊檔會被覆蓋。

可調整（環境變數）：

| 變數 | 預設 | 說明 |
|---|---|---|
| `VOICE` | `Yating` | 旁白聲音：`Yating`（女聲）、`Zhiwei`（男聲）、`Hanhan`（女聲，較像機器） |
| `RATE` | `1.1` | 語速 |
| `VIDEO_OUT` | 桌面／運動會導師介紹影片 | 輸出資料夾 |
| `BACKUP_STAMP` | `backups/latest` | 用哪一次備份的資料 |

例：`VOICE=Zhiwei bash scripts/make-video.sh`

## 怎麼做的

| 步驟 | 檔案 |
|---|---|
| 旁白稿（每段一句，id 對應錄影的一段畫面；`_desktop` 結尾是電腦版專用） | `tests/video/narration.json` |
| 配音：Windows 內建中文語音（WinRT），每段一個 WAV | `scripts/make-video.sh` 內的 PowerShell 段落 |
| 錄影：Playwright 在本機獨立資料庫（埠 8799／5181）自動操作，畫面上加字幕、點擊紅圈，連續截圖（最多每秒約 15 張；點擊、捲動時暫停截圖，避免互相卡住） | `tests/video/teacher-intro.spec.ts`、`playwright.video.config.ts` |
| 合成：截圖依時間戳接成影片，旁白依每段開始時間放入，H.264＋AAC | `scripts/lib/video-compose.mjs`（ffmpeg 第一次執行時自動下載到 `.cache/video-tools/`） |

- **資料**：從 `backups/` 讀正式版的賽程、名單（含校園地圖上的圈、各班休息區、檢錄地點）＋練習場的抽籤與成績（三年級有組道、一二年級有公布成績）；校園地圖從正式版下載。全部寫進本機資料庫，**不會動到正式版**。學生姓名照導師看到的遮名。
- **時間**：固定在 12/19（六）09:40（100M＋60M 決賽進行中）。
- **改旁白**：改 `narration.json` 的文字即可，畫面會自動配合每段旁白的長度；畫面上的字幕在 `teacher-intro.spec.ts` 每個 `scene()` 的第二個參數。
- **改畫面動作**：改 `teacher-intro.spec.ts` 的 `scene()`。
- 工作檔在 `.cache/video/`（不進版控），每次重新產生。

## 注意

- 只能在 Windows 執行（中文語音），需要本機 Chrome。
- 錄影時不要同時跑 E2E 或部署（都會啟動本機伺服器，機器忙時容易失敗）。偶爾出現「bad port」啟動失敗，重跑一次即可。
- 不用 Chrome 的畫面擷取（screencast）：它只輸出 CSS 像素（手機 390×844），影片會糊；改用 `page.screenshot({ scale: 'device' })`。
