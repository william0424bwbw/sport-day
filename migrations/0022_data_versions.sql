-- 名單、抽籤的版本號（2026-12-30）：做法和 0021 的成績版本號相同，有任何變動就加 1。
-- 用途：Worker 記憶體裡暫存名單、抽籤，版本號沒變就不重讀 D1；手機重新連線時先問版本號，沒變就不下載。
-- 12/19 實測：名單 80 萬列、抽籤 29 萬列，大多是手機關螢幕再打開時整份重讀。
-- 用 trigger 自動加，任何寫入路徑（含腳本、匯入、練習場重設）都不會漏。每寫 1 列名單多寫 1 列。
CREATE TABLE data_versions (
  project_id TEXT    NOT NULL,
  kind       TEXT    NOT NULL,   -- roster 名單／draws 抽籤
  version    INTEGER NOT NULL DEFAULT 0,
  PRIMARY KEY (project_id, kind)
) WITHOUT ROWID;

CREATE TRIGGER trg_data_version_roster_entries_ins AFTER INSERT ON roster_entries FOR EACH ROW BEGIN
  INSERT INTO data_versions (project_id, kind, version) VALUES (NEW.project_id, 'roster', 1)
    ON CONFLICT (project_id, kind) DO UPDATE SET version = version + 1;
END;
CREATE TRIGGER trg_data_version_roster_entries_upd AFTER UPDATE ON roster_entries FOR EACH ROW BEGIN
  INSERT INTO data_versions (project_id, kind, version) VALUES (NEW.project_id, 'roster', 1)
    ON CONFLICT (project_id, kind) DO UPDATE SET version = version + 1;
END;
CREATE TRIGGER trg_data_version_roster_entries_del AFTER DELETE ON roster_entries FOR EACH ROW BEGIN
  INSERT INTO data_versions (project_id, kind, version) VALUES (OLD.project_id, 'roster', 1)
    ON CONFLICT (project_id, kind) DO UPDATE SET version = version + 1;
END;
CREATE TRIGGER trg_data_version_roster_imports_ins AFTER INSERT ON roster_imports FOR EACH ROW BEGIN
  INSERT INTO data_versions (project_id, kind, version) VALUES (NEW.project_id, 'roster', 1)
    ON CONFLICT (project_id, kind) DO UPDATE SET version = version + 1;
END;
CREATE TRIGGER trg_data_version_roster_imports_upd AFTER UPDATE ON roster_imports FOR EACH ROW BEGIN
  INSERT INTO data_versions (project_id, kind, version) VALUES (NEW.project_id, 'roster', 1)
    ON CONFLICT (project_id, kind) DO UPDATE SET version = version + 1;
END;
CREATE TRIGGER trg_data_version_roster_imports_del AFTER DELETE ON roster_imports FOR EACH ROW BEGIN
  INSERT INTO data_versions (project_id, kind, version) VALUES (OLD.project_id, 'roster', 1)
    ON CONFLICT (project_id, kind) DO UPDATE SET version = version + 1;
END;
CREATE TRIGGER trg_data_version_draw_codes_ins AFTER INSERT ON draw_codes FOR EACH ROW BEGIN
  INSERT INTO data_versions (project_id, kind, version) VALUES (NEW.project_id, 'draws', 1)
    ON CONFLICT (project_id, kind) DO UPDATE SET version = version + 1;
END;
CREATE TRIGGER trg_data_version_draw_codes_upd AFTER UPDATE ON draw_codes FOR EACH ROW BEGIN
  INSERT INTO data_versions (project_id, kind, version) VALUES (NEW.project_id, 'draws', 1)
    ON CONFLICT (project_id, kind) DO UPDATE SET version = version + 1;
END;
CREATE TRIGGER trg_data_version_draw_codes_del AFTER DELETE ON draw_codes FOR EACH ROW BEGIN
  INSERT INTO data_versions (project_id, kind, version) VALUES (OLD.project_id, 'draws', 1)
    ON CONFLICT (project_id, kind) DO UPDATE SET version = version + 1;
END;
CREATE TRIGGER trg_data_version_draw_saves_ins AFTER INSERT ON draw_saves FOR EACH ROW BEGIN
  INSERT INTO data_versions (project_id, kind, version) VALUES (NEW.project_id, 'draws', 1)
    ON CONFLICT (project_id, kind) DO UPDATE SET version = version + 1;
END;
CREATE TRIGGER trg_data_version_draw_saves_upd AFTER UPDATE ON draw_saves FOR EACH ROW BEGIN
  INSERT INTO data_versions (project_id, kind, version) VALUES (NEW.project_id, 'draws', 1)
    ON CONFLICT (project_id, kind) DO UPDATE SET version = version + 1;
END;
CREATE TRIGGER trg_data_version_draw_saves_del AFTER DELETE ON draw_saves FOR EACH ROW BEGIN
  INSERT INTO data_versions (project_id, kind, version) VALUES (OLD.project_id, 'draws', 1)
    ON CONFLICT (project_id, kind) DO UPDATE SET version = version + 1;
END;
CREATE TRIGGER trg_data_version_draw_publish_ins AFTER INSERT ON draw_publish FOR EACH ROW BEGIN
  INSERT INTO data_versions (project_id, kind, version) VALUES (NEW.project_id, 'draws', 1)
    ON CONFLICT (project_id, kind) DO UPDATE SET version = version + 1;
END;
CREATE TRIGGER trg_data_version_draw_publish_upd AFTER UPDATE ON draw_publish FOR EACH ROW BEGIN
  INSERT INTO data_versions (project_id, kind, version) VALUES (NEW.project_id, 'draws', 1)
    ON CONFLICT (project_id, kind) DO UPDATE SET version = version + 1;
END;
CREATE TRIGGER trg_data_version_draw_publish_del AFTER DELETE ON draw_publish FOR EACH ROW BEGIN
  INSERT INTO data_versions (project_id, kind, version) VALUES (OLD.project_id, 'draws', 1)
    ON CONFLICT (project_id, kind) DO UPDATE SET version = version + 1;
END;
