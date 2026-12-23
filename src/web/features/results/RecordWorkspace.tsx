// 後台「成績登錄」：選年級 → 項目清單（未登錄／輸入中／已公布）→ 照紙本輸入成績、拍照上傳 → 儲存。
// 網址 /admin/record?unit=<項目> 直接打開這個項目（舊的 /record?unit= 會轉到這裡）。
// 管理者、記錄組都能用；身分由 recordAuth() 決定（管理者優先）。
import { Camera, ChevronRight, RefreshCw } from 'lucide-react';
import { useEffect, useMemo, useState } from 'react';
import { useSearchParams } from 'react-router';
import { GRADES } from '@shared/competition';
import type { UnitDef } from '@shared/results';
import { useDraws } from '../../stores/draws';
import { useProject } from '../../stores/project';
import { recordAuth, useResults } from '../../stores/results';
import { useRoster } from '../../stores/roster';
import { Button } from '../../ui/Button';
import { cn } from '../../ui/cn';
import { unitProgress, useUnitDefs } from './resultData';
import { ProgressChip } from './ResultBits';
import { UnitEditor } from './UnitEditor';

export function RecordWorkspace({ isAdmin }: { isAdmin: boolean }) {
  const auth = recordAuth();
  const loaded = useProject((s) => s.loaded);
  const results = useResults();
  const rosterLoaded = useRoster((s) => s.loaded);
  const rosterError = useRoster((s) => s.error);
  const defs = useUnitDefs();
  const [params, setParams] = useSearchParams();
  const unitParam = params.get('unit');

  useEffect(() => {
    const a = recordAuth();
    void useRoster.getState().load(a);
    void useResults.getState().load(a);
    if (!useDraws.getState().loaded) void useDraws.getState().load();
  }, []);

  const grades = useMemo(() => GRADES.filter((g) => defs.some((d) => d.grade === g.n)), [defs]);
  const current = defs.find((d) => d.id === unitParam) ?? null;
  const [pickedGrade, setPickedGrade] = useState<number | null>(null);
  const grade = current?.grade ?? pickedGrade ?? grades[0]?.n ?? 6;

  const openUnit = (id: string | null) => {
    const next = new URLSearchParams(params);
    if (id) next.set('unit', id);
    else next.delete('unit');
    setParams(next);
    window.scrollTo({ top: 0 });
  };

  if (!loaded || !rosterLoaded || !results.loaded) {
    const error = rosterError ?? results.error;
    return (
      <div className="py-16 text-center text-sm text-slate-500">
        {error ? (
          <div className="space-y-3">
            <p className="font-semibold text-rose-700">{error}</p>
            <Button icon={<RefreshCw className="size-4" />} onClick={() => location.reload()}>
              重新載入
            </Button>
          </div>
        ) : (
          '載入名單與成績中…'
        )}
      </div>
    );
  }

  if (current) {
    return <UnitEditor key={current.id} def={current} defs={defs} auth={auth} isAdmin={isAdmin} onBack={() => openUnit(null)} />;
  }

  const list = defs.filter((d) => d.grade === grade);
  return (
    <div className="space-y-4" data-testid="record-list">
      <div className="flex flex-wrap items-center gap-1.5" role="group" aria-label="選擇年級">
        {(grades.length ? grades : GRADES).map((g) => {
          const has = grades.some((x) => x.n === g.n);
          return (
            <button
              key={g.n}
              type="button"
              onClick={() => setPickedGrade(g.n)}
              aria-pressed={grade === g.n}
              disabled={!has}
              className={cn(
                'min-h-10 rounded-xl border px-3 text-sm font-bold disabled:opacity-40',
                grade === g.n ? 'border-blue-600 bg-blue-600 text-white' : 'border-slate-300 bg-white text-slate-700 hover:bg-slate-50',
              )}
            >
              {g.label}
            </button>
          );
        })}
        <Button
          size="md"
          variant="ghost"
          icon={<RefreshCw className={cn('size-4', results.loading && 'animate-spin')} />}
          onClick={() => void results.load(auth)}
          className="ml-auto px-2"
        >
          重新整理
        </Button>
      </div>

      {defs.length === 0 ? (
        <p className="rounded-xl border border-dashed border-slate-300 bg-white p-6 text-center text-sm text-slate-500">
          還沒有比賽項目：管理者匯入選手名單後才會出現。
        </p>
      ) : (
        <UnitList defs={list} onOpen={openUnit} />
      )}
    </div>
  );
}

/**
 * 項目清單：還沒公布的在上面、已公布的集中到下面（使用者 12/18：容易忘記哪些還沒公布）；還沒公布的照原本順序。
 * 已公布的最新公布在最上面（使用者 12/23）；同時間或沒有時間的照原本順序（sort 是穩定排序）。
 */
function UnitList({ defs, onOpen }: { defs: UnitDef[]; onOpen: (id: string) => void }) {
  const units = useResults((s) => s.units);
  const isPublished = (d: UnitDef) => units[d.id]?.status === 'published';
  const todo = defs.filter((d) => !isPublished(d));
  const time = (d: UnitDef) => units[d.id]?.publishedAt ?? -Infinity;
  const done = defs.filter(isPublished).sort((a, b) => (time(a) === time(b) ? 0 : time(b) > time(a) ? 1 : -1));
  return (
    <div className="space-y-4">
      {todo.length > 0 && (
        <section className="space-y-2" data-testid="unit-section-todo">
          <h3 className="text-sm font-bold text-amber-800">還沒公布 {todo.length} 項</h3>
          <UnitGrid defs={todo} onOpen={onOpen} />
        </section>
      )}
      {done.length > 0 && (
        <section className="space-y-2" data-testid="unit-section-published">
          <h3 className="text-sm font-bold text-emerald-700">已公布 {done.length} 項</h3>
          <UnitGrid defs={done} onOpen={onOpen} />
        </section>
      )}
    </div>
  );
}

function UnitGrid({ defs, onOpen }: { defs: UnitDef[]; onOpen: (id: string) => void }) {
  const units = useResults((s) => s.units);
  return (
    <ul className="grid grid-cols-1 gap-2 sm:grid-cols-2 lg:grid-cols-3">
      {defs.map((d) => {
        const progress = unitProgress(units[d.id]);
        return (
          <li key={d.id}>
            <button
              type="button"
              onClick={() => onOpen(d.id)}
              data-testid="unit-item"
              data-unit-id={d.id}
              className="flex min-h-14 w-full items-center gap-2 rounded-xl border border-slate-200 bg-white px-3 py-2 text-left shadow-sm hover:border-blue-300 hover:bg-blue-50/40"
            >
              <span className="min-w-0 flex-1">
                <span className="block truncate font-bold text-slate-900">{d.label}</span>
                <span className="mt-0.5 flex items-center gap-2">
                  <ProgressChip progress={progress} />
                  {progress.photos > 0 && (
                    <span className="inline-flex items-center gap-0.5 text-xs text-slate-500">
                      <Camera className="size-3.5" aria-hidden />
                      {progress.photos}
                    </span>
                  )}
                </span>
              </span>
              <ChevronRight className="size-5 shrink-0 text-slate-400" aria-hidden />
            </button>
          </li>
        );
      })}
    </ul>
  );
}
