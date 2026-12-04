import { describe, expect, it } from 'vitest';
import { askAssistant, ASSISTANT_MODEL, type RunAi } from './assistant';

/** 假的 D1：只回這個專案的 settings_extra */
const fakeDb = (settings: Record<string, unknown> | null) =>
  ({
    prepare: () => ({ bind: () => ({ first: async () => (settings ? { settings_extra: JSON.stringify(settings) } : null) }) }),
  }) as unknown as D1Database;

/** 假的 Workers AI：記下送出的參數，回指定的內容（或丟錯誤） */
function fakeAi(response: unknown, error?: string) {
  const sent: { model: string; input: Record<string, unknown> }[] = [];
  const run: RunAi = async (model, input) => {
    sent.push({ model, input });
    if (error) throw new Error(error);
    return { response };
  };
  return { run, sent };
}

describe('AI 小助手（Worker，Cloudflare Workers AI）', () => {
  it('沒有 AI 綁定：503', async () => {
    expect(await askAssistant({ DB: fakeDb({}) }, 'p', '改全名')).toMatchObject({ ok: false, status: 503 });
  });

  it('送出現在的設定與要求（JSON 格式）；回傳檢查過的提案（不寫入）', async () => {
    const ai = fakeAi({ reply: '好', changes: [{ key: 'rosterNameMode', value_json: '"full"' }] });
    const r = await askAssistant({ DB: fakeDb({ rosterNameMode: 'mask' }) }, 'p', '學生姓名改全名', ai.run);
    expect(r).toEqual({
      ok: true,
      proposal: { reply: '好', changes: [{ key: 'rosterNameMode', label: '學生姓名顯示方式', before: 'mask', after: 'full' }], patch: { rosterNameMode: 'full' } },
    });
    const { model, input } = ai.sent[0];
    expect(model).toBe(ASSISTANT_MODEL);
    expect((input.response_format as { type: string }).type).toBe('json_schema');
    expect((input.messages as { content: string }[])[1].content).toContain('學生姓名改全名');
  });

  it('回答是字串（含 ```json）也看得懂', async () => {
    const text = '```json\n{"reply":"好","changes":[{"key":"homeView","value_json":"\\"grade\\""}]}\n```';
    const r = await askAssistant({ DB: fakeDb({}) }, 'p', '首頁先顯示年級', fakeAi(text).run);
    expect(r).toMatchObject({ ok: true, proposal: { patch: { homeView: 'grade' } } });
  });

  it('額度用完、連不上、格式壞掉、提案不合規則：回錯誤訊息', async () => {
    const env = { DB: fakeDb({}) };
    expect(await askAssistant(env, 'p', 'x', fakeAi(null, '4006: you have used up your daily free allocation of 10,000 neurons').run)).toMatchObject({
      ok: false,
      status: 429,
      message: expect.stringContaining('額度用完'),
    });
    expect(await askAssistant(env, 'p', 'x', fakeAi(null, 'network').run)).toMatchObject({ ok: false, status: 502 });
    expect(await askAssistant(env, 'p', 'x', fakeAi('不是 JSON').run)).toMatchObject({ ok: false, status: 502 });
    const bad = { reply: '', changes: [{ key: 'drawLanes', value_json: '99' }] };
    expect(await askAssistant(env, 'p', 'x', fakeAi(bad).run)).toMatchObject({ ok: false, status: 422 });
  });

  it('專案不存在：404', async () => {
    expect(await askAssistant({ DB: fakeDb(null) }, 'p', 'x', fakeAi({}).run)).toMatchObject({ ok: false, status: 404 });
  });
});
