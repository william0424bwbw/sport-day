import { z } from 'zod';
import { MAX_AWARD_PLACES } from './competition';
import { CHECK_IN_PLACE_MAX, MARKER_R_MAX, MARKER_R_MIN } from './venueInfo';
import { prepCheckGroupsSchema, prepGroupsSchema } from './prepTodos';
import { staffJobsSchema } from './staffJobs';
import { meetRecordsSchema, recordNearSchema } from './meetRecords';
import { awardBatchOrderSchema, awardNotesSchema, awardOrderSchema, awardPresentersSchema, awardScriptsSchema } from './awardProgress';
import { ATTACHMENT_KEY_RE } from './attachments';
import { laneOrderError, MAX_RULE_LANES } from './laneRule';
import { MAX_PUBLIC_PLACES } from './publicResults';

// Zod schema：Worker 檢查 PUT 內容、前端檢查匯入的 JSON。
// 一律 .passthrough() / looseObject：保留資料表沒有對應欄位的屬性（存進 extra），不丟資料。

// 上限都比正式資料（31 項賽程、最長標題 26 字、裁判欄 16 字）大很多，只擋明顯不對的資料；
// 收緊前先用 bash scripts/check-schema.sh 確認正式資料過得了（deploy.sh 每次部署前也會跑）。
const id = z.union([z.string().min(1).max(64), z.number()]).transform(String);
const num = z.number().finite();
/** 一天之內的分鐘數（0 = 00:00，1440 = 24:00） */
const minuteOfDay = num.min(0, { message: '時間不能早於 00:00' }).max(1440, { message: '時間不能晚於 24:00' });
const text = (max: number) => z.string().max(max, { message: `最多 ${max} 個字` });
const list = <T extends z.ZodType>(item: T, max: number) => z.array(item).max(max, { message: `最多 ${max} 筆` });

/** 上限（前端也可以用：超過時在編輯畫面就先提醒） */
export const LIMITS = {
  events: 500,
  venues: 100,
  dates: 60,
  title: 80,
  refereeRole: 40,
  refereeName: 100,
  referees: 30,
  equipmentItem: 60,
  equipment: 50,
  note: 500,
  attachments: 20,
  /** 舊版附件 data URL 最多幾個字（D1 一個欄位最多 2MB；新上傳的附件存在 R2，只有 key） */
  attachmentDataUrl: 1_900_000,
} as const;

/** 每一筆資料的未知欄位（存進 extra 欄）最多幾個字：保留舊版或新功能的欄位，但不能把資料庫塞爆 */
export const EXTRA_MAX = 4_000;
/** 整份設定最多幾個字（存在 project_settings 一格） */
export const SETTINGS_MAX = 100_000;

// 各種資料在 schema 裡有定義的欄位（其他的是未知欄位；schema.test.ts 檢查和 schema 一致）
const VENUE_KEYS = ['id', 'name', 'subtitle', 'checkInPlace', 'mapMarker', 'checkInMarker'];
const SLOT_KEYS = ['id', 'type', 'startMin', 'endMin', 'staff', 'content'];
const DAY_KEYS = ['id', 'label', 'category', 'commandDeckEnabled', 'generalStaff', 'commandSlots'];
const REFEREE_KEYS = ['role', 'name'];
const EVENT_KEYS = [
  'id', 'dateId', 'venueIds', 'startMin', 'endMin', 'checkInOffsetMin', 'checkInPlace', 'checkInMarker', 'linkPrev',
  'title', 'color', 'referees', 'volunteerCount', 'volunteerTask', 'studentCount', 'studentTask', 'equipment',
  'laneNote', 'attachments', 'actualStartMin', 'actualEndMin', 'audienceIds',
];
export const KNOWN_KEYS = { venue: VENUE_KEYS, slot: SLOT_KEYS, day: DAY_KEYS, referee: REFEREE_KEYS, event: EVENT_KEYS } as const;

/** 未知欄位合計不超過 EXTRA_MAX 字 */
function extraWithin(known: string[]) {
  const set = new Set(known);
  return (obj: Record<string, unknown>, ctx: z.RefinementCtx) => {
    const extra = Object.fromEntries(Object.entries(obj).filter(([k]) => !set.has(k)));
    if (Object.keys(extra).length && JSON.stringify(extra).length > EXTRA_MAX) {
      ctx.addIssue({ code: 'custom', message: `其他欄位太大（最多 ${EXTRA_MAX} 字）` });
    }
  };
}

/** 整個物件存成 JSON 不超過 max 字 */
function sizeWithin(max: number, label: string) {
  return (obj: unknown, ctx: z.RefinementCtx) => {
    if (JSON.stringify(obj).length > max) ctx.addIssue({ code: 'custom', message: `${label}太大（最多 ${max} 字）` });
  };
}

/** 校園地圖上的圈（見 shared/venueInfo.ts） */
export const mapMarkerSchema = z.looseObject({
  mapId: z.string().min(1).max(64),
  x: num.min(0).max(1),
  y: num.min(0).max(1),
  r: num.min(MARKER_R_MIN).max(MARKER_R_MAX),
});

export const venueSchema = z.looseObject({
  id,
  name: text(60).optional(),
  subtitle: text(100).optional(),
  checkInPlace: z.string().max(CHECK_IN_PLACE_MAX).optional(),
  mapMarker: mapMarkerSchema.optional(),
  checkInMarker: mapMarkerSchema.optional(),
}).superRefine(extraWithin(VENUE_KEYS));

export const commandSlotSchema = z.looseObject({
  id,
  type: text(40).optional(),
  startMin: minuteOfDay.optional(),
  endMin: minuteOfDay.optional(),
  staff: text(200).optional(),
  content: text(LIMITS.note).optional(),
}).superRefine(extraWithin(SLOT_KEYS));

export const daySchema = z.looseObject({
  id,
  label: text(60).optional(),
  category: text(40).optional(),
  commandDeckEnabled: z.boolean().optional(),
  generalStaff: z
    .looseObject({
      hosts: text(200).optional(),
      recorders: text(200).optional(),
      stageControl: text(200).optional(),
    })
    .optional(),
  commandSlots: list(commandSlotSchema, 200).optional(),
}).superRefine(extraWithin(DAY_KEYS));

export const refereeSchema = z.looseObject({
  role: text(LIMITS.refereeRole).optional(),
  name: text(LIMITS.refereeName).optional(),
}).superRefine(extraWithin(REFEREE_KEYS));

export const attachmentSchema = z.looseObject({
  name: text(200).optional(),
  type: text(40).optional(),
  dataUrl: z
    .string()
    .max(LIMITS.attachmentDataUrl, { message: '附件太大（PDF 請小於 1.3MB，或轉成圖片）' })
    .refine((u) => u === '' || u.startsWith('data:'), { message: '附件格式不對' })
    .optional(),
  /** 存在 R2 的檔案（<專案>/<附件 id>，見 shared/attachments.ts）；有 key 時不需要 dataUrl */
  key: z.string().regex(ATTACHMENT_KEY_RE, { message: '附件位置格式不對' }).optional(),
});

export const eventSchema = z
  .looseObject({
    id,
    dateId: z.string().max(64).optional(),
    venueIds: list(z.string().max(64), 50).optional(),
    startMin: minuteOfDay.optional(),
    endMin: minuteOfDay.optional(),
    checkInOffsetMin: num.min(0, { message: '檢錄提早不能是負數' }).max(240, { message: '檢錄提早最多 240 分鐘' }).optional(),
    checkInPlace: z.string().max(CHECK_IN_PLACE_MAX).optional(),
    checkInMarker: mapMarkerSchema.optional(),
    linkPrev: z.boolean().optional(),
    title: text(LIMITS.title).optional(),
    color: text(40).optional(),
    referees: list(refereeSchema, LIMITS.referees).optional(),
    volunteerCount: num.min(0).max(999).optional(),
    volunteerTask: text(200).optional(),
    studentCount: num.min(0).max(999).optional(),
    studentTask: text(200).optional(),
    equipment: list(text(LIMITS.equipmentItem), LIMITS.equipment).optional(),
    laneNote: text(LIMITS.note).optional(),
    attachments: list(attachmentSchema, LIMITS.attachments).optional(),
    actualStartMin: minuteOfDay.nullable().optional(),
    actualEndMin: minuteOfDay.nullable().optional(),
    audienceIds: list(z.string().max(64), 30).optional(),
  })
  .superRefine(extraWithin(EVENT_KEYS))
  .superRefine((ev, ctx) => {
    if (typeof ev.startMin === 'number' && typeof ev.endMin === 'number' && ev.endMin < ev.startMin) {
      ctx.addIssue({ code: 'custom', path: ['endMin'], message: '結束時間早於開始時間' });
    }
  });

/** 檢查同一類資料內 id 不重複（否則 D1 主鍵衝突、整次儲存失敗） */
function uniqueIds<T extends { id: string }>(label: string) {
  return (list: T[], ctx: z.RefinementCtx) => {
    const seen = new Set<string>();
    for (const item of list) {
      if (seen.has(item.id)) ctx.addIssue({ code: 'custom', message: `${label} 的 id 重複：${item.id}` });
      seen.add(item.id);
    }
  };
}

/** 專案設定（管理者在「設定」頁修改） */
/** 公告（見 shared/announcements.ts）：限制則數與長度，避免設定被塞爆 */
const announcementSchema = z.looseObject({
  id: z.string().min(1).max(64),
  text: z.string().max(500),
  link: z.string().max(500).optional(),
  startAt: z.number().optional(),
  until: z.number().optional(),
  createdAt: z.number(),
});

/** 積木清單（裁判職務、常用器材）：每個最多 max 字，最多 100 個 */
const blockList = (max: number) => list(z.string().max(max, { message: `每個最多 ${max} 個字` }), 100);

export const projectSettingsSchema = z.looseObject({
  contact: z.string().max(200).optional(),
  /** 受眾積木（見 shared/blocks.ts） */
  audiences: list(z.looseObject({ id: z.string().min(1).max(64), label: text(40) }), 50).optional(),
  refereeRoles: blockList(LIMITS.refereeRole).optional(),
  studentRoles: blockList(LIMITS.refereeRole).optional(),
  checkInCopyBlocks: blockList(LIMITS.refereeRole).optional(),
  equipmentPresets: blockList(LIMITS.equipmentItem).optional(),
  /** 顯示設定（見 shared/visibility.ts）：身分 → 欄位 → 是否顯示 */
  visibility: z.record(z.string().max(20), z.record(z.string().max(40), z.boolean())).optional(),
  /** 器材的位置積木（見 shared/equipment.ts）：名稱不能有全形冒號（冒號用來分開位置和器材） */
  equipmentLocations: z
    .array(z.string().min(1).max(40).refine((s) => !s.includes('：'), { message: '位置名稱不能有「：」' }))
    .max(30)
    .optional(),
  announcements: z.array(announcementSchema).max(30).optional(),
  /** 各年級班級數（見 shared/competition.ts） */
  classCounts: z.record(z.string().max(2), z.number().int().min(0).max(30)).optional(),
  /** 各班休息區：三碼班級 → 校園地圖上的圈（見 shared/venueInfo.ts 的 classAreasOf） */
  classAreas: z.record(z.string().regex(/^\d{3}$/, { message: '班級要是三碼' }), mapMarkerSchema).optional(),
  /** 老師看到的學生姓名：全名、遮名、不顯示（見 shared/roster.ts） */
  rosterNameMode: z.enum(['full', 'mask', 'hidden']).optional(),
  homeView: z.enum(['auto', 'grade', 'today']).optional(),
  /** 抽籤分組：每組幾道（見 shared/draw.ts） */
  drawLanes: z.number().int().min(1).max(12).optional(),
  /** 抽籤分組：一組 N 人時用哪幾道（key 是人數 1～12；沒設定的人數用預設，見 shared/draw.ts 的 lanesForSize） */
  drawLaneUsage: z
    .record(
      z.string().regex(/^([1-9]|1[0-2])$/, { message: '人數要是 1～12' }),
      z.array(z.number().int().min(1).max(12)).min(1).max(12),
    )
    .superRefine((r, ctx) => {
      for (const [size, lanes] of Object.entries(r)) {
        if (lanes.length !== Number(size)) ctx.addIssue({ code: 'custom', path: [size], message: `${size} 人要選 ${size} 道` });
        else if (new Set(lanes).size !== lanes.length) ctx.addIssue({ code: 'custom', path: [size], message: '道次重複' });
      }
    })
    .optional(),
  /** 抽籤固定組別：drawId → 第幾組（例：大隊接力化妝組固定第 2 組；見 shared/draw.ts 的 HeatPins） */
  drawHeatPins: z.record(z.string().max(40), z.number().int().min(1).max(20)).optional(),
  /** 積分規則：每個名次幾分 */
  scoringRules: z
    .array(
      z.looseObject({
        id: z.string().min(1).max(64),
        label: z.string().max(60),
        points: z.array(z.number().min(0).max(1000)).max(12),
        /** 預設套用這條規則的項目（見 shared/results.ts ruleFor） */
        items: z.array(z.string().min(1).max(40)).max(50).optional(),
      }),
    )
    .max(20)
    .optional(),
  /** 大會名稱：成績記錄表的標題開頭（見 shared/competition.ts 的 meetNameOf） */
  meetName: z.string().max(40).optional(),
  /** 田賽記錄表規則：項目 → 規則文字（{N} = 取幾名；沒填用預設；見 fieldRuleTextsOf） */
  fieldRuleTexts: z
    .record(z.string().min(1).max(20), z.string().max(60))
    .refine((r) => Object.keys(r).length <= 20, { message: '田賽記錄表規則最多 20 個項目' })
    .optional(),
  /** 頒獎梯次手動指定：比賽單位 id → 頒獎賽程 id 或 'other'（沒指定 = 自動對；見 shared/sheets.ts） */
  awardSlots: z
    .record(z.string().min(1).max(64), z.string().min(1).max(64))
    .refine((r) => Object.keys(r).length <= 300, { message: '頒獎梯次最多 300 筆' })
    .optional(),
  /** 頒獎名單取前幾名：全部項目、各積分規則 id、各項目（沒設定 = 跟積分規則名次數；見 shared/competition.ts 的 awardPlacesOf） */
  awardPlaces: z
    .looseObject({
      all: z.number().int().min(1).max(MAX_AWARD_PLACES).optional(),
      byRule: z
        .record(z.string().min(1).max(64), z.number().int().min(1).max(MAX_AWARD_PLACES))
        .refine((r) => Object.keys(r).length <= 20, { message: '頒獎名單名次數的積分規則最多 20 個' })
        .optional(),
      byItem: z
        .record(z.string().min(1).max(20), z.number().int().min(1).max(MAX_AWARD_PLACES))
        .refine((r) => Object.keys(r).length <= 30, { message: '頒獎名單名次數的項目最多 30 個' })
        .optional(),
      /** true = 決賽名次不限；沒有 = 只排到得獎名次（12/14 使用者：第 7 名以後不排名次，手動也不能填） */
      unlocked: z.boolean().optional(),
    })
    .optional(),
  /** 決賽排道：依預賽名次（rank，預設）或抽籤（draw）；order = 第 1 名、第 2 名…排第幾道（見 shared/laneRule.ts） */
  finalLaneRule: z
    .looseObject({
      mode: z.enum(['rank', 'draw']).optional(),
      order: z
        .array(z.number().int().min(1).max(MAX_RULE_LANES))
        .min(1)
        .max(MAX_RULE_LANES)
        .refine((o) => laneOrderError(o) === null, { message: '排道規則：每一道只能用一次' })
        .optional(),
    })
    .optional(),
  /** 老師查成績看到前幾名（'all' = 全部；沒設定 = 6；見 shared/publicResults.ts） */
  /** 老師看得到的名次：勾選的名次清單、舊的「前 N 名」數字或 'all'（見 shared/publicResults.ts） */
  resultsPublicPlaces: z
    .union([
      z.number().int().min(1).max(MAX_PUBLIC_PLACES),
      z.literal('all'),
      z
        .array(z.number().int().min(1).max(MAX_PUBLIC_PLACES))
        .min(1, { message: '至少要勾一個名次' })
        .max(MAX_PUBLIC_PLACES)
        .refine((a) => new Set(a).size === a.length, { message: '名次不能重複' }),
    ])
    .optional(),
  /** 大隊接力：年級 → 每班幾人、各班棒子／號碼衣顏色（抽籤後在「抽籤分組」輸入；見 shared/competition.ts 的 bigRelayOf） */
  bigRelay: z
    .record(
      z.string().min(1).max(2),
      z.looseObject({
        count: z.number().int().min(1).max(60).optional(),
        colors: z
          .record(z.string().min(1).max(8), z.looseObject({ baton: z.string().max(12).optional(), bib: z.string().max(12).optional() }))
          .refine((r) => Object.keys(r).length <= 40, { message: '大隊接力顏色一個年級最多 40 班' })
          .optional(),
      }),
    )
    .refine((r) => Object.keys(r).length <= 12, { message: '大隊接力設定最多 12 個年級' })
    .optional(),
  /** 分隊接力（例 4×100 接力）各隊號碼背心顏色：抽籤格 id → 顏色（抽籤分組輸入；見 shared/competition.ts 的 relayBibsOf） */
  relayBibs: z
    .record(z.string().min(1).max(40), z.string().max(12))
    .refine((r) => Object.keys(r).length <= 600, { message: '接力背心顏色最多 600 隊' })
    .optional(),
  /** 賽前準備的組別（見 shared/prepTodos.ts；待辦本身存在 prep_todos 資料表） */
  prepGroups: prepGroupsSchema.optional(),
  /** 賽前準備：自動檢查改歸哪一組（檢查項目 → 組別 id，null = 管理組；沒列的用預設） */
  prepCheckGroups: prepCheckGroupsSchema.optional(),
  /** 分工：後台的工作由哪一組負責（工作 → 組別 id，null = 只有管理者；沒列的用預設，見 shared/staffJobs.ts） */
  staffJobs: staffJobsSchema.optional(),
  /** 大會紀錄（年級-項目-性別 → 紀錄；見 shared/meetRecords.ts） */
  meetRecords: meetRecordsSchema.optional(),
  /** 接近大會紀錄的標準（逼近、接近的百分比；見 shared/meetRecords.ts） */
  recordNear: recordNearSchema.optional(),
  /** 頒獎順序：梯次 → 單位 id 依序（見 shared/awardProgress.ts；P11） */
  awardOrder: awardOrderSchema.optional(),
  /** 頒獎人：梯次 → 例如「校長」（P11） */
  awardPresenters: awardPresentersSchema.optional(),
  /** 頒獎梯次的先後（臨時把整個梯次往後推；沒列的照賽程時間） */
  awardBatchOrder: awardBatchOrderSchema.optional(),
  /** 頒獎備忘：項目 id → 念完要做的事（像簡報的備忘稿） */
  awardNotes: awardNotesSchema.optional(),
  /** 司儀稿：比賽日 id → 每位主持人的稿 [{ id, name, text }]（舊資料是一段文字；P11） */
  awardScripts: awardScriptsSchema.optional(),
  /** 總錦標對導師隱藏（2026-12-16 使用者：提早知道就沒意義；管理者自己決定什麼時候關、什麼時候公布，關著時顯示「大會計算中」） */
  championHidden: z.boolean().optional(),
}).superRefine(sizeWithin(SETTINGS_MAX, '設定'));

export const projectDataSchema = z
  .looseObject({
    settings: projectSettingsSchema.optional(),
    venues: list(venueSchema, LIMITS.venues).default([]).superRefine(uniqueIds('venues')),
    dates: list(daySchema, LIMITS.dates).default([]).superRefine(uniqueIds('dates')),
    events: list(eventSchema, LIMITS.events).superRefine(uniqueIds('events')),
  })
  .superRefine((data, ctx) => {
    const slots = data.dates.flatMap((d) => d.commandSlots ?? []);
    uniqueIds<{ id: string }>('commandSlots')(slots, ctx);
    // 賽程指到不存在的比賽日或場地：存了也不會出現在畫面上，等於資料不見
    const dateIds = new Set(data.dates.map((d) => d.id));
    const venueIds = new Set(data.venues.map((v) => v.id));
    data.events.forEach((ev, i) => {
      if (ev.dateId && !dateIds.has(ev.dateId)) {
        ctx.addIssue({ code: 'custom', path: ['events', i, 'dateId'], message: '比賽日不存在（可能已被刪除）' });
      }
      (ev.venueIds ?? []).forEach((v, j) => {
        if (!venueIds.has(v)) {
          ctx.addIssue({ code: 'custom', path: ['events', i, 'venueIds', j], message: '場地不存在（可能已被刪除）' });
        }
      });
    });
  });

export type ProjectDataInput = z.input<typeof projectDataSchema>;

const FIELD_LABELS: Record<string, string> = {
  id: '編號',
  title: '名稱',
  startMin: '開始時間',
  endMin: '結束時間',
  actualStartMin: '實際開始時間',
  actualEndMin: '實際結束時間',
  checkInOffsetMin: '檢錄提早',
  checkInPlace: '檢錄地點',
  dateId: '比賽日',
  venueIds: '場地',
  referees: '裁判',
  role: '職務',
  name: '名稱',
  equipment: '器材',
  laneNote: '道次備註',
  attachments: '附件',
  dataUrl: '檔案',
  key: '檔案位置',
  label: '名稱',
  category: '分類',
  commandSlots: '司令台時段',
  staff: '人員',
  content: '內容',
};
const LIST_LABELS: Record<string, string> = { events: '賽程', venues: '場地', dates: '比賽日' };
const MAX_DESCRIBED = 5;

/** 錯誤位置的中文說法：events.3.endMin → 第 4 個賽程「60M」的結束時間 */
function describePath(path: PropertyKey[], data: unknown): string {
  if (!path.length) return '';
  const [head, index, ...rest] = path;
  const listLabel = typeof head === 'string' ? LIST_LABELS[head] : undefined;
  if (!listLabel) return path.map(String).join('.');
  if (typeof index !== 'number') return listLabel;
  const items = (data as Record<string, unknown> | null | undefined)?.[head as string];
  const item = (Array.isArray(items) ? items[index] : undefined) as { title?: unknown; name?: unknown; label?: unknown } | undefined;
  const nameOf = item?.title ?? item?.name ?? item?.label;
  const who = `第 ${index + 1} 個${listLabel}${typeof nameOf === 'string' && nameOf.trim() ? `「${nameOf.trim()}」` : ''}`;
  const field = rest
    .filter((p): p is string => typeof p === 'string')
    .map((p) => FIELD_LABELS[p] ?? p)
    .join('的');
  return field ? `${who}的${field}` : who;
}

/** 把 Zod 錯誤轉成一行中文訊息；有傳原始資料時寫出是哪一項（例如「第 4 個賽程「60M」的結束時間：結束時間早於開始時間」） */
export function describeIssues(error: z.ZodError, data?: unknown): string {
  const parts = error.issues.slice(0, MAX_DESCRIBED).map((i) => {
    const where = describePath(i.path, data);
    return where ? `${where}：${i.message}` : i.message;
  });
  if (error.issues.length > MAX_DESCRIBED) parts.push(`另外還有 ${error.issues.length - MAX_DESCRIBED} 個問題`);
  return parts.join('；');
}
