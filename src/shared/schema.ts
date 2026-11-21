import { z } from 'zod';
import { MAX_AWARD_PLACES } from './competition';
import { CHECK_IN_PLACE_MAX, MARKER_R_MAX, MARKER_R_MIN } from './venueInfo';

// Zod schema：Worker 檢查 PUT 內容、前端檢查匯入的 JSON。
// 一律 .passthrough() / looseObject：保留資料表沒有對應欄位的屬性（存進 extra），不丟資料。

const id = z.union([z.string().min(1), z.number()]).transform(String);
const num = z.number().finite();

/** 校園地圖上的圈（見 shared/venueInfo.ts） */
export const mapMarkerSchema = z.looseObject({
  mapId: z.string().min(1).max(64),
  x: num.min(0).max(1),
  y: num.min(0).max(1),
  r: num.min(MARKER_R_MIN).max(MARKER_R_MAX),
});

export const venueSchema = z.looseObject({
  id,
  name: z.string().optional(),
  subtitle: z.string().optional(),
  checkInPlace: z.string().max(CHECK_IN_PLACE_MAX).optional(),
  mapMarker: mapMarkerSchema.optional(),
  checkInMarker: mapMarkerSchema.optional(),
});

export const commandSlotSchema = z.looseObject({
  id,
  type: z.string().optional(),
  startMin: num.optional(),
  endMin: num.optional(),
  staff: z.string().optional(),
  content: z.string().optional(),
});

export const daySchema = z.looseObject({
  id,
  label: z.string().optional(),
  category: z.string().optional(),
  commandDeckEnabled: z.boolean().optional(),
  generalStaff: z
    .looseObject({
      hosts: z.string().optional(),
      recorders: z.string().optional(),
      stageControl: z.string().optional(),
    })
    .optional(),
  commandSlots: z.array(commandSlotSchema).optional(),
});

export const refereeSchema = z.looseObject({
  role: z.string().optional(),
  name: z.string().optional(),
});

export const attachmentSchema = z.looseObject({
  name: z.string().optional(),
  type: z.string().optional(),
  dataUrl: z.string().optional(),
});

export const eventSchema = z.looseObject({
  id,
  dateId: z.string().optional(),
  venueIds: z.array(z.string()).optional(),
  startMin: num.optional(),
  endMin: num.optional(),
  checkInOffsetMin: num.optional(),
  checkInPlace: z.string().max(CHECK_IN_PLACE_MAX).optional(),
  checkInMarker: mapMarkerSchema.optional(),
  linkPrev: z.boolean().optional(),
  title: z.string().optional(),
  color: z.string().optional(),
  referees: z.array(refereeSchema).optional(),
  volunteerCount: num.optional(),
  volunteerTask: z.string().optional(),
  studentCount: num.optional(),
  studentTask: z.string().optional(),
  equipment: z.array(z.string()).optional(),
  laneNote: z.string().optional(),
  attachments: z.array(attachmentSchema).optional(),
  actualStartMin: num.nullable().optional(),
  actualEndMin: num.nullable().optional(),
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

export const projectSettingsSchema = z.looseObject({
  contact: z.string().max(200).optional(),
  /** 器材的位置積木（見 shared/equipment.ts）：名稱不能有全形冒號（冒號用來分開位置和器材） */
  equipmentLocations: z
    .array(z.string().min(1).max(40).refine((s) => !s.includes('：'), { message: '位置名稱不能有「：」' }))
    .max(30)
    .optional(),
  announcements: z.array(announcementSchema).max(30).optional(),
  /** 各年級班級數（見 shared/competition.ts） */
  classCounts: z.record(z.string().max(2), z.number().int().min(0).max(30)).optional(),
  /** 老師看到的學生姓名：全名、遮名、不顯示（見 shared/roster.ts） */
  rosterNameMode: z.enum(['full', 'mask', 'hidden']).optional(),
  homeView: z.enum(['auto', 'grade', 'today']).optional(),
  /** 抽籤分組：每組幾道（見 shared/draw.ts） */
  drawLanes: z.number().int().min(1).max(12).optional(),
  /** 積分規則：每個名次幾分 */
  scoringRules: z
    .array(
      z.looseObject({
        id: z.string().min(1).max(64),
        label: z.string().max(60),
        points: z.array(z.number().min(0).max(1000)).max(12),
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
    })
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
});

export const projectDataSchema = z
  .looseObject({
    settings: projectSettingsSchema.optional(),
    venues: z.array(venueSchema).default([]).superRefine(uniqueIds('venues')),
    dates: z.array(daySchema).default([]).superRefine(uniqueIds('dates')),
    events: z.array(eventSchema).superRefine(uniqueIds('events')),
  })
  .superRefine((data, ctx) => {
    const slots = data.dates.flatMap((d) => d.commandSlots ?? []);
    uniqueIds<{ id: string }>('commandSlots')(slots, ctx);
  });

export type ProjectDataInput = z.input<typeof projectDataSchema>;

/** 把 Zod 錯誤轉成一行中文訊息 */
export function describeIssues(error: z.ZodError): string {
  return error.issues.map((i) => (i.path.length ? `${i.path.join('.')}：${i.message}` : i.message)).join('；');
}
