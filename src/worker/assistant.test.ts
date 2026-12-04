import { describe, expect, it } from 'vitest';
import { askAssistant } from './assistant';

/** 假的 D1：只回這個專案的 settings_extra */
const fakeDb = (settings: Record<string, unknown> | null) =>
  ({
    prepare: () => ({ bind: () => ({ first: async () => (settings ? { settings_extra: JSON.stringify(settings) } : null) }) }),
  }) as unknown as D1Database;

/** 假的 Claude：記下送出的參數，回指定的內容 */
function fakeClient(reply: { stop_reason?: string; text: string }) {
  const sent: Record<string, unknown>[] = [];
  const make = () =>
    ({
      beta: {
        messages: {
          create: async (params: Record<string, unknown>) => {
            sent.push(params);
            return { stop_reason: reply.stop_reason ?? 'end_turn', content: [{ type: 'text', text: reply.text }] };
          },
        },
      },
    }) as never;
  return { make, sent };
}

describe('AI 小助手（Worker）', () => {
  it('沒有金鑰：503，不呼叫 AI', async () => {
    const c = fakeClient({ text: '{}' });
    const r = await askAssistant({ DB: fakeDb({}) }, 'p', '改全名', c.make);
    expect(r).toEqual({ ok: false, status: 503, message: expect.stringContaining('ANTHROPIC_API_KEY') });
    expect(c.sent).toHaveLength(0);
  });

  it('送出現在的設定與要求；回傳檢查過的提案（不寫入）', async () => {
    const c = fakeClient({ text: JSON.stringify({ reply: '好', changes: [{ key: 'rosterNameMode', value_json: '"full"' }] }) });
    const r = await askAssistant({ DB: fakeDb({ rosterNameMode: 'mask' }), ANTHROPIC_API_KEY: 'k' }, 'p', '學生姓名改全名', c.make);
    expect(r).toEqual({
      ok: true,
      proposal: { reply: '好', changes: [{ key: 'rosterNameMode', label: '學生姓名顯示方式', before: 'mask', after: 'full' }], patch: { rosterNameMode: 'full' } },
    });
    const p = c.sent[0] as { model: string; output_config: { format: { type: string } }; messages: { content: string }[] };
    expect(p.model).toBe('claude-opus-5-5');
    expect(p.output_config.format.type).toBe('json_schema');
    expect(p.messages[0].content).toContain('學生姓名改全名');
  });

  it('AI 拒絕、格式壞掉、提案不合規則：回錯誤訊息', async () => {
    const env = { DB: fakeDb({}), ANTHROPIC_API_KEY: 'k' };
    expect((await askAssistant(env, 'p', 'x', fakeClient({ stop_reason: 'refusal', text: '' }).make)).ok).toBe(false);
    expect(await askAssistant(env, 'p', 'x', fakeClient({ text: '不是 JSON' }).make)).toMatchObject({ ok: false, status: 502 });
    const bad = JSON.stringify({ reply: '', changes: [{ key: 'drawLanes', value_json: '99' }] });
    expect(await askAssistant(env, 'p', 'x', fakeClient({ text: bad }).make)).toMatchObject({ ok: false, status: 422 });
  });

  it('專案不存在：404', async () => {
    expect(await askAssistant({ DB: fakeDb(null), ANTHROPIC_API_KEY: 'k' }, 'p', 'x', fakeClient({ text: '{}' }).make)).toMatchObject({ ok: false, status: 404 });
  });
});
