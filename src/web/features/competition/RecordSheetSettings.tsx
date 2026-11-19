// 後台「設定」：活動名稱（settings.meetName；網站標題、各種表格和賽程表的抬頭）、田賽記錄表的規則文字。
// 輸入框離開（或按 Enter）時才存，打字到一半不會被別人的更新蓋掉。
import { useState, type KeyboardEvent } from 'react';
import {
  defaultFieldRuleText,
  FIELD_RULE_ITEMS,
  FIELD_RULE_TEXT_MAX,
  fieldRuleTextsOf,
  MEET_NAME_MAX,
  meetNameOf,
} from '@shared/competition';
import { useProject } from '../../stores/project';

const inputClass =
  'mt-1 block min-h-10 w-full rounded-lg border border-slate-300 px-2.5 text-sm font-normal text-slate-900';
const blurOnEnter = (e: KeyboardEvent<HTMLInputElement>) => e.key === 'Enter' && e.currentTarget.blur();

/** 活動名稱 */
export function MeetNameSettings() {
  const saved = useProject((s) => meetNameOf(s.settings));
  return <MeetNameInput key={saved} saved={saved} />;
}

function MeetNameInput({ saved }: { saved: string }) {
  const [value, setValue] = useState(saved);
  const commit = () => {
    const v = value.trim().slice(0, MEET_NAME_MAX);
    setValue(v);
    if (v !== saved) useProject.getState().updateSettings({ meetName: v || undefined });
  };
  return (
    <div className="space-y-2" data-testid="meet-name-settings">
      <label className="block">
        <span className="sr-only">活動名稱</span>
        <input
          value={value}
          maxLength={MEET_NAME_MAX}
          placeholder="大灣國小107週年校慶運動會"
          onChange={(e) => setValue(e.target.value)}
          onBlur={commit}
          onKeyDown={blurOnEnter}
          className={inputClass}
          data-testid="meet-name-input"
        />
      </label>
      <p className="text-xs text-slate-500">
        用在網站標題、各種表格和賽程表的抬頭，例如成績記錄表「大灣國小107週年校慶運動會60公尺決賽記錄表」。每個學校填自己的；沒填就用系統的通用名稱。
      </p>
    </div>
  );
}

/** 田賽記錄表規則（一個項目一格；空白 = 預設） */
export function FieldRuleSettings() {
  const texts = fieldRuleTextsOf(useProject((s) => s.settings));
  return (
    <div className="space-y-3" data-testid="field-rule-settings">
      <p className="text-xs text-slate-500">
        印在田賽記錄表標題下一行，後面接場地。空白用預設；寫 {'{N}'}{' '}
        會換成取幾名（依該項目的積分規則），例如「熱身試擲1次，正式比賽擲3次，取{'{N}'}名。」。
      </p>
      <ul className="grid gap-2 sm:grid-cols-2">
        {FIELD_RULE_ITEMS.map((item) => (
          <FieldRuleInput
            key={`${item}|${texts[item] ?? ''}`}
            item={item}
            saved={texts[item] ?? ''}
            all={texts}
          />
        ))}
      </ul>
    </div>
  );
}

function FieldRuleInput({ item, saved, all }: { item: string; saved: string; all: Record<string, string> }) {
  const [value, setValue] = useState(saved);
  const commit = () => {
    const v = value.trim().slice(0, FIELD_RULE_TEXT_MAX);
    setValue(v);
    if (v === saved) return;
    const next = { ...all };
    if (v) next[item] = v;
    else delete next[item];
    useProject.getState().updateSettings({ fieldRuleTexts: Object.keys(next).length ? next : undefined });
  };
  return (
    <li>
      <label className="block text-xs font-semibold text-slate-600">
        {item}
        <input
          value={value}
          maxLength={FIELD_RULE_TEXT_MAX}
          placeholder={defaultFieldRuleText(item)}
          onChange={(e) => setValue(e.target.value)}
          onBlur={commit}
          onKeyDown={blurOnEnter}
          className={inputClass}
          data-testid="field-rule-input"
          data-item={item}
        />
      </label>
    </li>
  );
}
