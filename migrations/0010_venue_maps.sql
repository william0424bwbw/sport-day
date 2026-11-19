-- 檢錄地點與場地地圖（見 src/shared/venueInfo.ts）
-- 只新增欄位與資料表，不刪改既有資料。

-- 檢錄地點（例「司令台左側」）：場地有預設值，賽程可以另外指定（空白 = 用場地的）
ALTER TABLE venues ADD COLUMN check_in_place TEXT;
ALTER TABLE events ADD COLUMN check_in_place TEXT;

-- 場地的地圖圖片（管理者上傳學校平面圖並圈出位置；前端先縮小再上傳，≤ 1.5 MB）
--   kind = venue（場地地圖）／checkin（檢錄處地圖）
-- 和賽程 JSON 分開存：圖片不進版本紀錄，也不會因為存賽程而被清掉。
CREATE TABLE venue_images (
  project_id  TEXT    NOT NULL,
  venue_id    TEXT    NOT NULL,
  kind        TEXT    NOT NULL CHECK (kind IN ('venue', 'checkin')),
  mime        TEXT    NOT NULL,
  data        BLOB    NOT NULL,
  size        INTEGER NOT NULL,
  updated_at  INTEGER NOT NULL,
  PRIMARY KEY (project_id, venue_id, kind)
);

-- 個別賽程的檢錄處地圖（檢錄位置依賽程微調時用；沒有 = 用場地的檢錄處地圖）
--   kind 目前只有 checkin。賽程刪除後圖片列保留（版本紀錄還原賽程時圖片還在），清單只列出還存在的賽程。
CREATE TABLE event_images (
  project_id  TEXT    NOT NULL,
  event_id    TEXT    NOT NULL,
  kind        TEXT    NOT NULL CHECK (kind IN ('checkin')),
  mime        TEXT    NOT NULL,
  data        BLOB    NOT NULL,
  size        INTEGER NOT NULL,
  updated_at  INTEGER NOT NULL,
  PRIMARY KEY (project_id, event_id, kind)
);

-- 校園地圖（底圖）：管理者上傳一張或幾張（例「全校配置圖」「操場」），再在圖上圈出場地、檢錄處的位置
CREATE TABLE base_maps (
  project_id  TEXT    NOT NULL,
  id          TEXT    NOT NULL,
  name        TEXT    NOT NULL,
  mime        TEXT    NOT NULL,
  data        BLOB    NOT NULL,
  size        INTEGER NOT NULL,
  updated_at  INTEGER NOT NULL,
  PRIMARY KEY (project_id, id)
);

-- 圖上的圈（JSON：{"mapId","x","y","r"}，x、r 是佔圖寬的比例，y 是佔圖高的比例，0～1）
--   venues.map_marker：場地位置；venues.check_in_marker：場地的檢錄處；events.check_in_marker：這個賽程的檢錄處（優先）
ALTER TABLE venues ADD COLUMN map_marker TEXT;
ALTER TABLE venues ADD COLUMN check_in_marker TEXT;
ALTER TABLE events ADD COLUMN check_in_marker TEXT;
