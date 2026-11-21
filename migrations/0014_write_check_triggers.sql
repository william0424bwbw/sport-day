-- 資料庫的最後一道檢查（見 docs/data-safety.md「寫入檢查」）
-- 平常由 Worker 的 Zod schema（src/shared/schema.ts）先擋下不對的資料；
-- 這裡的觸發器（trigger）只在 Worker 程式有錯、漏檢查時才會用到，條件都比 schema 寬（不會擋下 schema 允許的資料）。
-- SQLite 不能替既有資料表加 CHECK（要整張表重建），所以用 BEFORE INSERT／UPDATE 觸發器：
-- 不符合時 RAISE(ABORT) 讓這條 SQL 失敗；D1 的 batch 是單一交易，整次存檔回復，舊資料不變。
-- 觸發器只讀不寫，不佔 D1 每天寫入額度。只新增觸發器，不刪改既有資料。
-- 訊息開頭都是「資料庫檢查：」，Worker 用它辨認（src/worker/db.ts 的 DataCheckError）。
--
-- 寫入順序（src/worker/db.ts 的 WRITE_SQL，整份重寫與只寫變動都一樣）：
--   先刪子表 → events → command_slots → days → venues，再依序插入 venues → days → command_slots → events → event_venues …
-- 所以插入賽程時，同一次存檔的比賽日已經在 days；插入 event_venues 時場地已經在 venues。
-- 只寫變動時，沒有變動的比賽日／場地留在資料表裡；有變動的先刪再插入，也在賽程之前。
-- 因此「賽程的比賽日要存在」「賽程的場地要存在」兩個檢查不會擋下正常存檔。
--
-- 刻意不檢查的：
--   - 刪除比賽日／場地時還有賽程指著它：父表刪除不會觸發子表的觸發器。
--     Zod 已經擋下「賽程指到不存在的比賽日／場地」；萬一有，用 v_integrity_issues 查。
--   - 更新賽程其他欄位時不重查比賽日（只在 day_id 改變時查），避免舊資料有問題時連帶擋下無關的修改。
--   - command_slots 結束早於開始：schema 沒有這條規則，這裡也不加。
--   - command_slots.day_id 已有外鍵（days），不另外加。

-- ---------- 賽程 ----------
CREATE TRIGGER trg_events_check_insert
BEFORE INSERT ON events
BEGIN
  SELECT RAISE(ABORT, '資料庫檢查：賽程編號不能是空白') WHERE NEW.id = '';
  SELECT RAISE(ABORT, '資料庫檢查：賽程時間超出 00:00～24:00')
   WHERE NEW.start_min < 0 OR NEW.start_min > 1440 OR NEW.end_min < 0 OR NEW.end_min > 1440;
  SELECT RAISE(ABORT, '資料庫檢查：賽程結束時間早於開始時間') WHERE NEW.end_min < NEW.start_min;
  SELECT RAISE(ABORT, '資料庫檢查：檢錄提早要在 0～240 分鐘')
   WHERE NEW.check_in_offset_min < 0 OR NEW.check_in_offset_min > 240;
  SELECT RAISE(ABORT, '資料庫檢查：實際開始／結束時間超出 00:00～24:00')
   WHERE NEW.actual_start_min < 0 OR NEW.actual_start_min > 1440
      OR NEW.actual_end_min < 0 OR NEW.actual_end_min > 1440;
  SELECT RAISE(ABORT, '資料庫檢查：賽程的比賽日不存在')
   WHERE NEW.day_id IS NOT NULL AND NEW.day_id <> ''
     AND NOT EXISTS (SELECT 1 FROM days WHERE project_id = NEW.project_id AND id = NEW.day_id);
END;

-- 比較時 NULL 的結果是 NULL（不成立），所以沒有值的欄位不會被擋
CREATE TRIGGER trg_events_check_update
BEFORE UPDATE OF id, start_min, end_min, check_in_offset_min, actual_start_min, actual_end_min ON events
BEGIN
  SELECT RAISE(ABORT, '資料庫檢查：賽程編號不能是空白') WHERE NEW.id = '';
  SELECT RAISE(ABORT, '資料庫檢查：賽程時間超出 00:00～24:00')
   WHERE NEW.start_min < 0 OR NEW.start_min > 1440 OR NEW.end_min < 0 OR NEW.end_min > 1440;
  SELECT RAISE(ABORT, '資料庫檢查：賽程結束時間早於開始時間') WHERE NEW.end_min < NEW.start_min;
  SELECT RAISE(ABORT, '資料庫檢查：檢錄提早要在 0～240 分鐘')
   WHERE NEW.check_in_offset_min < 0 OR NEW.check_in_offset_min > 240;
  SELECT RAISE(ABORT, '資料庫檢查：實際開始／結束時間超出 00:00～24:00')
   WHERE NEW.actual_start_min < 0 OR NEW.actual_start_min > 1440
      OR NEW.actual_end_min < 0 OR NEW.actual_end_min > 1440;
END;

CREATE TRIGGER trg_events_day_update
BEFORE UPDATE OF project_id, day_id ON events
BEGIN
  SELECT RAISE(ABORT, '資料庫檢查：賽程的比賽日不存在')
   WHERE NEW.day_id IS NOT NULL AND NEW.day_id <> ''
     AND NOT EXISTS (SELECT 1 FROM days WHERE project_id = NEW.project_id AND id = NEW.day_id);
END;

-- ---------- 賽程的場地 ----------
CREATE TRIGGER trg_event_venues_check_insert
BEFORE INSERT ON event_venues
BEGIN
  SELECT RAISE(ABORT, '資料庫檢查：賽程編號不能是空白') WHERE NEW.event_id = '';
  SELECT RAISE(ABORT, '資料庫檢查：賽程的場地不存在')
   WHERE NEW.venue_id IS NOT NULL
     AND NOT EXISTS (SELECT 1 FROM venues WHERE project_id = NEW.project_id AND id = NEW.venue_id);
END;

CREATE TRIGGER trg_event_venues_check_update
BEFORE UPDATE OF project_id, event_id, venue_id ON event_venues
BEGIN
  SELECT RAISE(ABORT, '資料庫檢查：賽程編號不能是空白') WHERE NEW.event_id = '';
  SELECT RAISE(ABORT, '資料庫檢查：賽程的場地不存在')
   WHERE NEW.venue_id IS NOT NULL
     AND NOT EXISTS (SELECT 1 FROM venues WHERE project_id = NEW.project_id AND id = NEW.venue_id);
END;

-- ---------- 司令台時段 ----------
CREATE TRIGGER trg_command_slots_check_insert
BEFORE INSERT ON command_slots
BEGIN
  SELECT RAISE(ABORT, '資料庫檢查：司令台時段編號不能是空白') WHERE NEW.id = '' OR NEW.day_id = '';
  SELECT RAISE(ABORT, '資料庫檢查：司令台時段時間超出 00:00～24:00')
   WHERE NEW.start_min < 0 OR NEW.start_min > 1440 OR NEW.end_min < 0 OR NEW.end_min > 1440;
END;

CREATE TRIGGER trg_command_slots_check_update
BEFORE UPDATE OF id, day_id, start_min, end_min ON command_slots
BEGIN
  SELECT RAISE(ABORT, '資料庫檢查：司令台時段編號不能是空白') WHERE NEW.id = '' OR NEW.day_id = '';
  SELECT RAISE(ABORT, '資料庫檢查：司令台時段時間超出 00:00～24:00')
   WHERE NEW.start_min < 0 OR NEW.start_min > 1440 OR NEW.end_min < 0 OR NEW.end_min > 1440;
END;

-- ---------- 場地、比賽日、賽程子表：編號不能是空白 ----------
CREATE TRIGGER trg_venues_id_insert BEFORE INSERT ON venues
BEGIN
  SELECT RAISE(ABORT, '資料庫檢查：場地編號不能是空白') WHERE NEW.id = '';
END;
CREATE TRIGGER trg_venues_id_update BEFORE UPDATE OF id ON venues
BEGIN
  SELECT RAISE(ABORT, '資料庫檢查：場地編號不能是空白') WHERE NEW.id = '';
END;

CREATE TRIGGER trg_days_id_insert BEFORE INSERT ON days
BEGIN
  SELECT RAISE(ABORT, '資料庫檢查：比賽日編號不能是空白') WHERE NEW.id = '';
END;
CREATE TRIGGER trg_days_id_update BEFORE UPDATE OF id ON days
BEGIN
  SELECT RAISE(ABORT, '資料庫檢查：比賽日編號不能是空白') WHERE NEW.id = '';
END;

CREATE TRIGGER trg_event_referees_id_insert BEFORE INSERT ON event_referees
BEGIN
  SELECT RAISE(ABORT, '資料庫檢查：賽程編號不能是空白') WHERE NEW.event_id = '';
END;
CREATE TRIGGER trg_event_equipment_id_insert BEFORE INSERT ON event_equipment
BEGIN
  SELECT RAISE(ABORT, '資料庫檢查：賽程編號不能是空白') WHERE NEW.event_id = '';
END;
CREATE TRIGGER trg_event_attachments_id_insert BEFORE INSERT ON event_attachments
BEGIN
  SELECT RAISE(ABORT, '資料庫檢查：賽程編號不能是空白') WHERE NEW.event_id = '';
END;
