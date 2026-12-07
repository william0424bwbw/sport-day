// 異動紀錄（「誰、什麼時候、改了什麼」）：前端和 Worker 共用的型別、上限與文字說明（純函式）。
// 存在 D1 的 change_log（migrations/0016_change_log.sql）：一次存檔、公布成績、匯入名單…只寫 1 列，內容是精簡的差異摘要。
// 「誰」：管理者密碼只有一組，所以記的是身分（管理者／記錄組／某一組）加上裝置名稱（使用者在設定頁自己取，沒取 = 未命名裝置）。
// 摘要怎麼算：src/worker/changeLog.ts；畫面：src/web/components/settings/ChangeLog.tsx。
import { GRADES } from './competition';
import { parseUnitId } from './resultTypes';
import { minToTime } from './time';

/** 裝置名稱的標頭（值用 encodeURIComponent 編碼，標頭只能放 ASCII） */
export const DEVICE_NAME_HEADER = 'X-Device-Name';
/** 這次存檔是「還原版本」：標頭帶版本的說明（例如「11/20 賽程定稿」或時間；encodeURIComponent 編碼） */
export const RESTORE_FROM_HEADER = 'X-Restore-From';
export const MAX_DEVICE_NAME = 30;
export const MAX_RESTORE_LABEL = 60;
export const UNNAMED_DEVICE = '未命名裝置';

/** 一次存檔最多記幾筆明細，其餘只記筆數（「另外還有 N 筆」） */
export const MAX_CHANGE_ENTRIES = 50;
/** 每個專案保留最新幾筆；只有流水號是 PRUNE_EVERY 的倍數時才刪更舊的（少寫幾次） */
export const CHANGE_LOG_KEEP = 500;
export const CHANGE_LOG_PRUNE_EVERY = 50;
/** 列表一次最多讀幾筆 */
export const CHANGE_LOG_PAGE = 50;
/** 名稱、標題記在摘要裡的最大長度 */
export const MAX_SUMMARY_TEXT = 40;

/**
 * 整理使用者輸入的名稱（裝置名稱、還原說明）：先解碼，去掉控制字元，空白合併，最多 max 個字。
 * 空白或不合法 = null。
 */
export function cleanLabel(raw: string | null | undefined, max: number): string | null {
  if (!raw) return null;
  let text = raw;
  try {
    text = decodeURIComponent(raw);
  } catch {
    // 不是編碼過的字串：照原樣處理
  }
  const cleaned = text.replace(/\s+/g, ' ').replace(/[\p{Cc}\p{Cf}]/gu, '').trim();
  if (!cleaned) return null;
  return [...cleaned].slice(0, max).join('').trim() || null;
}

/** 截短過長的文字（摘要裡的標題） */
export const clip = (text: unknown, max = MAX_SUMMARY_TEXT): string => {
  const s = typeof text === 'string' ? text : text === undefined || text === null ? '' : String(text);
  const chars = [...s];
  return chars.length > max ? `${chars.slice(0, max).join('')}…` : s;
};

// ---------- 摘要的格式 ----------

export type ChangeKind = 'event' | 'venue' | 'day' | 'settings';
export type ChangeAction = 'add' | 'edit' | 'delete';

/** 一筆明細：哪一個賽程／場地／比賽日，新增、修改或刪除，改了哪些欄位 */
export interface ChangeEntry {
  kind: ChangeKind;
  id: string;
  /** 賽程名稱、場地名稱、比賽日名稱（截短）；設定 = 空字串 */
  title: string;
  action: ChangeAction;
  /** 修改時改了哪些欄位（JSON 屬性名稱，例如 startMin、venueIds） */
  fields?: string[];
  /** 部分欄位的「改前 → 改後」（時間、名稱；其他欄位只記有改） */
  values?: Record<string, [unknown, unknown]>;
}

export type ChangeSummary =
  | {
      type: 'save';
      entries: ChangeEntry[];
      /** 超過 MAX_CHANGE_ENTRIES 的筆數 */
      more?: number;
      /** 只有排列順序改變的筆數 */
      reordered?: number;
      /** 第一次存檔（雲端原本沒有這個專案）時的筆數 */
      created?: { events: number; venues: number; dates: number };
      /** 從版本紀錄還原時，版本的說明 */
      restoredFrom?: string;
    }
  | { type: 'results-publish'; unitId: string; published: boolean }
  | { type: 'final-lanes'; unitId: string; published: boolean }
  | { type: 'roster-import'; classes: string[]; count: number }
  | { type: 'roster-undo'; classes: string[]; count: number }
  | { type: 'draws-save'; grade: number; count: number }
  | { type: 'draws-undo'; grade: number; count: number }
  | { type: 'draws-publish'; grade: number; published: boolean }
  | { type: 'results-clear'; units: number; photos: number }
  | { type: 'results-clear-undo'; units: number; photos: number }
  /** 各組改自己頁面上的設定（P6；keys = 改了哪些設定） */
  | { type: 'settings-patch'; keys: string[] };

/** 列表 API 的一筆 */
export interface ChangeLogItem {
  id: number;
  at: number;
  actor: string;
  device: string | null;
  summary: ChangeSummary;
}

export interface ChangeLogPage {
  changes: ChangeLogItem[];
  /** 還有更舊的：下一頁用 ?before=<next>；沒有了 = null */
  next: number | null;
}

/** 身分：'admin'、'record'、'prep:<組別 id>' */
export const ADMIN_CHANGE_ACTOR = 'admin';
export const RECORD_CHANGE_ACTOR = 'record';
export const prepChangeActor = (groupId: string) => `prep:${groupId}`;

// ---------- 給人看的文字 ----------

/** 欄位名稱（依種類）；沒列到的欄位統一叫「其他欄位」 */
const FIELD_LABELS: Record<ChangeKind, Record<string, string>> = {
  event: {
    title: '名稱',
    dateId: '比賽日',
    venueIds: '場地',
    startMin: '開始時間',
    endMin: '結束時間',
    checkInOffsetMin: '檢錄時間',
    checkInPlace: '檢錄地點',
    checkInMarker: '檢錄處地圖位置',
    linkPrev: '連動前一項',
    color: '顏色',
    referees: '裁判',
    volunteerCount: '志工人數',
    volunteerTask: '志工工作',
    studentCount: '學生人數',
    studentTask: '學生工作',
    equipment: '器材',
    laneNote: '道次備註',
    attachments: '附件',
    actualStartMin: '實際開始時間',
    actualEndMin: '實際結束時間',
    audienceIds: '受眾',
  },
  venue: {
    name: '名稱',
    subtitle: '副標題',
    checkInPlace: '檢錄地點',
    mapMarker: '地圖位置',
    checkInMarker: '檢錄處地圖位置',
  },
  day: {
    label: '名稱',
    category: '類別',
    commandDeckEnabled: '司令台',
    generalStaff: '工作人員',
    commandSlots: '司令台時段',
  },
  settings: {
    contact: '聯絡窗口',
    audiences: '受眾積木',
    refereeRoles: '裁判職務積木',
    studentRoles: '公差職務積木',
    checkInCopyBlocks: '檢錄名單對象積木',
    equipmentPresets: '常用器材積木',
    equipmentLocations: '器材位置積木',
    visibility: '顯示設定',
    announcements: '公告',
    prepGroups: '賽前準備組別',
    meetDate: '運動會日期',
    staffJobs: '分工',
    bigRelay: '大隊接力設定',
    relayBibs: '接力背心顏色',
    drawLanes: '抽籤每組道數',
    drawLaneUsage: '抽籤用哪幾道',
    drawHeatPins: '抽籤固定組別',
    finalLaneRule: '決賽道次規則',
    awardSlots: '頒獎時段',
    resultsPublicPlaces: '老師看得到的名次',
  },
};

export const fieldLabel = (kind: ChangeKind, field: string): string => FIELD_LABELS[kind][field] ?? '其他欄位';

const KIND_LABEL: Record<ChangeKind, string> = { event: '賽程', venue: '場地', day: '比賽日', settings: '設定' };
const ACTION_LABEL: Record<ChangeAction, string> = { add: '新增', edit: '修改', delete: '刪除' };

const TIME_FIELDS = new Set(['startMin', 'endMin', 'actualStartMin', 'actualEndMin']);

function showValue(field: string, v: unknown): string {
  if (v === null || v === undefined || v === '') return '（空白）';
  if (TIME_FIELDS.has(field) && typeof v === 'number') return minToTime(v);
  if (field === 'checkInOffsetMin' && typeof v === 'number') return `提早 ${v} 分`;
  return clip(v);
}

/** 欄位清單 → 「時間 09:00–09:40→09:20–10:00、場地」 */
export function describeFields(entry: ChangeEntry): string {
  const fields = entry.fields ?? [];
  const values = entry.values ?? {};
  const parts: string[] = [];
  const seen = new Set<string>();
  // 開始、結束時間都改了（整段搬動）：合成一項「時間」
  if (entry.kind === 'event' && values.startMin && values.endMin) {
    const [s0, s1] = values.startMin;
    const [e0, e1] = values.endMin;
    if ([s0, s1, e0, e1].every((v) => typeof v === 'number')) {
      parts.push(`時間 ${minToTime(s0 as number)}–${minToTime(e0 as number)}→${minToTime(s1 as number)}–${minToTime(e1 as number)}`);
      seen.add('startMin').add('endMin');
    }
  }
  for (const f of fields) {
    if (seen.has(f)) continue;
    const label = fieldLabel(entry.kind, f);
    const v = values[f];
    const text = v ? `${label} ${showValue(f, v[0])}→${showValue(f, v[1])}` : label;
    if (!parts.includes(text)) parts.push(text);
    seen.add(f);
  }
  return parts.join('、');
}

/** 一筆明細的說明：「修改賽程『六年級 60M 決賽』：時間 09:00→09:20、場地」 */
export function describeEntry(entry: ChangeEntry): string {
  if (entry.kind === 'settings') return `修改設定：${describeFields(entry) || '其他欄位'}`;
  const name = entry.title ? `『${entry.title}』` : '（沒有名稱）';
  const head = `${ACTION_LABEL[entry.action]}${KIND_LABEL[entry.kind]}${name}`;
  if (entry.action !== 'edit') return head;
  const detail = describeFields(entry);
  return detail ? `${head}：${detail}` : head;
}

const gradeName = (grade: number) => GRADES.find((g) => g.n === grade)?.label ?? `${grade} 年級`;

/** 成績單位 id → 「六年級 男 60M 決賽」 */
export function unitLabel(unitId: string): string {
  const u = parseUnitId(unitId);
  if (!u) return unitId;
  return `${gradeName(u.grade)} ${u.gender === '全' ? '' : `${u.gender} `}${u.item} ${u.round === 'heat' ? '預賽' : '決賽'}`;
}

const classList = (classes: string[]) => (classes.length > 6 ? `${classes.slice(0, 6).join('、')} 等 ${classes.length} 班` : classes.join('、'));

/** 摘要的標題（一行），列表每一筆的粗體文字 */
export function describeHeadline(summary: ChangeSummary): string {
  switch (summary.type) {
    case 'save': {
      if (summary.restoredFrom) return `還原到版本「${summary.restoredFrom}」`;
      if (summary.created) return `建立賽程（${summary.created.events} 筆賽程、${summary.created.venues} 個場地、${summary.created.dates} 個比賽日）`;
      const n = summary.entries.length + (summary.more ?? 0);
      if (n === 0 && summary.reordered) return `調整排列順序（${summary.reordered} 筆）`;
      return n === 1 ? describeEntry(summary.entries[0]) : `修改賽程資料（${n} 筆）`;
    }
    case 'results-publish':
      return `${summary.published ? '公布' : '取消公布'}成績：${unitLabel(summary.unitId)}`;
    case 'final-lanes':
      return `${summary.published ? '公布' : '取消公布'}決賽道次：${unitLabel(summary.unitId)}`;
    case 'roster-import':
      return `匯入選手名單：${classList(summary.classes)}（${summary.count} 人）`;
    case 'roster-undo':
      return `復原上一次名單匯入：${classList(summary.classes)}`;
    case 'draws-save':
      return `儲存抽籤分組：${gradeName(summary.grade)}（${summary.count} 筆）`;
    case 'draws-undo':
      return `復原上一次抽籤儲存：${gradeName(summary.grade)}`;
    case 'draws-publish':
      return `${summary.published ? '公布' : '取消公布'}預賽組道：${gradeName(summary.grade)}`;
    case 'results-clear':
      return `清除全部成績（${summary.units} 個項目、${summary.photos} 張照片）`;
    case 'results-clear-undo':
      return `復原清除的成績（${summary.units} 個項目、${summary.photos} 張照片）`;
    case 'settings-patch':
      return `修改設定：${summary.keys.map((k) => fieldLabel('settings', k)).join('、')}`;
    default:
      return '其他異動';
  }
}

/** 摘要的明細（多行）；只有一筆或不是存檔時是空陣列 */
export function describeDetails(summary: ChangeSummary): string[] {
  if (summary.type !== 'save' || summary.created) return [];
  const n = summary.entries.length + (summary.more ?? 0);
  if (n <= 1 && !summary.restoredFrom && !(n === 1 && summary.reordered)) return [];
  const lines = summary.entries.map(describeEntry);
  if (summary.more) lines.push(`另外還有 ${summary.more} 筆`);
  if (summary.reordered && n > 0) lines.push(`調整排列順序（${summary.reordered} 筆）`);
  return lines;
}

/** 身分的說明：管理者／記錄組／某一組（組別名稱從設定找；找不到 = 「某一組」） */
export function actorLabel(actor: string, groups: readonly { id: string; name: string }[] = []): string {
  if (actor === ADMIN_CHANGE_ACTOR) return '管理者';
  if (actor === RECORD_CHANGE_ACTOR) return '記錄組';
  if (actor.startsWith('prep:')) {
    const id = actor.slice(5);
    return groups.find((g) => g.id === id)?.name ?? '某一組';
  }
  return actor;
}
