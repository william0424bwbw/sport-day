// AI 小助手：POST /api/projects/:id/assistant { message }（限管理者）
// 讀現在的設定 → 問 AI 要改哪些（只提案，不寫入）→ 檢查後回傳前後對照；管理者在畫面上按確定，前端才用一般存檔流程寫入。
// AI 用 Cloudflare Workers AI（wrangler.jsonc 的 ai 綁定，使用者 12/4 決定不付費）：免費額度每天 10,000 neurons，
// 一次大約 80（約每天 120 次）；用完當天回錯誤、不會扣錢，台灣時間早上 8 點（UTC 0 點）重算。
import {
  ASSISTANT_OUTPUT_SCHEMA,
  assistantSystemPrompt,
  assistantUserMessage,
  checkProposal,
  type AssistantProposal,
} from '../shared/assistant.ts';

/** 12/4 比較過 llama-3.3-70b（常回英文、不提出修改）、mistral-small-3.1（格式偶爾壞、慢）、gemma-3（帳號不能用）：這個中文最穩 */
export const ASSISTANT_MODEL = '@cf/openai/gpt-oss-120b';
export const MAX_ASSISTANT_MESSAGE = 500;

export type AssistantResult = { ok: true; proposal: AssistantProposal } | { ok: false; status: number; message: string };

/** 呼叫 AI（測試時換成假的） */
export type RunAi = (model: string, input: Record<string, unknown>) => Promise<unknown>;

async function currentSettings(db: D1Database, projectId: string): Promise<Record<string, unknown> | null> {
  const row = await db.prepare('SELECT settings_extra FROM projects WHERE id = ?1').bind(projectId).first<{ settings_extra: string | null }>();
  if (!row) return null;
  try {
    const parsed: unknown = row.settings_extra ? JSON.parse(row.settings_extra) : {};
    return parsed && typeof parsed === 'object' && !Array.isArray(parsed) ? (parsed as Record<string, unknown>) : {};
  } catch {
    return {};
  }
}

/** Workers AI 回的 response 可能是物件（JSON mode）或字串（有時包在 ```json 裡）；有些模型用 OpenAI 格式（choices[0].message.content） */
function parseOutput(out: unknown): unknown {
  const o = out as { response?: unknown; choices?: { message?: { content?: unknown } }[] } | null;
  const res = o?.response ?? o?.choices?.[0]?.message?.content;
  if (res && typeof res === 'object') return res;
  if (typeof res !== 'string') throw new Error('no response');
  const text = res.trim().replace(/^```(?:json)?\s*/i, '').replace(/\s*```$/, '');
  return JSON.parse(text);
}

export async function askAssistant(env: { DB: D1Database; AI?: Ai }, projectId: string, message: string, runAi?: RunAi): Promise<AssistantResult> {
  const run: RunAi | undefined = runAi ?? (env.AI ? (model, input) => env.AI!.run(model as never, input as never) : undefined);
  if (!run) return { ok: false, status: 503, message: '這個網站沒有開 AI（wrangler.jsonc 的 ai 綁定）' };
  const current = await currentSettings(env.DB, projectId);
  if (!current) return { ok: false, status: 404, message: '雲端還沒有這個運動會的資料' };

  let out: unknown;
  try {
    out = await run(ASSISTANT_MODEL, {
      messages: [
        { role: 'system', content: assistantSystemPrompt() },
        { role: 'user', content: assistantUserMessage(current, message) },
      ],
      response_format: { type: 'json_schema', json_schema: ASSISTANT_OUTPUT_SCHEMA },
      max_tokens: 1500,
      temperature: 0.2,
    });
  } catch (err) {
    const text = err instanceof Error ? err.message : String(err);
    // 免費額度用完（4006）、太多人同時用
    if (/4006|neuron|daily|quota|limit/i.test(text)) return { ok: false, status: 429, message: '今天的免費 AI 額度用完了，明天早上 8 點後再試' };
    if (/JSON Mode/i.test(text)) return { ok: false, status: 502, message: 'AI 沒照格式回答，請換個說法再試一次' };
    return { ok: false, status: 502, message: 'AI 服務暫時連不上，請再試一次' };
  }
  let raw: unknown;
  try {
    raw = parseOutput(out);
  } catch {
    return { ok: false, status: 502, message: 'AI 回答的格式不對，請再試一次' };
  }
  try {
    return { ok: true, proposal: checkProposal(current, raw) };
  } catch (err) {
    return { ok: false, status: 422, message: err instanceof Error ? err.message : '提案沒通過檢查' };
  }
}
