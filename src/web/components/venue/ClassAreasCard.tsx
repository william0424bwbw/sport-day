// 「管理場地」的「各班休息區」：在校園地圖上圈出每班的休息區（存在 settings.classAreas，三碼班級 → 圈）。
// 一次標很多班：選年級 → 點班級 → 在地圖上點一下放圈，自動跳到下一個還沒標的班。
// 導師在「年級賽程」選了班級後，可以點「本班休息區」看位置；檢錄人員也能用來找班級。
import { MapPinned, Trash2 } from 'lucide-react';
import { useRef, useState } from 'react';
import { classesOfGrade, GRADES } from '@shared/competition';
import type { MapMarker } from '@shared/types';
import { classAreasOf, MARKER_R_MAX, MARKER_R_MIN } from '@shared/venueInfo';
import { useProject } from '../../stores/project';
import { useBaseMapUrl, useVenueImages } from '../../stores/venueImages';
import { Button } from '../../ui/Button';
import { Chip } from '../../ui/Chip';
import { cn } from '../../ui/cn';
import { SelectField } from '../../ui/Field';
import { Modal } from '../../ui/Modal';
import { MarkedMap } from './MarkedMap';

/** 休息區圈的預設大小（佔圖寬；比場地小） */
const AREA_R_DEFAULT = 0.025;
const round = (v: number) => Math.round(v * 10000) / 10000;
const classLabel = (code: string) => `${GRADES[Number(code[0]) - 1]?.label.slice(0, 1) ?? code[0]}${Number(code.slice(1))}`;

export function ClassAreasCard() {
  const settings = useProject((s) => s.settings);
  const maps = useVenueImages((s) => s.baseMaps);
  const [open, setOpen] = useState(false);
  const areas = classAreasOf(settings);
  const all = GRADES.flatMap((g) => classesOfGrade(settings, g.n));
  const done = all.filter((c) => areas[c] && maps.some((m) => m.id === areas[c].mapId)).length;
  return (
    <section className="rounded-xl border border-emerald-200 bg-emerald-50/50 p-3" data-testid="class-areas">
      <h3 className="text-base font-bold text-slate-900">各班休息區</h3>
      <p className="mt-0.5 text-sm text-slate-600">在校園地圖上圈出每班的休息區。導師在「年級賽程」選了班級，就能點「本班休息區」看位置。</p>
      <p className="mt-1 text-sm font-semibold text-slate-700" data-testid="class-areas-status">
        {all.length ? `已標 ${done} / ${all.length} 班` : '還沒設定各年級班級數（後台「班級」）'}
      </p>
      <Button className="mt-2" icon={<MapPinned className="size-4" />} disabled={!maps.length || !all.length} onClick={() => setOpen(true)}>
        {done ? '修改休息區' : '在地圖上標休息區'}
      </Button>
      {!maps.length && <p className="mt-1 text-xs text-slate-400">先在上面上傳校園地圖</p>}
      <Modal open={open} onClose={() => setOpen(false)} title="各班休息區" variant="fullscreen" width="2xl">
        {open && <AreasEditor onClose={() => setOpen(false)} />}
      </Modal>
    </section>
  );
}

function AreasEditor({ onClose }: { onClose: () => void }) {
  const settings = useProject((s) => s.settings);
  const maps = useVenueImages((s) => s.baseMaps);
  const [draft, setDraft] = useState<Record<string, MapMarker>>(() => classAreasOf(settings));
  const grades = GRADES.filter((g) => classesOfGrade(settings, g.n).length > 0);
  const [grade, setGrade] = useState(grades[0]?.n ?? 1);
  const classes = classesOfGrade(settings, grade);
  const [selected, setSelected] = useState<string | null>(() => classes.find((c) => !draft[c]) ?? classes[0] ?? null);
  const firstUsed = Object.values(draft).find((m) => maps.some((x) => x.id === m.mapId))?.mapId;
  const [mapId, setMapId] = useState(firstUsed ?? maps[0]?.id ?? '');
  const url = useBaseMapUrl(mapId);
  const r = (selected && draft[selected]?.r) || AREA_R_DEFAULT;

  const pickGrade = (n: number) => {
    setGrade(n);
    const list = classesOfGrade(settings, n);
    setSelected(list.find((c) => !draft[c]) ?? list[0] ?? null);
  };

  // 按下時是哪一班：拖曳中一直移動這一班（新放的圈會先跳到下一班，拖曳不能跟著跳）
  const dragging = useRef<string | null>(null);
  const place = (p: { x: number; y: number }, phase: 'down' | 'move') => {
    if (phase === 'down') dragging.current = selected;
    const code = dragging.current;
    if (!code) return;
    setDraft((d) => ({ ...d, [code]: { mapId, x: round(p.x), y: round(p.y), r: round(d[code]?.r ?? AREA_R_DEFAULT) } }));
    if (phase === 'down' && !draft[code]) {
      const next = classes.find((c) => c !== code && !draft[c]);
      if (next) setSelected(next);
    }
  };

  const save = () => {
    useProject.getState().updateSettings({ classAreas: Object.keys(draft).length ? draft : undefined });
    onClose();
  };

  const onThisMap = Object.entries(draft).filter(([, m]) => m.mapId === mapId);

  return (
    <div className="space-y-3" data-testid="class-areas-editor">
      <div className="grid gap-2 sm:grid-cols-[1fr_auto] sm:items-end">
        {maps.length > 1 && (
          <SelectField label="校園地圖" value={mapId} onChange={(e) => setMapId(e.target.value)}>
            {maps.map((m) => (
              <option key={m.id} value={m.id}>
                {m.name}
              </option>
            ))}
          </SelectField>
        )}
        <label className="flex min-h-11 items-center gap-2 text-sm font-semibold text-slate-700">
          圈的大小
          <input
            type="range"
            min={1}
            max={10}
            step={0.5}
            value={r * 100}
            disabled={!selected || !draft[selected]}
            onChange={(e) => {
              if (!selected || !draft[selected]) return;
              const nr = Math.min(MARKER_R_MAX, Math.max(MARKER_R_MIN, Number(e.target.value) / 100));
              setDraft((d) => ({ ...d, [selected]: { ...d[selected], r: nr } }));
            }}
            className="h-11 w-40 accent-red-600"
            aria-label="圈的大小"
          />
        </label>
      </div>
      <div role="group" aria-label="選擇年級" className="flex flex-wrap gap-1.5">
        {grades.map((g) => {
          const list = classesOfGrade(settings, g.n);
          const n = list.filter((c) => draft[c]).length;
          return (
            <Chip key={g.n} className="min-h-10" active={grade === g.n} onClick={() => pickGrade(g.n)}>
              {g.label} {n}/{list.length}
            </Chip>
          );
        })}
      </div>
      <div role="group" aria-label="選擇班級" className="flex flex-wrap gap-1.5" data-testid="class-area-classes">
        {classes.map((c) => (
          <button
            key={c}
            type="button"
            onClick={() => setSelected(c)}
            aria-pressed={selected === c}
            className={cn(
              'min-h-10 min-w-12 rounded-lg border px-2 text-sm font-bold',
              selected === c ? 'border-red-600 bg-red-600 text-white' : draft[c] ? 'border-emerald-400 bg-emerald-50 text-emerald-800' : 'border-slate-300 bg-white text-slate-500',
            )}
          >
            {classLabel(c)}
          </button>
        ))}
      </div>
      <p className="flex items-center gap-1.5 text-sm text-slate-600">
        <MapPinned className="size-4 shrink-0 text-red-600" aria-hidden />
        {selected
          ? draft[selected]
            ? `${classLabel(selected)}：可以拖曳移動，或點別的地方重新放。`
            : `在地圖上點 ${classLabel(selected)} 的休息區（放好會自動換下一班）。`
          : '先選一個班級。'}
      </p>
      {url && (
        <div className="overflow-hidden rounded-lg border border-slate-300">
          <MarkedMap src={url} alt="校園地圖" onPointer={place}>
            {onThisMap.map(([code, m]) => (
              <span
                key={code}
                aria-hidden
                data-testid="class-area-circle"
                className={cn(
                  'pointer-events-none absolute flex aspect-square -translate-x-1/2 -translate-y-1/2 items-center justify-center rounded-full border-2 text-[10px] font-bold',
                  code === selected ? 'z-10 border-red-600 bg-red-500/25 text-red-800' : 'border-emerald-600 bg-emerald-400/20 text-emerald-900',
                )}
                style={{ left: `${m.x * 100}%`, top: `${m.y * 100}%`, width: `${m.r * 200}%` }}
              >
                {classLabel(code)}
              </span>
            ))}
          </MarkedMap>
        </div>
      )}
      <div className="sticky bottom-0 flex flex-wrap gap-2 border-t border-slate-100 bg-white py-3">
        <Button variant="primary" onClick={save} data-testid="class-areas-save">
          儲存
        </Button>
        <Button onClick={onClose}>取消</Button>
        {selected && draft[selected] && (
          <Button
            variant="ghost"
            className="ml-auto text-rose-600 hover:bg-rose-50"
            icon={<Trash2 className="size-4" />}
            onClick={() =>
              setDraft((d) => {
                const { [selected]: _, ...rest } = d;
                return rest;
              })
            }
          >
            清除 {classLabel(selected)}
          </Button>
        )}
      </div>
    </div>
  );
}
