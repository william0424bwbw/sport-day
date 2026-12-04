// AI 小助手：POST /api/projects/:id/assistant { message }（限管理者）
// 讀現在的設定 → 問 Claude 要改哪些（只提案，不寫入）→ 檢查後回傳前後對照；管理者在畫面上按確定，前端才用一般存檔流程寫入。
// 金鑰 ANTHROPIC_API_KEY 放 .dev.vars／Secrets（沒設定時回 503）。費用：一次大約幾千個 token。
import Anthropic from '@anthropic-ai/sdk';
import {
  ASSISTANT_OUTPUT_SCHEMA,
  assistantSystemPrompt,
  assistantUserMessage,
  checkProposal,
  type AssistantProposal,
} from '../shared/assistant.ts';

export const ASSISTANT_MODEL = 'claude-opus-5-5';
export const MAX_ASSISTANT_MESSAGE = 500;

export type AssistantResult = { ok: true; proposal: AssistantProposal } | { ok: false; status: number; message: string };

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

export async function askAssistant(
  env: { DB: D1Database; ANTHROPIC_API_KEY?: string },
  projectId: string,
  message: string,
  makeClient: (apiKey: string) => Pick<Anthropic, 'beta'> = (apiKey) => new Anthropic({ apiKey, maxRetries: 1, timeout: 60_000 }),
): Promise<AssistantResult> {
  if (!env.ANTHROPIC_API_KEY) return { ok: false, status: 503, message: '還沒設定 AI 金鑰（ANTHROPIC_API_KEY）' };
  const current = await currentSettings(env.DB, projectId);
  if (!current) return { ok: false, status: 404, message: '雲端還沒有這個運動會的資料' };

  let response: Anthropic.Beta.BetaMessage;
  try {
    response = await makeClient(env.ANTHROPIC_API_KEY).beta.messages.create({
      model: ASSISTANT_MODEL,
      max_tokens: 16000,
      // 被安全機制擋下時，由伺服器自動換模型重試
      betas: ['server-side-fallback-2026-07-01'],
      fallbacks: 'default',
      system: [{ type: 'text', text: assistantSystemPrompt(), cache_control: { type: 'ephemeral' } }],
      output_config: { effort: 'low', format: { type: 'json_schema', schema: ASSISTANT_OUTPUT_SCHEMA as unknown as Record<string, unknown> } },
      messages: [{ role: 'user', content: assistantUserMessage(current, message) }],
    });
  } catch (err) {
    if (err instanceof Anthropic.AuthenticationError) return { ok: false, status: 503, message: 'AI 金鑰不對，請重新設定' };
    if (err instanceof Anthropic.RateLimitError) return { ok: false, status: 429, message: 'AI 現在太忙，請過一下再試' };
    if (err instanceof Anthropic.APIError) return { ok: false, status: 502, message: `AI 服務出錯（${err.status ?? '連不上'}），請再試一次` };
    throw err;
  }
  if (response.stop_reason === 'refusal') return { ok: false, status: 422, message: 'AI 不處理這個要求，請換個說法' };
  if (response.stop_reason === 'max_tokens') return { ok: false, status: 502, message: 'AI 回答太長被截斷，請把要求拆小一點' };
  const text = response.content.find((b): b is Anthropic.Beta.BetaTextBlock => b.type === 'text')?.text ?? '';
  let raw: unknown;
  try {
    raw = JSON.parse(text);
  } catch {
    return { ok: false, status: 502, message: 'AI 回答的格式不對，請再試一次' };
  }
  try {
    return { ok: true, proposal: checkProposal(current, raw) };
  } catch (err) {
    return { ok: false, status: 422, message: err instanceof Error ? err.message : '提案沒通過檢查' };
  }
}
