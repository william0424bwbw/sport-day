// 賽前準備的「自動檢查歸哪一組」（只有管理者看得到）：每一項自動檢查可以改由哪一組負責。
// 存在專案設定 settings.prepCheckGroups（只存改過的；選回預設的那一組就拿掉），選了馬上存。
// 預設在 prep.ts 的 CHECK_GROUP；改到的組別之後被刪掉，就回到預設。
import { ChevronDown, ChevronRight, ListChecks, RotateCcw } from 'lucide-react';
import { useState } from 'react';
import { ADMIN_GROUP_NAME, prepCheckGroupsOf, prepGroupsOf, type PrepCheckGroups } from '@shared/prepTodos';
import { useProject } from '../../stores/project';
import { useSession } from '../../stores/session';
import { Button } from '../../ui/Button';
import { cn } from '../../ui/cn';
import { toast } from '../../ui/Toast';
import { CHECK_LABELS, type CheckId } from './checklist';
import { ADMIN_KEY, checkGroupKey, isCheckGroupChanged, PREP_PHASES, type GroupKey } from './prep';

export function PrepCheckGroupEditor() {
  const token = useSession((s) => (s.sync.adminVerified ? s.adminToken : ''));
  const settings = useProject((s) => s.settings);
  const loaded = useProject((s) => s.loaded);
  const [open, setOpen] = useState(false);
  if (!token) return null;

  const groups = prepGroupsOf(settings);
  const overrides = prepCheckGroupsOf(settings);
  const all = PREP_PHASES.flatMap((p) => p.checks);
  const changed = all.filter((id) => isCheckGroupChanged(id, groups, overrides));
  const nameOf = (key: GroupKey | null) =>
    key === null ? '（沒有）' : key === ADMIN_KEY ? ADMIN_GROUP_NAME : (groups.find((g) => g.id === key)?.name ?? '');

  /** 只留和預設不同的（組別被刪掉的、選回預設的都拿掉）；全部是預設 = 不存這個設定 */
  const save = (next: PrepCheckGroups) => {
    const clean: PrepCheckGroups = {};
    for (const id of all) if (isCheckGroupChanged(id, groups, next)) clean[id] = next[id];
    useProject.getState().updateSettings({ prepCheckGroups: Object.keys(clean).length ? clean : undefined });
  };

  const change = (id: CheckId, key: string) => {
    save({ ...overrides, [id]: key === ADMIN_KEY ? null : key });
    toast(`「${CHECK_LABELS[id]}」改由${nameOf(key)}負責`, 'success');
  };

  const reset = () => {
    save({});
    toast('已恢復預設的組別', 'success');
  };

  return (
    <section className="rounded-2xl border border-slate-200 bg-white" aria-label="自動檢查歸哪一組" data-testid="prep-check-group-editor">
      <button
        type="button"
        onClick={() => setOpen(!open)}
        aria-expanded={open}
        data-testid="prep-check-group-editor-toggle"
        className="flex min-h-14 w-full items-center gap-3 rounded-2xl px-4 py-3 text-left hover:bg-slate-50"
      >
        <ListChecks className="size-5 shrink-0 text-violet-600" aria-hidden />
        <span className="min-w-0 flex-1">
          <span className="block font-bold text-slate-900">自動檢查歸哪一組（只有管理者看得到）</span>
          <span className="block text-sm text-slate-500">
            {changed.length ? `改過 ${changed.length} 項` : '目前都是預設的組別'}
          </span>
        </span>
        {open ? <ChevronDown className="size-5 shrink-0 text-slate-400" aria-hidden /> : <ChevronRight className="size-5 shrink-0 text-slate-400" aria-hidden />}
      </button>
      {open && (
        <div className="space-y-3 px-4 pb-4">
          <p className="text-sm text-slate-600">每一項自動檢查標上負責的組別，各組進度也照這裡算。選了馬上存。</p>
          {PREP_PHASES.map((p) => (
            <div key={p.id}>
              <h4 className="mb-1 text-xs font-bold text-slate-500">{p.label}</h4>
              <ul className="divide-y divide-slate-100 rounded-xl border border-slate-200">
                {p.checks.map((id) => {
                  const key = checkGroupKey(id, groups, overrides);
                  const isChanged = changed.includes(id);
                  return (
                    <li
                      key={id}
                      className={cn('flex flex-wrap items-center gap-x-3 gap-y-1 px-3 py-2', isChanged && 'bg-violet-50')}
                      data-testid="prep-check-group-row"
                      data-check={id}
                      data-changed={isChanged ? 'true' : 'false'}
                    >
                      <span className="min-w-0 flex-1 basis-40 text-sm">
                        <span className="font-semibold text-slate-800">{CHECK_LABELS[id]}</span>
                        {isChanged && (
                          <span className="block text-xs text-violet-700" data-testid="prep-check-group-default">
                            已改（預設：{nameOf(checkGroupKey(id, groups))}）
                          </span>
                        )}
                      </span>
                      <select
                        value={key ?? ''}
                        disabled={!loaded}
                        onChange={(e) => change(id, e.target.value)}
                        aria-label={`「${CHECK_LABELS[id]}」由哪一組負責`}
                        data-testid="prep-check-group-select"
                        className="min-h-11 w-full rounded-xl border border-slate-300 bg-white px-2 text-base sm:w-44 sm:text-sm"
                      >
                        {key === null && (
                          <option value="" disabled>
                            （預設的組別已刪除）
                          </option>
                        )}
                        <option value={ADMIN_KEY}>{ADMIN_GROUP_NAME}</option>
                        {groups.map((g) => (
                          <option key={g.id} value={g.id}>
                            {g.name}
                          </option>
                        ))}
                      </select>
                    </li>
                  );
                })}
              </ul>
            </div>
          ))}
          <Button
            variant="secondary"
            icon={<RotateCcw className="size-4" />}
            disabled={!changed.length || !loaded}
            onClick={reset}
            data-testid="prep-check-group-reset"
          >
            恢復預設
          </Button>
        </div>
      )}
    </section>
  );
}
