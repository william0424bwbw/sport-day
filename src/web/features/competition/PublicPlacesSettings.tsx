// 後台「成績公布・頒獎」：老師查成績看到前幾名（settings.resultsPublicPlaces；沒設定 = 前 6 名）。
// 伺服器讀成績時就把後面的名次拿掉（見 shared/publicResults.ts），不是只在畫面上藏起來；管理者、紀錄組照樣看得到全部。
// 不影響頒獎名單、獎狀名單連結，也不影響積分。
import { DEFAULT_PUBLIC_PLACES, PUBLIC_PLACE_OPTIONS, publicPlacesOf } from '@shared/publicResults';
import { useProject } from '../../stores/project';

const label = (v: number | 'all') => (v === 'all' ? '全部名次' : `前 ${v} 名${v === DEFAULT_PUBLIC_PLACES ? '（預設）' : ''}`);

export function PublicPlacesSettings() {
  const settings = useProject((s) => s.settings);
  const current = publicPlacesOf(settings);
  const value = current === null ? 'all' : String(current);
  const options = PUBLIC_PLACE_OPTIONS.some((o) => String(o) === value) ? PUBLIC_PLACE_OPTIONS : [...PUBLIC_PLACE_OPTIONS, Number(value)];

  const onChange = (v: string) => {
    const next = v === 'all' ? 'all' : Number(v);
    useProject.getState().updateSettings({ resultsPublicPlaces: next === DEFAULT_PUBLIC_PLACES ? undefined : next });
  };

  return (
    <section className="space-y-2 rounded-xl border border-slate-200 bg-white p-3" data-testid="public-places-settings" aria-label="老師查成績看到的名次">
      <label className="flex flex-wrap items-center gap-2 text-sm font-bold text-slate-800">
        老師查成績看到
        <select
          value={value}
          onChange={(e) => onChange(e.target.value)}
          data-testid="public-places-select"
          className="min-h-10 rounded-lg border border-slate-300 bg-white px-2 text-base font-normal text-slate-900 sm:text-sm"
        >
          {options.map((o) => (
            <option key={String(o)} value={String(o)}>
              {label(o)}
            </option>
          ))}
        </select>
      </label>
      <p className="text-xs leading-relaxed text-slate-600">
        導師在「成績」只看得到每個項目的前幾名，後面的名次和成績不會送到導師的手機（預賽晉級決賽的選手一定會列出）。
        管理者、紀錄組照樣看得到全部。不影響頒獎名單、獎狀名單連結和積分。
      </p>
    </section>
  );
}
