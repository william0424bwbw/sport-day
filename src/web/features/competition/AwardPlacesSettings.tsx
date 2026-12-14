// 後台「系統」：頒獎名單取前幾名（settings.awardPlaces）。
// 沒設定 = 跟該項目的積分規則名次數一樣（例如 7, 5, 4, 3, 2, 1 → 前 6 名）。
// 可以設全部項目，也可以依積分規則或依項目改；項目 → 積分規則 → 全部 → 積分規則名次數（見 shared/competition.ts 的 awardPlacesFor）。
// 只影響頒獎名單和成績公告列到第幾名，不影響積分。
import { ChevronDown } from 'lucide-react';
import {
  awardPlacesOf,
  awardPlacesSetting,
  MAX_AWARD_PLACES,
  scoringRulesOf,
  type AwardPlacesConfig,
} from '@shared/competition';
import { awardPlacesOfUnit } from '@shared/results';
import { RESULT_ITEMS } from '@shared/resultTypes';
import { useProject } from '../../stores/project';

const PLACE_OPTIONS = Array.from({ length: MAX_AWARD_PLACES }, (_, i) => i + 1);

const selectClass =
  'block min-h-11 w-full rounded-lg border border-slate-300 bg-white px-2.5 text-base font-normal text-slate-900 sm:text-sm';

const save = (c: AwardPlacesConfig) => useProject.getState().updateSettings({ awardPlaces: awardPlacesSetting(c) });

/** 一個 Record 設定或清除一個 key */
const withKey = (r: Record<string, number>, key: string, v: number | undefined) => {
  const next = { ...r };
  if (v === undefined) delete next[key];
  else next[key] = v;
  return next;
};

export function AwardPlacesSettings() {
  const settings = useProject((s) => s.settings);
  const rules = scoringRulesOf(settings);
  const config = awardPlacesOf(settings);
  const customCount = Object.keys(config.byRule).length + Object.keys(config.byItem).length;

  // 「跟上面」時實際是幾名
  const ruleDefault = (points: number) => config.all ?? points;
  const itemDefault = (item: string) => awardPlacesOfUnit({ item }, null, rules, { ...config, byItem: {} });

  return (
    <div className="space-y-3" data-testid="award-places-settings">
      <p className="text-sm text-slate-600">
        頒獎名單和成績公告要列到第幾名。沒改的話，跟積分規則的名次數一樣（例如 7, 5, 4, 3, 2, 1 有 6 個分數，就列前 6 名）。
      </p>
      <p className="rounded-xl bg-amber-50 px-3 py-2 text-sm text-amber-900">
        這裡設的是「名單列幾名」，不是「上台領獎幾名」。例如田賽上台領獎是前三名，名單還是可以列到第六名，名單上不會標誰要上台。
        只影響名單，積分還是照積分規則算；超過積分規則名次的人不加分，得分欄顯示「—」。
      </p>

      <label className="flex min-h-11 cursor-pointer items-start gap-2 rounded-xl border border-slate-200 bg-white px-3 py-2 text-sm text-slate-800">
        <input
          type="checkbox"
          checked={!config.unlocked}
          onChange={(e) => save({ ...config, unlocked: !e.target.checked || undefined })}
          className="mt-0.5 size-4 shrink-0"
          data-testid="award-places-lock"
        />
        <span>
          <span className="font-bold">鎖定：決賽名次只排到上面設定的名次（建議）</span>
          <span className="block text-xs text-slate-500">
            例如前 6 名：成績登錄自動排到第 6 名，之後的人不排名次，手動也不能填。同分照常並列（第 5 名兩人並列就沒有第 6 名；第 6 名三人並列就三個第 6 名）。
            不勾 = 名次排到最後一名。預賽不受影響（晉級要用全部名次）。
          </span>
        </span>
      </label>

      <label className="block text-sm font-semibold text-slate-700">
        全部項目
        <PlacesSelect
          value={config.all}
          defaultLabel="跟積分規則（預設）"
          onChange={(v) => save({ ...config, all: v })}
          testId="award-places-all"
          ariaLabel="全部項目的頒獎名單取前幾名"
        />
      </label>

      <details className="group rounded-xl border border-slate-200" open={customCount > 0 || undefined}>
        <summary className="flex min-h-11 cursor-pointer list-none items-center gap-1 px-3 text-sm font-semibold text-blue-700 hover:bg-slate-50 [&::-webkit-details-marker]:hidden">
          <ChevronDown className="size-4 transition-transform group-open:rotate-180 motion-reduce:transition-none" aria-hidden />
          個別調整（依積分規則、依項目）{customCount > 0 && `：已改 ${customCount} 個`}
        </summary>
        <div className="space-y-4 border-t border-slate-100 p-3">
          <div className="space-y-2">
            <h4 className="text-sm font-bold text-slate-800">依積分規則</h4>
            <ul className="grid gap-2 sm:grid-cols-2">
              {rules.map((r) => (
                <li key={r.id}>
                  <label className="block text-xs font-semibold text-slate-600">
                    {r.label}
                    <PlacesSelect
                      value={config.byRule[r.id]}
                      defaultLabel={`跟上面（前 ${ruleDefault(r.points.length)} 名）`}
                      onChange={(v) => save({ ...config, byRule: withKey(config.byRule, r.id, v) })}
                      testId="award-places-rule"
                      data={{ 'data-rule-id': r.id }}
                      ariaLabel={`「${r.label}」的頒獎名單取前幾名`}
                    />
                  </label>
                </li>
              ))}
            </ul>
          </div>
          <div className="space-y-2">
            <h4 className="text-sm font-bold text-slate-800">依項目（最優先）</h4>
            <p className="text-xs text-slate-500">「跟上面」的名次數是依這個項目平常用的積分規則；某一場另外選了別的積分規則時，會跟那個規則。</p>
            <ul className="grid gap-2 sm:grid-cols-2">
              {RESULT_ITEMS.map((item) => (
                <li key={item}>
                  <label className="block text-xs font-semibold text-slate-600">
                    {item}
                    <PlacesSelect
                      value={config.byItem[item]}
                      defaultLabel={`跟上面（前 ${itemDefault(item)} 名）`}
                      onChange={(v) => save({ ...config, byItem: withKey(config.byItem, item, v) })}
                      testId="award-places-item"
                      data={{ 'data-item': item }}
                      ariaLabel={`${item}的頒獎名單取前幾名`}
                    />
                  </label>
                </li>
              ))}
            </ul>
          </div>
        </div>
      </details>
    </div>
  );
}

function PlacesSelect({
  value,
  defaultLabel,
  onChange,
  testId,
  ariaLabel,
  data,
}: {
  value: number | undefined;
  defaultLabel: string;
  onChange: (v: number | undefined) => void;
  testId: string;
  ariaLabel: string;
  data?: Record<string, string>;
}) {
  return (
    <select
      value={value ?? ''}
      onChange={(e) => onChange(e.target.value ? Number(e.target.value) : undefined)}
      className={`mt-1 ${selectClass}`}
      aria-label={ariaLabel}
      data-testid={testId}
      {...data}
    >
      <option value="">{defaultLabel}</option>
      {PLACE_OPTIONS.map((n) => (
        <option key={n} value={n}>
          前 {n} 名
        </option>
      ))}
    </select>
  );
}
