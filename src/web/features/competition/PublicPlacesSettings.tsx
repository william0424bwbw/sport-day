// 後台「成績公布」：老師查成績看得到哪幾個名次（settings.resultsPublicPlaces；沒設定 = 第 1～6 名）。
// 平常收成一行（賽前設一次就好），按「修改」才展開。
// 一個一個名次打勾：例如第 6 名有兩人並列時，可以多勾第 7 名；也可以選「全部名次」。
// 導師的成績公告：上段列勾選的名次；下段全部選手依成績記錄表順序、每個人都有成績，只有勾選的名次才標名次（見 shared/resultBoard.ts）。
// 不影響頒獎名單、獎狀名單連結，也不影響積分。
import { useState } from 'react';
import { DEFAULT_PUBLIC_PLACE_LIST, PUBLIC_PLACE_CHOICES, publicPlacesOf, publicPlacesText } from '@shared/publicResults';
import { useProject } from '../../stores/project';
import { saveSettings } from '../../stores/staff';
import { toast } from '../../ui/Toast';
import { cn } from '../../ui/cn';

const sameList = (a: readonly number[], b: readonly number[]) => a.length === b.length && a.every((x, i) => x === b[i]);

export function PublicPlacesSettings() {
  const settings = useProject((s) => s.settings);
  const current = publicPlacesOf(settings);
  const all = current === null;
  const checked = new Set(current ?? []);
  const [open, setOpen] = useState(false);

  /** 存檔：跟預設一樣就從設定拿掉 */
  const save = (next: number[] | 'all') => {
    const value = next === 'all' ? 'all' : next.length && !sameList(next, DEFAULT_PUBLIC_PLACE_LIST) ? next : undefined;
    void saveSettings({ resultsPublicPlaces: value });
  };

  const toggle = (place: number) => {
    const next = new Set(checked);
    if (next.has(place)) next.delete(place);
    else next.add(place);
    if (next.size === 0) return toast('至少要勾一個名次', 'error');
    save([...next].sort((a, b) => a - b));
  };

  return (
    <section className="space-y-2 rounded-xl border border-slate-200 bg-white p-3" data-testid="public-places-settings" aria-label="老師查成績看到的名次">
      <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
        <h3 className="text-sm font-bold text-slate-800">老師查成績看得到的名次</h3>
        <span className="text-sm font-semibold text-slate-600" data-testid="public-places-summary">
          {all ? '全部名次' : publicPlacesText(current)}
        </span>
        <button
          type="button"
          aria-expanded={open}
          onClick={() => setOpen((v) => !v)}
          className="ml-auto min-h-10 rounded-lg px-3 text-sm font-semibold text-blue-700 hover:bg-blue-50"
          data-testid="public-places-toggle"
        >
          {open ? '收起' : '修改'}
        </button>
      </div>
      {open && (
        <>
      <div className="flex flex-wrap gap-1.5" role="group" aria-label="勾選要公布的名次">
        {PUBLIC_PLACE_CHOICES.map((p) => (
          <label
            key={p}
            className={cn(
              'inline-flex min-h-10 min-w-12 cursor-pointer items-center justify-center gap-1 rounded-lg border px-2 text-sm font-bold',
              !all && checked.has(p) ? 'border-blue-500 bg-blue-50 text-blue-800' : 'border-slate-300 bg-white text-slate-600',
              all && 'cursor-not-allowed opacity-50',
            )}
          >
            <input
              type="checkbox"
              className="size-4 accent-blue-600"
              checked={!all && checked.has(p)}
              disabled={all}
              onChange={() => toggle(p)}
              data-testid={`public-place-${p}`}
            />
            第 {p} 名
          </label>
        ))}
      </div>
      <div className="flex flex-wrap items-center gap-3 text-sm">
        <label className="inline-flex min-h-10 cursor-pointer items-center gap-1.5 font-semibold text-slate-700">
          <input
            type="checkbox"
            className="size-4 accent-blue-600"
            checked={all}
            onChange={() => save(all ? [...DEFAULT_PUBLIC_PLACE_LIST] : 'all')}
            data-testid="public-places-all"
          />
          全部名次
        </label>
        {(all || !sameList(current, DEFAULT_PUBLIC_PLACE_LIST)) && (
          <button
            type="button"
            onClick={() => save([...DEFAULT_PUBLIC_PLACE_LIST])}
            className="min-h-10 rounded-lg px-2 text-sm font-semibold text-blue-700 hover:bg-blue-50"
            data-testid="public-places-reset"
          >
            改回預設（第 1～6 名）
          </button>
        )}
      </div>
      <p className="text-xs leading-relaxed text-slate-600">
        導師的成績公告：上段列出勾選的名次；下段「全部選手」照成績記錄表的順序列出每個人的成績，只有勾選的名次才標名次（例如第 8 號是第 1 名，就在第 8 號標第 1 名）。
        第 6 名有人並列時，可以多勾第 7 名。管理者、記錄組看得到全部名次。不影響頒獎名單、獎狀名單連結和積分。
      </p>
        </>
      )}
    </section>
  );
}
