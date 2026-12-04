import { describe, expect, it } from 'vitest';
import { ASSISTANT_OUTPUT_SCHEMA, ASSISTANT_SETTINGS, assistantSystemPrompt, assistantUserMessage, changeLines, checkProposal } from './assistant';

describe('AI 小助手：檢查提案', () => {
  it('清單內的設定：列出前後對照、產生要存的 patch；沒變的略過', () => {
    const p = checkProposal(
      { rosterNameMode: 'mask', meetName: '大灣國小運動會' },
      {
        reply: '改成顯示全名',
        changes: [
          { key: 'rosterNameMode', value_json: '"full"' },
          { key: 'meetName', value_json: '"大灣國小運動會"' },
        ],
      },
    );
    expect(p.reply).toBe('改成顯示全名');
    expect(p.changes).toEqual([{ key: 'rosterNameMode', label: '學生姓名顯示方式', before: 'mask', after: 'full' }]);
    expect(p.patch).toEqual({ rosterNameMode: 'full' });
  });

  it('"null" = 清掉回到預設；沒設定過的 before 是 null', () => {
    const p = checkProposal({ drawLanes: 6 }, { reply: '', changes: [{ key: 'drawLanes', value_json: 'null' }, { key: 'homeView', value_json: '"grade"' }] });
    expect(p.patch).toEqual({ drawLanes: null, homeView: 'grade' });
    expect(p.changes.map((c) => c.before)).toEqual([6, null]);
  });

  it('清單外的設定（例如積分規則）擋下', () => {
    expect(() => checkProposal({}, { reply: '', changes: [{ key: 'scoringRules', value_json: '[]' }] })).toThrow(/不在清單/);
  });

  it('值不合規則（每組 99 道、名稱太長、JSON 壞掉）擋下', () => {
    expect(() => checkProposal({}, { reply: '', changes: [{ key: 'drawLanes', value_json: '99' }] })).toThrow(/沒通過檢查/);
    expect(() => checkProposal({}, { reply: '', changes: [{ key: 'meetName', value_json: JSON.stringify('字'.repeat(41)) }] })).toThrow(/沒通過檢查/);
    expect(() => checkProposal({}, { reply: '', changes: [{ key: 'rosterNameMode', value_json: '{壞掉' }] })).toThrow(/格式不對/);
    expect(() => checkProposal({}, { reply: '', changes: [{ key: 'rosterNameMode', value_json: '"everyone"' }] })).toThrow(/沒通過檢查/);
    expect(() => checkProposal({}, { reply: '', changes: [{ key: 'rosterNameMode', value_json: 'everyone' }] })).toThrow(/沒通過檢查/);
  });

  it('免費模型常見的小錯：文字沒加引號、顯示設定只給部分欄位或填 null → 以現在的值為底', () => {
    expect(checkProposal({}, { reply: '', changes: [{ key: 'homeView', value_json: 'grade' }] }).patch).toEqual({ homeView: 'grade' });
    const current = { visibility: { teacher: { equipment: false, crew: false }, staff: { equipment: true } } };
    const p = checkProposal(current, { reply: '', changes: [{ key: 'visibility', value_json: JSON.stringify({ teacher: { equipment: true, crew: null }, staff: null }) }] });
    expect(p.patch).toEqual({ visibility: { teacher: { equipment: true, crew: false }, staff: { equipment: true } } });
    expect(changeLines(p.changes[0])).toEqual([['導師：器材', '看不到', '看得到']]);
  });

  it('沒有 changes（不能改、要問清楚）：只有回覆', () => {
    const p = checkProposal({}, { reply: '這要請開發的人處理', changes: [] });
    expect(p).toEqual({ reply: '這要請開發的人處理', changes: [], patch: {} });
  });

  it('提示與輸出格式：列出每個可改的設定；現在的值只帶清單內的', () => {
    const sys = assistantSystemPrompt();
    for (const s of ASSISTANT_SETTINGS) expect(sys).toContain(s.key);
    expect(ASSISTANT_OUTPUT_SCHEMA.properties.changes.items.properties.key.enum).toEqual(ASSISTANT_SETTINGS.map((s) => s.key));
    const msg = assistantUserMessage({ rosterNameMode: 'mask', classAreas: { '601': {} } }, '改全名');
    expect(msg).toContain('"rosterNameMode": "mask"');
    expect(msg).not.toContain('classAreas');
    expect(msg).toContain('改全名');
  });
});

describe('AI 小助手：畫面上的前後對照', () => {
  it('代碼寫成中文；顯示設定只列有變的欄位', () => {
    expect(changeLines({ key: 'rosterNameMode', label: '學生姓名顯示方式', before: 'mask', after: 'full' })).toEqual([['學生姓名顯示方式', '遮名（王○明）', '全名']]);
    expect(changeLines({ key: 'awardPlaces', label: '頒獎名單取前幾名', before: null, after: { all: 4 } })).toEqual([['頒獎名單取前幾名', '（預設）', '前 4 名']]);
    const vis = changeLines({
      key: 'visibility',
      label: '導師／工作人員看得到的欄位',
      before: { teacher: { equipment: false, crew: false }, staff: { equipment: true } },
      after: { teacher: { equipment: true, crew: false }, staff: { equipment: true } },
    });
    expect(vis).toEqual([['導師：器材', '看不到', '看得到']]);
  });
});
