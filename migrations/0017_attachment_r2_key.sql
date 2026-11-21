-- 道次表／選手名單附件改存 Cloudflare R2（docs/attachments-r2.md）：
-- 賽程 JSON 的附件多了 key（R2 的 <專案>/<附件 id>），新上傳的附件只有 key、沒有 data_url。
-- 只新增欄位（預設 NULL），不刪改既有資料；舊附件的 data_url 照常保留。
ALTER TABLE event_attachments ADD COLUMN r2_key TEXT;
