-- 成績版本號（2026-12-08）：成績或成績照片有任何變動（新增、修改、公布、刪除、清除、練習場重設）就加 1。
-- 用途：Worker 記憶體裡暫存「全部成績」，版本號沒變就不重讀 D1；導師畫面每 5 分鐘只問版本號（讀 1 列），有變才下載。
-- 用 trigger 自動加，任何寫入路徑（含腳本、匯入）都不會漏。每次變動多寫 1 列。
CREATE TABLE results_versions (
  project_id TEXT    PRIMARY KEY,
  version    INTEGER NOT NULL DEFAULT 0
) WITHOUT ROWID;

CREATE TRIGGER trg_results_version_unit_ins AFTER INSERT ON result_units FOR EACH ROW BEGIN
  INSERT INTO results_versions (project_id, version) VALUES (NEW.project_id, 1)
    ON CONFLICT (project_id) DO UPDATE SET version = version + 1;
END;
CREATE TRIGGER trg_results_version_unit_upd AFTER UPDATE ON result_units FOR EACH ROW BEGIN
  INSERT INTO results_versions (project_id, version) VALUES (NEW.project_id, 1)
    ON CONFLICT (project_id) DO UPDATE SET version = version + 1;
END;
CREATE TRIGGER trg_results_version_unit_del AFTER DELETE ON result_units FOR EACH ROW BEGIN
  INSERT INTO results_versions (project_id, version) VALUES (OLD.project_id, 1)
    ON CONFLICT (project_id) DO UPDATE SET version = version + 1;
END;
CREATE TRIGGER trg_results_version_photo_ins AFTER INSERT ON result_photos FOR EACH ROW BEGIN
  INSERT INTO results_versions (project_id, version) VALUES (NEW.project_id, 1)
    ON CONFLICT (project_id) DO UPDATE SET version = version + 1;
END;
CREATE TRIGGER trg_results_version_photo_del AFTER DELETE ON result_photos FOR EACH ROW BEGIN
  INSERT INTO results_versions (project_id, version) VALUES (OLD.project_id, 1)
    ON CONFLICT (project_id) DO UPDATE SET version = version + 1;
END;
