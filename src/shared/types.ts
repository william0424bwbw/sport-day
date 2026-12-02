// 賽程資料型別（前端與 Worker 共用）
// 對應 API GET/PUT /api/projects/:id 的 JSON 格式，以及 D1 資料表（src/worker/db.ts）。
// 時間欄位（*Min）一律是「從 0:00 起算的分鐘數」，例如 540 = 09:00。

/** 校園地圖上的一個圈：x、r 是佔圖寬的比例，y 是佔圖高的比例（0～1） */
export interface MapMarker {
  mapId: string;
  x: number;
  y: number;
  r: number;
  [extra: string]: unknown;
}

export type ColorTheme = 'blue' | 'emerald' | 'amber' | 'rose' | 'purple';

export interface Venue {
  id: string;
  name: string;
  subtitle?: string;
  /** 檢錄地點（例「司令台左側」）；賽程沒有另外指定時用這個（見 shared/venueInfo.ts） */
  checkInPlace?: string;
  /** 場地在校園地圖上的位置（見 shared/venueInfo.ts） */
  mapMarker?: MapMarker;
  /** 檢錄處在校園地圖上的位置 */
  checkInMarker?: MapMarker;
  /** 資料表沒有對應欄位的屬性（extra） */
  [extra: string]: unknown;
}

export interface GeneralStaff {
  hosts?: string;
  recorders?: string;
  stageControl?: string;
}

export type CommandSlotType = 'host' | 'award' | string;

/** 司令台播報／頒獎時段 */
export interface CommandSlot {
  id: string;
  type: CommandSlotType;
  startMin: number;
  endMin: number;
  staff?: string;
  content?: string;
  [extra: string]: unknown;
}

/** 比賽日（API 欄位名稱為 dates） */
export interface Day {
  id: string;
  label: string;
  category?: string;
  commandDeckEnabled?: boolean;
  generalStaff?: GeneralStaff;
  commandSlots?: CommandSlot[];
  [extra: string]: unknown;
}

export interface Referee {
  role?: string;
  name?: string;
  /** 'student' = 學生工作人員；沒有 = 老師（見 shared/staff.ts） */
  group?: 'student';
  [extra: string]: unknown;
}

export interface Attachment {
  name: string;
  type: 'image' | 'pdf' | string;
  /** 舊版：檔案內容直接放在資料裡（base64） */
  dataUrl?: string;
  /** 檔案存在 R2 的位置（<專案>/<附件 id>，見 shared/attachments.ts） */
  key?: string;
  [extra: string]: unknown;
}

/** 一個賽程方塊 */
export interface ScheduleEvent {
  id: string;
  dateId: string;
  venueIds: string[];
  startMin: number;
  endMin: number;
  /** 提早幾分鐘檢錄 */
  checkInOffsetMin: number;
  /** 檢錄地點；空白 = 用場地的檢錄地點（見 shared/venueInfo.ts） */
  checkInPlace?: string;
  /** 這個賽程的檢錄處在校園地圖上的位置；沒有 = 用場地的 */
  checkInMarker?: MapMarker;
  /** 與同場地前一項目磁吸連動 */
  linkPrev: boolean;
  title: string;
  color: ColorTheme | string;
  referees: Referee[];
  /** 分工沿用另一個賽程（id）；人員跟著來源變（見 shared/staff.ts） */
  staffFrom?: string;
  /** 檢錄名單要印給誰（見 shared/checkInCopies.ts） */
  checkInCopies?: string[];
  volunteerCount?: number;
  volunteerTask?: string;
  studentCount?: number;
  studentTask?: string;
  equipment: string[];
  laneNote?: string;
  attachments: Attachment[];
  actualStartMin?: number | null;
  actualEndMin?: number | null;
  /** 受眾積木 id（可多選；空陣列 = 所有人；沒有這個欄位 = 依標題判斷，見 shared/blocks.ts） */
  audienceIds?: string[];
  [extra: string]: unknown;
}

/** 專案設定（管理者在「設定」頁修改，所有人都看得到） */
export interface ProjectSettings {
  /** 聯絡窗口，例如「體育組 楊合萍老師」 */
  contact?: string;
  /** 受眾積木（依顯示順序）；沒有時用預設的一～六年級、特教班、全校 */
  audiences?: { id: string; label: string }[];
  /** 裁判職務積木 */
  refereeRoles?: string[];
  /** 公差職務積木 */
  studentRoles?: string[];
  /** 檢錄名單要給誰的積木（見 shared/checkInCopies.ts） */
  checkInCopyBlocks?: string[];
  /** 常用器材積木 */
  equipmentPresets?: string[];
  /** 器材的位置積木（例如發令、起點、終點；見 shared/equipment.ts） */
  equipmentLocations?: string[];
  /** 顯示設定：導師、工作人員各自看得到哪些欄位（見 shared/visibility.ts） */
  visibility?: Record<string, Record<string, boolean>>;
  /** 各班休息區：三碼班級 → 校園地圖上的圈（見 shared/venueInfo.ts 的 classAreasOf） */
  classAreas?: Record<string, MapMarker>;
  [extra: string]: unknown;
}

/** 一場運動會的完整資料 */
export interface ProjectData {
  venues: Venue[];
  dates: Day[];
  events: ScheduleEvent[];
  /** 沒有設定過時可能不存在 */
  settings?: ProjectSettings;
}

/** GET /api/projects/:id 的回應（不存在時為 null） */
export interface ProjectResponse extends ProjectData {
  updatedAt: number;
}

export type Role = 'admin' | 'staff' | 'teacher';

export type EventStatus = 'upcoming' | 'checkin' | 'live' | 'done';

/**
 * 資料庫檢查出的問題（GET /api/projects/:id/integrity，限管理者）：
 * 賽程指到已刪除的比賽日（missing_day）或已刪除的場地（missing_venue）。
 */
export interface IntegrityIssue {
  kind: 'missing_day' | 'missing_venue';
  eventId: string;
  /** 賽程名稱（沒有標題 = null） */
  eventTitle: string | null;
  /** 找不到的比賽日或場地的編號 */
  missingId: string;
}
