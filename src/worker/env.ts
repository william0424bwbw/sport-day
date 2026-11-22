import type { LoginGuard } from './login-guard.ts';
import type { ProjectRoom } from './project-room.ts';

/** Worker 與 Durable Object 共用的綁定（對應 wrangler.jsonc） */
export interface Env {
  DB: D1Database;
  ASSETS: Fetcher;
  /** 道次表／選手名單附件（R2 bucket sport-day-attachments；docs/attachments-r2.md）。沒有綁定時附件 API 回 503 */
  ATTACHMENTS?: R2Bucket;
  PROJECT_ROOM: DurableObjectNamespace<ProjectRoom>;
  /** 密碼猜測限制（N6）：每個 IP＋範圍一個實例 */
  LOGIN_GUARD: DurableObjectNamespace<LoginGuard>;
  /** 管理者密碼（只放在 .dev.vars／Secrets，不進版控） */
  ADMIN_TOKEN: string;
}

/** Worker 轉交 WebSocket 升級請求給 ProjectRoom 時，用這個標頭帶入目前版本號 */
export const UPDATED_AT_HEADER = 'X-Project-Updated-At';

/** 前端存檔時帶的「我看到的雲端版本號」（數字，或 none = 雲端還沒有這個專案），避免蓋掉別人的修改 */
export const BASE_VERSION_HEADER = 'X-Base-Version';
