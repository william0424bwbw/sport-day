// 賽程表單的「器材」區：先選位置（不分位置／發令／起點／終點…），再點器材積木或輸入自訂器材。
// 同一個器材可以放在不同位置各一次（同位置不重複）；已選器材依位置分組，可刪除、組內排序、改到別的位置。
// 資料格式見 shared/equipment.ts（「發令：發令槍」）。
import { Plus, Star, X } from 'lucide-react';
import { useId, useState } from 'react';
import {
  addEquipment,
  equipmentLocationsOf,
  groupByLocation,
  hasEquipment,
  LOCATION_SEP,
  moveEquipmentTo,
  NO_LOCATION_LABEL,
  removeEquipmentAt,
  reorderGroup,
  toggleEquipment,
} from '@shared/equipment';
import { useProject } from '../../stores/project';
import { Button, IconButton } from '../../ui/Button';
import { Chip } from '../../ui/Chip';
import { FieldLabel, TextField } from '../../ui/Field';
import { toast } from '../../ui/Toast';
import { validateBlockLabel } from '../settings/blocksUtils';
import { SortableList } from './SortableList';

const locationName = (loc: string) => loc || NO_LOCATION_LABEL;

export function EquipmentField({
  value,
  onChange,
  presets,
  onSaveBlock,
}: {
  value: string[];
  onChange: (next: string[]) => void;
  /** 常用器材積木 */
  presets: string[];
  /** 把自訂器材存成常用器材積木 */
  onSaveBlock: (name: string) => void;
}) {
  const settings = useProject((s) => s.settings);
  const locations = equipmentLocationsOf(settings);
  const uid = useId();
  const pickerLabelId = `${uid}-loc`;
  // 目前要把器材加到哪個位置（'' = 不分位置）
  const [location, setLocation] = useState('');
  const [customEq, setCustomEq] = useState('');
  const [newLoc, setNewLoc] = useState<string | null>(null);
  const current = locations.includes(location) ? location : '';
  const presetSet = new Set(presets);
  const groups = groupByLocation(value, locations);

  const addCustom = () => {
    onChange(addEquipment(value, locations, current, customEq));
    setCustomEq('');
  };

  /** 「＋」自訂位置：存成位置積木（其他賽程也能用），並選起來 */
  const addLocation = () => {
    const raw = newLoc ?? '';
    const err = raw.includes(LOCATION_SEP) ? `位置名稱不能有「${LOCATION_SEP}」` : validateBlockLabel(raw, locations);
    if (err) {
      toast(err, 'error');
      return;
    }
    const v = raw.trim();
    useProject.getState().updateSettings({ equipmentLocations: [...locations, v] });
    setLocation(v);
    setNewLoc(null);
    toast(`已新增器材位置：${v}`, 'success');
  };

  return (
    <div className="space-y-3" data-testid="equipment-field">
      <div>
        <FieldLabel>
          <span id={pickerLabelId}>器材放在哪裡</span>
          <span className="ml-2 text-xs font-normal text-slate-400">先選位置，再點下面的器材</span>
        </FieldLabel>
        <div role="group" aria-labelledby={pickerLabelId} className="flex flex-wrap gap-2" data-testid="equipment-location-picker">
          {['', ...locations].map((loc) => (
            <Chip key={loc || '-'} className="min-h-11" active={current === loc} onClick={() => setLocation(loc)}
              data-testid={`equipment-location-${loc || 'none'}`}>
              {locationName(loc)}
            </Chip>
          ))}
          {newLoc === null ? (
            <Chip className="min-h-11 min-w-11 justify-center" aria-label="自訂位置" onClick={() => setNewLoc('')}>
              <Plus className="size-4" aria-hidden />
            </Chip>
          ) : (
            <span className="flex items-center gap-1.5">
              <input aria-label="新位置名稱" autoFocus value={newLoc} placeholder="例如：檢錄處" maxLength={40}
                onChange={(e) => setNewLoc(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') {
                    e.preventDefault();
                    addLocation();
                  } else if (e.key === 'Escape') {
                    e.preventDefault();
                    setNewLoc(null);
                  }
                }}
                className="min-h-11 w-32 rounded-xl border border-slate-200 bg-white px-3 text-base focus:outline-none focus:ring-2 focus:ring-blue-500" />
              <Button disabled={!newLoc.trim()} onClick={addLocation}>加入</Button>
              <IconButton label="取消新增位置" onClick={() => setNewLoc(null)}>
                <X className="size-4" />
              </IconButton>
            </span>
          )}
        </div>
      </div>

      <div className="flex flex-wrap gap-2" data-testid="equipment-presets">
        {presets.map((eq) => (
          <Chip key={eq} className="min-h-11 whitespace-normal text-left" active={hasEquipment(value, locations, current, eq)}
            onClick={() => onChange(toggleEquipment(value, locations, current, eq))}>
            {eq}
          </Chip>
        ))}
      </div>
      <div className="flex gap-2">
        <TextField className="min-w-0 flex-1" label={`自訂器材（加到：${locationName(current)}）`} value={customEq} placeholder="輸入其他器材"
          onChange={(e) => setCustomEq(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Enter') {
              e.preventDefault();
              addCustom();
            }
          }} />
        <Button className="self-end" icon={<Plus className="size-4" />} disabled={!customEq.trim()} onClick={addCustom}>
          新增器材
        </Button>
      </div>

      {/* 已選器材依位置分組；組內依此順序顯示與儲存 */}
      {groups.length > 0 && (
        <div className="space-y-3" data-testid="equipment-selected">
          <FieldLabel>已選器材（依位置分組，依此順序顯示）</FieldLabel>
          {groups.map((g) => (
            <div key={g.location || '-'} className="space-y-1.5" data-testid={`equipment-group-${g.location || 'none'}`}>
              <div className="text-sm font-bold text-slate-700">
                {locationName(g.location)}
                <span className="ml-1.5 text-xs font-normal text-slate-400">{g.items.length} 項</span>
              </div>
              <SortableList
                idPrefix={`${uid}-equipment-${g.location || 'none'}`}
                items={g.items}
                onReorder={(items) => onChange(reorderGroup(value, locations, g.location, items.map((i) => i.raw)))}
                itemLabel={(it) => `器材 ${it.raw}`}
                className="space-y-1.5"
                itemClassName="rounded-xl border border-slate-200 bg-slate-50 pl-1"
                renderItem={(it) => (
                  <span className="block break-words text-sm">
                    {it.name}
                    {!presetSet.has(it.name) && <span className="ml-1.5 whitespace-nowrap text-xs text-slate-400" title="點 ☆ 存成常用器材">自訂</span>}
                  </span>
                )}
                renderActions={(it) => (
                  <>
                    {locations.length > 0 && (
                      <select aria-label={`器材 ${it.raw} 改到別的位置`} value={it.location}
                        onChange={(e) => onChange(moveEquipmentTo(value, locations, it.index, e.target.value))}
                        className="min-h-11 max-w-28 shrink-0 rounded-xl border border-slate-200 bg-white px-1.5 text-sm text-slate-700 focus:outline-none focus:ring-2 focus:ring-blue-500">
                        {['', ...locations].map((loc) => (
                          <option key={loc || '-'} value={loc}>{locationName(loc)}</option>
                        ))}
                      </select>
                    )}
                    {!presetSet.has(it.name) && (
                      <IconButton label={`把「${it.name}」存成常用器材`} className="shrink-0 hover:text-amber-600"
                        onClick={() => onSaveBlock(it.name)}>
                        <Star className="size-4" />
                      </IconButton>
                    )}
                    <IconButton label={`移除器材 ${it.raw}`} className="shrink-0 hover:text-rose-600"
                      onClick={() => onChange(removeEquipmentAt(value, it.index))}>
                      <X className="size-4" />
                    </IconButton>
                  </>
                )}
              />
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
