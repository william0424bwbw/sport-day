// AI 小助手（後台，限管理者）：管理者打字說要改什麼 → AI 提出「改哪些設定」→ 畫面列出前後對照 → 管理者按確定才存。
// 只能改這裡列出的設定（顯示方式這類），不改賽程、名單、成績，也不改程式；存檔走一般的存檔流程，所以有版本紀錄可以還原。
// 這個檔案是純函式：設定清單（給 AI 看的說明）＋檢查 AI 的提案（前端、Worker、測試共用）。
import { projectSettingsSchema } from './schema';
import { VISIBILITY_FIELDS } from './visibility';

export interface AssistantSetting {
  key: string;
  label: string;
  /** 給 AI 看的說明：值的格式、可以填什麼 */
  help: string;
  /** 畫面上的值怎麼寫（代碼 → 中文） */
  values?: Record<string, string>;
}

const visibilityHelp = `物件 { teacher: {欄位: true/false}, staff: {欄位: true/false} }。teacher = 導師，staff = 工作人員（管理者一律看得到全部）。欄位：${VISIBILITY_FIELDS.map((f) => `${f.id}（${f.label}）`).join('、')}。只寫要改的欄位就好，例如 { "teacher": { "equipment": true } }（沒寫的欄位保留現在的值）。`;

/** 小助手可以改的設定（第一版：顯示設定）。之後要開放更多，在這裡加一筆 */
export const ASSISTANT_SETTINGS: AssistantSetting[] = [
  {
    key: 'rosterNameMode',
    label: '學生姓名顯示方式',
    help: '"full"（全名）、"mask"（遮名，王○明）、"hidden"（不顯示）。只影響導師、沒登入的人看到的名單；管理者和工作人員用的表格一律全名。',
    values: { full: '全名', mask: '遮名（王○明）', hidden: '不顯示' },
  },
  { key: 'visibility', label: '導師／工作人員看得到的欄位', help: visibilityHelp },
  {
    key: 'homeView',
    label: '首頁先顯示',
    help: '"auto"（運動會當天顯示今天，其他時候顯示年級賽程）、"grade"（年級賽程）、"today"（今天）。',
    values: { auto: '自動（當天顯示今天）', grade: '年級賽程', today: '今天' },
  },
  { key: 'meetName', label: '大會名稱', help: '字串，最多 40 字，成績記錄表、檢錄名單標題的開頭，例如「大灣國小108周年校慶運動會」。' },
  {
    key: 'fieldRuleTexts',
    label: '田賽記錄表的規則文字',
    help: '物件 { 項目名稱: 規則文字 }，規則文字最多 60 字，{N} 會換成取幾名。例如 { "跳遠": "每人試跳三次，取最佳成績，取前{N}名" }。',
  },
  { key: 'drawLanes', label: '抽籤分組每組幾道', help: '整數 1～12。' },
  { key: 'awardPlaces', label: '頒獎名單取前幾名', help: '物件 { all: 整數 1～8 }（全部項目取前幾名）。' },
];

const ALLOWED = new Map(ASSISTANT_SETTINGS.map((s) => [s.key, s]));

/** AI 回的格式（structured outputs 的 JSON schema；值用 JSON 字串，因為每個設定的形狀不同） */
export const ASSISTANT_OUTPUT_SCHEMA = {
  type: 'object',
  additionalProperties: false,
  required: ['reply', 'changes'],
  properties: {
    reply: { type: 'string', description: '給管理者看的一兩句話（繁體中文）：要改什麼，或為什麼不能改。' },
    changes: {
      type: 'array',
      items: {
        type: 'object',
        additionalProperties: false,
        required: ['key', 'value_json'],
        properties: {
          key: { type: 'string', enum: ASSISTANT_SETTINGS.map((s) => s.key) },
          value_json: { type: 'string', description: '新的值，JSON 格式；"null" = 清掉、回到預設。' },
        },
      },
    },
  },
} as const;

export interface AssistantChange {
  key: string;
  label: string;
  before: unknown;
  after: unknown;
}

export interface AssistantProposal {
  reply: string;
  changes: AssistantChange[];
  /** 要存的設定（key → 新的值；null = 清掉） */
  patch: Record<string, unknown>;
}

/** 系統提示：固定的部分（說明＋可以改的設定），放最前面方便快取 */
export function assistantSystemPrompt(): string {
  return [
    '你是小學運動會排程系統的「AI 小助手」，幫管理者改系統的顯示設定。一律用繁體中文、口語、簡短回答。',
    '你只能改下面列出的設定。管理者的要求如果是：改賽程時間、名單、成績、版面樣式、新功能、程式錯誤，或任何清單外的事，changes 留空，reply 說明這要請開發的人（Claude Code）處理，並簡短說明原因。',
    'reply 用「要把…改成…」的說法（管理者按確定後才會真的改，不要說「已經改好」）。只改管理者要求的部分，不要順便改別的。沒有變化的設定不要放進 changes。看不懂要求時，changes 留空，在 reply 問清楚。',
    '',
    '可以改的設定：',
    ...ASSISTANT_SETTINGS.map((s) => `- ${s.key}（${s.label}）：${s.help}`),
  ].join('\n');
}

/** 使用者訊息：現在的設定值＋管理者的要求 */
export function assistantUserMessage(current: Record<string, unknown>, request: string): string {
  const now = Object.fromEntries(ASSISTANT_SETTINGS.map((s) => [s.key, current[s.key] ?? null]));
  return `現在的設定（null = 沒設定、用預設）：\n${JSON.stringify(now, null, 2)}\n\n管理者的要求：\n${request}`;
}

const same = (a: unknown, b: unknown) => JSON.stringify(a ?? null) === JSON.stringify(b ?? null);

/**
 * 顯示設定：AI 只給要改的欄位、或把沒提到的欄位填成 null 時，以現在的值為底，只蓋上 true/false 的欄位
 * （免費的 Workers AI 模型常把沒提到的欄位填 null，12/4 測試時發現）
 */
function mergeVisibility(current: unknown, value: unknown): unknown {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return value;
  const base = (current && typeof current === 'object' ? current : {}) as Record<string, Record<string, boolean> | undefined>;
  const out: Record<string, Record<string, boolean>> = {};
  for (const role of ['teacher', 'staff']) {
    const fields = { ...(base[role] ?? {}) };
    const given = (value as Record<string, unknown>)[role];
    if (given && typeof given === 'object') {
      for (const [k, v] of Object.entries(given as Record<string, unknown>)) if (typeof v === 'boolean') fields[k] = v;
    }
    if (Object.keys(fields).length) out[role] = fields;
  }
  return out;
}

/**
 * 檢查 AI 的提案：只收清單內的設定、JSON 要能解析、合併後整份設定要通過檢查。
 * 不合格就丟出錯誤（訊息給管理者看）；沒有變化的項目略過。
 */
export function checkProposal(current: Record<string, unknown>, raw: unknown): AssistantProposal {
  const out = raw as { reply?: unknown; changes?: unknown };
  const reply = typeof out?.reply === 'string' ? out.reply.slice(0, 1000) : '';
  const list = Array.isArray(out?.changes) ? out.changes : [];
  const patch: Record<string, unknown> = {};
  const changes: AssistantChange[] = [];
  for (const c of list.slice(0, ASSISTANT_SETTINGS.length)) {
    const key = (c as { key?: unknown })?.key;
    const valueJson = (c as { value_json?: unknown })?.value_json;
    const def = typeof key === 'string' ? ALLOWED.get(key) : undefined;
    if (!def) throw new Error(`小助手想改不在清單裡的設定（${String(key)}），已擋下`);
    let value: unknown;
    try {
      value = JSON.parse(String(valueJson));
    } catch {
      // 文字忘了加引號（例如 grade、全名）：當成文字；物件、陣列壞掉才擋下（之後整份設定還會再檢查一次）
      const text = String(valueJson ?? '').trim();
      if (!text || /^[[{"]/.test(text)) throw new Error(`小助手給的「${def.label}」格式不對，已擋下`);
      value = text;
    }
    if (def.key === 'visibility') value = mergeVisibility(current.visibility, value);
    if (same(current[def.key], value)) continue;
    patch[def.key] = value;
    changes.push({ key: def.key, label: def.label, before: current[def.key] ?? null, after: value });
  }
  const next: Record<string, unknown> = { ...current };
  for (const [k, v] of Object.entries(patch)) {
    if (v === null) delete next[k];
    else next[k] = v;
  }
  const checked = projectSettingsSchema.safeParse(next);
  if (!checked.success) throw new Error(`小助手提出的設定沒通過檢查：${checked.error.issues[0]?.message ?? '格式不對'}`);
  return { reply, changes, patch };
}

const ROLE_LABEL: Record<string, string> = { teacher: '導師', staff: '工作人員' };
const FIELD_LABEL: Record<string, string> = Object.fromEntries(VISIBILITY_FIELDS.map((f) => [f.id, f.label]));

/** 一個值寫成中文（null = 預設） */
function valueText(key: string, v: unknown): string {
  if (v === null || v === undefined) return '（預設）';
  const named = typeof v === 'string' ? ALLOWED.get(key)?.values?.[v] : undefined;
  if (named) return named;
  if (typeof v === 'string' || typeof v === 'number') return String(v);
  if (key === 'awardPlaces' && typeof (v as { all?: unknown }).all === 'number') return `前 ${(v as { all: number }).all} 名`;
  return JSON.stringify(v);
}

/**
 * 畫面上的前後對照，一行一個：[項目, 之前, 之後]。
 * 顯示設定（導師／工作人員看得到的欄位）只列有變的欄位，例如 ["導師：器材", "看不到", "看得到"]。
 */
export function changeLines(c: AssistantChange): [string, string, string][] {
  if (c.key === 'visibility') {
    const before = (c.before ?? {}) as Record<string, Record<string, boolean>>;
    const after = (c.after ?? {}) as Record<string, Record<string, boolean>>;
    const lines: [string, string, string][] = [];
    for (const role of ['teacher', 'staff']) {
      for (const f of VISIBILITY_FIELDS) {
        const b = before[role]?.[f.id];
        const a = after[role]?.[f.id];
        if (a === undefined || a === b) continue;
        const text = (x: boolean | undefined) => (x === undefined ? '（預設）' : x ? '看得到' : '看不到');
        lines.push([`${ROLE_LABEL[role]}：${FIELD_LABEL[f.id]}`, text(b), text(a)]);
      }
    }
    if (lines.length) return lines;
  }
  if (c.key === 'fieldRuleTexts' && c.after && typeof c.after === 'object') {
    const before = (c.before ?? {}) as Record<string, string>;
    const lines = Object.entries(c.after as Record<string, string>)
      .filter(([k, v]) => before[k] !== v)
      .map(([k, v]): [string, string, string] => [`${c.label}：${k}`, before[k] ?? '（預設）', v]);
    if (lines.length) return lines;
  }
  return [[c.label, valueText(c.key, c.before), valueText(c.key, c.after)]];
}
