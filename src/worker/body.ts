// 讀取 JSON 請求內容：先擋太大的請求（413），再解析 JSON（400），最後用 Zod schema 檢查（400）。
// 所有寫入路由都經過這裡，錯誤格式一致：{ error, message }。
import type { z } from 'zod';
import { describeIssues } from '../shared/schema.ts';

/** 各種請求內容的大小上限（bytes） */
export const BODY_LIMITS = {
  /** 整份賽程：D1 一個參數最多 2MB（db.ts 把整份 JSON 當一個參數寫入） */
  project: 2_000_000,
  /** 名單：最多 5000 筆，正式資料 976 筆約 143KB */
  roster: 1_000_000,
  /** 抽籤、成績：一個年級／一個單位 */
  draws: 256_000,
  results: 256_000,
  /** 公布、改名稱、密碼這類小請求 */
  small: 4_000,
} as const;

const json = (data: unknown, status: number) =>
  new Response(JSON.stringify(data), { status, headers: { 'Content-Type': 'application/json; charset=utf-8' } });

const tooLarge = (max: number) =>
  json({ error: 'too_large', message: `資料太大（上限 ${(max / 1_000_000).toFixed(1)} MB），請減少附件或分開存` }, 413);

/** 讀 JSON：太大回 413、不是 JSON 回 400；成功回傳 { body } */
export async function readJsonBody(request: Request, maxBytes: number): Promise<{ body: unknown } | Response> {
  const declared = Number(request.headers.get('Content-Length') ?? 0);
  if (declared > maxBytes) return tooLarge(maxBytes);
  const buf = await request.arrayBuffer();
  if (buf.byteLength > maxBytes) return tooLarge(maxBytes);
  try {
    return { body: JSON.parse(new TextDecoder().decode(buf)) as unknown };
  } catch {
    return json({ error: 'bad_json', message: '資料格式不對（不是 JSON）' }, 400);
  }
}

/**
 * 讀 JSON 並用 schema 檢查；不合格回傳錯誤回應。
 * message 可以自訂（例如「密碼需要 6～64 個字」），沒給就用 describeIssues 寫出哪裡不對。
 */
export async function parseJsonBody<S extends z.ZodType>(
  request: Request,
  schema: S,
  maxBytes: number,
  message?: string,
): Promise<{ data: z.output<S>; raw: unknown } | Response> {
  const read = await readJsonBody(request, maxBytes);
  if (read instanceof Response) return read;
  const parsed = schema.safeParse(read.body);
  if (!parsed.success) {
    return json({ error: 'invalid_payload', message: message ?? describeIssues(parsed.error, read.body) }, 400);
  }
  return { data: parsed.data, raw: read.body };
}
