// 積木管理（只有已驗證的管理者看得到）：受眾、裁判職務、常用器材、器材位置
// 每種積木都可以新增、改名、刪除、排序；每次修改都把整份清單（含順序）寫進 settings，自動同步到雲端
import { Plus, RotateCcw, WandSparkles, X } from 'lucide-react';
import { useState, type FormEvent, type ReactNode } from 'react';
import {
  ALL_AUDIENCE_ID,
  DEFAULT_AUDIENCES,
  audiencesOf,
  equipmentPresetsOf,
  hasAudience,
  refereeRolesOf,
  studentRolesOf,
  checkInCopyBlocksOf,
  type Audience,
} from '@shared/blocks';
import { EQUIPMENT_PRESETS, CHECK_IN_COPY_PRESETS, REFEREE_ROLE_PRESETS, STUDENT_ROLE_PRESETS } from '@shared/constants';
import { countLocationUsage, DEFAULT_EQUIPMENT_LOCATIONS, equipmentLocationsOf, LOCATION_SEP } from '@shared/equipment';
import { useProject } from '../../stores/project';
import { Button, IconButton } from '../../ui/Button';
import { confirmDialog } from '../../ui/ConfirmDialog';
import { toast } from '../../ui/Toast';
import { SortableList } from '../event/SortableList';
import { Segmented } from './Segmented';
import { BLOCK_LABEL_MAX, countAudienceUsage, newAudienceId, renameAt, renameAudience, validateBlockLabel } from './blocksUtils';

type Tab = 'audiences' | 'refereeRoles' | 'studentRoles' | 'checkInCopyBlocks' | 'equipmentPresets' | 'equipmentLocations';

const TABS: readonly { id: Tab; label: string }[] = [
  { id: 'audiences', label: '受眾' },
  { id: 'refereeRoles', label: '裁判職務' },
  { id: 'studentRoles', label: '公差職務' },
  { id: 'checkInCopyBlocks', label: '檢錄名單對象' },
  { id: 'equipmentPresets', label: '常用器材' },
  { id: 'equipmentLocations', label: '器材位置' },
];

const inputClass =
  'w-full min-w-0 min-h-11 rounded-xl border border-slate-200 bg-white px-3 text-base text-slate-900 ' +
  'placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-blue-500 focus:border-blue-500';

const sameList = (a: readonly unknown[], b: readonly unknown[]) => JSON.stringify(a) === JSON.stringify(b);

export function BlocksManager() {
  const [tab, setTab] = useState<Tab>('audiences');
  return (
    <div className="space-y-3">
      <p className="text-sm text-slate-600">積木是編輯賽程時可以直接點選的選項。拖曳或按上下箭頭調整順序，點名稱可以直接改名。</p>
      <Segmented label="積木種類" value={tab} options={TABS} onChange={setTab} />
      {tab === 'audiences' && <AudienceBlocks />}
      {tab === 'refereeRoles' && (
        <StringBlocks kind="裁判職務" settingKey="refereeRoles" read={refereeRolesOf} defaults={REFEREE_ROLE_PRESETS}
          placeholder="例如：終點計時" />
      )}
      {tab === 'studentRoles' && (
        <StringBlocks kind="公差職務" settingKey="studentRoles" read={studentRolesOf} defaults={STUDENT_ROLE_PRESETS}
          placeholder="例如：接力區(一)" />
      )}
      {tab === 'checkInCopyBlocks' && (
        <StringBlocks kind="檢錄名單對象" settingKey="checkInCopyBlocks" read={checkInCopyBlocksOf} defaults={CHECK_IN_COPY_PRESETS}
          placeholder="例如：紀錄組" />
      )}
      {tab === 'equipmentPresets' && (
        <StringBlocks kind="常用器材" settingKey="equipmentPresets" read={equipmentPresetsOf} defaults={EQUIPMENT_PRESETS}
          placeholder="例如：三角錐 x10" />
      )}
      {tab === 'equipmentLocations' && <LocationBlocks />}
    </div>
  );
}

// ---- 受眾 ----

function AudienceBlocks() {
  const settings = useProject((s) => s.settings);
  const events = useProject((s) => s.events);
  const audiences = audiencesOf(settings);
  const labels = audiences.map((a) => a.label);
  const untagged = events.filter((e) => !hasAudience(e)).length;

  const save = (next: Audience[]) => useProject.getState().updateSettings({ audiences: next });

  const rename = (a: Audience, index: number, raw: string) => {
    const err = validateBlockLabel(raw, labels, index);
    if (err) {
      toast(err, 'error');
      return false;
    }
    save(renameAudience(audiences, a.id, raw));
    return true;
  };

  const add = (raw: string) => {
    const err = validateBlockLabel(raw, labels);
    if (err) {
      toast(err, 'error');
      return false;
    }
    const label = raw.trim();
    save([...audiences, { id: newAudienceId(audiences.map((a) => a.id)), label }]);
    toast(`已新增受眾「${label}」`, 'success');
    return true;
  };

  const remove = async (a: Audience) => {
    if (a.id === ALL_AUDIENCE_ID) return;
    const used = countAudienceUsage(events, a.id);
    if (used > 0) {
      const ok = await confirmDialog({
        title: `刪除受眾「${a.label}」？`,
        message: `${used} 筆賽程使用這個受眾，刪除後這些賽程會移除這個受眾。`,
        confirmText: '刪除',
        danger: true,
      });
      if (!ok) return;
      useProject.getState().removeAudience(a.id);
    } else {
      save(audiences.filter((x) => x.id !== a.id));
    }
    toast(`已刪除受眾「${a.label}」`, 'success');
  };

  const restore = async () => {
    // 自訂的受眾（不在預設清單）會被移除；使用它們的賽程一併移除這些受眾
    const defaultIds = new Set(DEFAULT_AUDIENCES.map((a) => a.id));
    const custom = audiences.filter((a) => !defaultIds.has(a.id));
    const affected = events.filter((e) => hasAudience(e) && e.audienceIds.some((id) => custom.some((c) => c.id === id))).length;
    const ok = await confirmDialog({
      title: '受眾恢復預設？',
      message: (
        <>
          受眾會恢復成「{DEFAULT_AUDIENCES.map((a) => a.label).join('、')}」，名稱與順序也會恢復。
          {custom.length > 0 && <>自訂的受眾（{custom.map((c) => c.label).join('、')}）會被刪除。</>}
          {affected > 0 && <>有 {affected} 筆賽程使用自訂受眾，會一併移除。</>}
        </>
      ),
      confirmText: '恢復預設',
      danger: custom.length > 0,
    });
    if (!ok) return;
    const store = useProject.getState();
    for (const c of custom) if (countAudienceUsage(events, c.id) > 0) store.removeAudience(c.id);
    store.updateSettings({ audiences: DEFAULT_AUDIENCES.map((a) => ({ ...a })) });
    toast('受眾已恢復預設', 'success');
  };

  const autoTag = () => {
    const n = useProject.getState().applyGuessedAudiences();
    toast(n ? `已依標題勾選 ${n} 筆賽程的受眾` : '沒有需要勾選的賽程', n ? 'success' : 'info');
  };

  return (
    <div className="space-y-3">
      <p className="text-sm text-slate-600">賽程的受眾在編輯賽程時勾選；沒有勾選的賽程，所有年級都看得到。</p>
      <div data-testid="audience-status"
        className="flex flex-wrap items-center gap-2 rounded-xl bg-slate-50 px-3 py-2 text-sm text-slate-700">
        <span className="min-w-0 flex-1">
          {untagged > 0 ? (
            <>還有 <strong className="text-amber-700">{untagged}</strong> 筆賽程沒有設定受眾</>
          ) : (
            '每筆賽程都已設定受眾'
          )}
        </span>
        {untagged > 0 && (
          <Button icon={<WandSparkles className="size-4" aria-hidden />} onClick={autoTag}>
            依標題自動勾選（{untagged} 筆）
          </Button>
        )}
      </div>
      <BlockRows
        kind="受眾"
        idPrefix="block-audiences"
        items={audiences}
        getKey={(a) => a.id}
        getLabel={(a) => a.label}
        onReorder={save}
        onRename={rename}
        onDelete={(a) => void remove(a)}
        lockedReason={(a) => (a.id === ALL_AUDIENCE_ID ? '代表所有年級，不能刪除' : null)}
      />
      <Hint>「{audiences.find((a) => a.id === ALL_AUDIENCE_ID)?.label ?? '全校'}」代表所有年級都看得到，可以改名但不能刪除。改名不影響已勾選的賽程。</Hint>
      <AddRow kind="受眾" placeholder="例如：幼兒園" onAdd={add} />
      <RestoreButton kind="受眾" disabled={sameList(audiences, DEFAULT_AUDIENCES)} onClick={() => void restore()} />
    </div>
  );
}

// ---- 裁判職務、常用器材（字串清單） ----

function StringBlocks({
  kind,
  settingKey,
  read,
  defaults,
  placeholder,
}: {
  kind: string;
  settingKey: 'refereeRoles' | 'studentRoles' | 'checkInCopyBlocks' | 'equipmentPresets';
  read: typeof refereeRolesOf;
  defaults: readonly string[];
  placeholder: string;
}) {
  const settings = useProject((s) => s.settings);
  const list = read(settings);

  const save = (next: string[]) => useProject.getState().updateSettings({ [settingKey]: next });

  const rename = (_item: string, index: number, raw: string) => {
    const err = validateBlockLabel(raw, list, index);
    if (err) {
      toast(err, 'error');
      return false;
    }
    save(renameAt(list, index, raw));
    return true;
  };

  const add = (raw: string) => {
    const err = validateBlockLabel(raw, list);
    if (err) {
      toast(err, 'error');
      return false;
    }
    save([...list, raw.trim()]);
    toast(`已新增${kind}「${raw.trim()}」`, 'success');
    return true;
  };

  const remove = (_item: string, index: number) => {
    const label = list[index];
    save(list.filter((_, i) => i !== index));
    toast(`已刪除${kind}「${label}」`, 'success');
  };

  const restore = async () => {
    const ok = await confirmDialog({
      title: `${kind}恢復預設？`,
      message: `${kind}會恢復成預設的 ${defaults.length} 個：${defaults.join('、')}。已使用的賽程不受影響。`,
      confirmText: '恢復預設',
    });
    if (!ok) return;
    save([...defaults]);
    toast(`${kind}已恢復預設`, 'success');
  };

  return (
    <div className="space-y-3">
      <BlockRows kind={kind} idPrefix={`block-${settingKey}`} items={list} getKey={(x) => x} getLabel={(x) => x}
        onReorder={save} onRename={rename} onDelete={remove} />
      {list.length === 0 && <p className="text-sm text-slate-400">目前沒有{kind}積木。</p>}
      <Hint>刪除只會讓它不再出現在可點選的清單，已使用的賽程不受影響；改名也不會改到已填好的賽程。</Hint>
      <AddRow kind={kind} placeholder={placeholder} onAdd={add} />
      <RestoreButton kind={kind} disabled={sameList(list, defaults)} onClick={() => void restore()} />
    </div>
  );
}

// ---- 器材位置（發令、起點、終點…） ----

/** 位置名稱檢查：除了一般規則，不能有全形冒號（冒號用來分開位置和器材） */
function validateLocation(raw: string, labels: readonly string[], selfIndex = -1): string | null {
  if (raw.includes(LOCATION_SEP)) return `位置名稱不能有「${LOCATION_SEP}」`;
  return validateBlockLabel(raw, labels, selfIndex);
}

function LocationBlocks() {
  const settings = useProject((s) => s.settings);
  const events = useProject((s) => s.events);
  const list = equipmentLocationsOf(settings);

  const save = (next: string[]) => useProject.getState().updateSettings({ equipmentLocations: next });

  const rename = (item: string, index: number, raw: string) => {
    const err = validateLocation(raw, list, index);
    if (err) {
      toast(err, 'error');
      return false;
    }
    // 已經填好的器材一起改成新名稱
    useProject.getState().renameEquipmentLocation(item, raw.trim());
    return true;
  };

  const add = (raw: string) => {
    const err = validateLocation(raw, list);
    if (err) {
      toast(err, 'error');
      return false;
    }
    save([...list, raw.trim()]);
    toast(`已新增器材位置「${raw.trim()}」`, 'success');
    return true;
  };

  const remove = async (item: string) => {
    const used = countLocationUsage(events, list, item);
    if (used > 0) {
      const ok = await confirmDialog({
        title: `刪除器材位置「${item}」？`,
        message: `${used} 筆賽程有放在「${item}」的器材，刪除後這些器材會改成「不分位置」（器材不會不見）。`,
        confirmText: '刪除',
        danger: true,
      });
      if (!ok) return;
    }
    useProject.getState().removeEquipmentLocation(item);
    toast(`已刪除器材位置「${item}」`, 'success');
  };

  const restore = async () => {
    const custom = list.filter((l) => !DEFAULT_EQUIPMENT_LOCATIONS.includes(l));
    const affected = custom.filter((l) => countLocationUsage(events, list, l) > 0);
    const ok = await confirmDialog({
      title: '器材位置恢復預設？',
      message: (
        <>
          器材位置會恢復成「{DEFAULT_EQUIPMENT_LOCATIONS.join('、')}」。
          {affected.length > 0 && <>放在「{affected.join('、')}」的器材會改成「不分位置」。</>}
        </>
      ),
      confirmText: '恢復預設',
      danger: affected.length > 0,
    });
    if (!ok) return;
    const store = useProject.getState();
    for (const l of affected) store.removeEquipmentLocation(l);
    store.updateSettings({ equipmentLocations: [...DEFAULT_EQUIPMENT_LOCATIONS] });
    toast('器材位置已恢復預設', 'success');
  };

  return (
    <div className="space-y-3" data-testid="equipment-locations-blocks">
      <p className="text-sm text-slate-600">
        同一個項目在不同地方需要的器材（例如 60M 的發令、起點、終點），編輯賽程時先選位置再點器材。
      </p>
      <BlockRows kind="器材位置" idPrefix="block-equipmentLocations" items={list} getKey={(x) => x} getLabel={(x) => x}
        onReorder={save} onRename={rename} onDelete={(item) => void remove(item)} />
      {list.length === 0 && <p className="text-sm text-slate-400">目前沒有器材位置積木，器材都不分位置。</p>}
      <Hint>改名時，已填好的器材會一起改成新名稱；刪除時，放在這個位置的器材會改成「不分位置」。名稱不能有「{LOCATION_SEP}」。</Hint>
      <AddRow kind="器材位置" placeholder="例如：檢錄處" onAdd={add} />
      <RestoreButton kind="器材位置" disabled={sameList(list, DEFAULT_EQUIPMENT_LOCATIONS)} onClick={() => void restore()} />
    </div>
  );
}

// ---- 共用 ----

function BlockRows<T>({
  kind,
  idPrefix,
  items,
  getKey,
  getLabel,
  onReorder,
  onRename,
  onDelete,
  lockedReason,
}: {
  kind: string;
  idPrefix: string;
  items: T[];
  getKey: (item: T) => string;
  getLabel: (item: T) => string;
  onReorder: (next: T[]) => void;
  /** 回傳 false 代表名稱不接受（輸入框恢復原名） */
  onRename: (item: T, index: number, label: string) => boolean;
  onDelete: (item: T, index: number) => void;
  /** 不能刪除時回傳原因 */
  lockedReason?: (item: T) => string | null;
}) {
  return (
    <SortableList
      items={items}
      idPrefix={idPrefix}
      onReorder={onReorder}
      itemLabel={(item) => `「${getLabel(item)}」`}
      renderItem={(item, index) => (
        // key 含名稱：排序或改名後重新建立輸入框，顯示最新的名稱
        <LabelInput key={`${getKey(item)}\u0000${getLabel(item)}`} value={getLabel(item)}
          ariaLabel={`${kind}名稱：${getLabel(item)}`} onCommit={(label) => onRename(item, index, label)} />
      )}
      renderActions={(item, index) => {
        const locked = lockedReason?.(item);
        return locked ? (
          <IconButton label={`「${getLabel(item)}」${locked}`} disabled className="text-slate-300">
            <X className="size-4" />
          </IconButton>
        ) : (
          <IconButton label={`刪除「${getLabel(item)}」`} className="text-slate-400 hover:bg-rose-50 hover:text-rose-600"
            onClick={() => onDelete(item, index)}>
            <X className="size-4" />
          </IconButton>
        );
      }}
    />
  );
}

/** 列上的名稱輸入框：離開或按 Enter 時送出，Esc 取消 */
function LabelInput({ value, ariaLabel, onCommit }: { value: string; ariaLabel: string; onCommit: (label: string) => boolean }) {
  const [draft, setDraft] = useState(value);
  const commit = () => {
    if (draft.trim() === value) {
      setDraft(value);
      return;
    }
    if (!onCommit(draft)) setDraft(value);
  };
  return (
    <input
      className={inputClass}
      aria-label={ariaLabel}
      value={draft}
      maxLength={BLOCK_LABEL_MAX}
      onChange={(e) => setDraft(e.target.value)}
      onBlur={commit}
      onKeyDown={(e) => {
        if (e.key === 'Enter') {
          e.preventDefault();
          e.currentTarget.blur();
        } else if (e.key === 'Escape') {
          e.preventDefault();
          setDraft(value);
        }
      }}
    />
  );
}

function AddRow({ kind, placeholder, onAdd }: { kind: string; placeholder: string; onAdd: (label: string) => boolean }) {
  const [value, setValue] = useState('');
  const submit = (e: FormEvent) => {
    e.preventDefault();
    if (onAdd(value)) setValue('');
  };
  return (
    <form onSubmit={submit} className="flex items-center gap-2">
      <input className={inputClass} aria-label={`新增${kind}`} placeholder={placeholder} value={value}
        maxLength={BLOCK_LABEL_MAX} onChange={(e) => setValue(e.target.value)} />
      <Button type="submit" variant="primary" className="shrink-0" icon={<Plus className="size-4" aria-hidden />}>
        新增
      </Button>
    </form>
  );
}

function RestoreButton({ kind, disabled, onClick }: { kind: string; disabled: boolean; onClick: () => void }) {
  return (
    <div className="flex justify-end">
      <Button variant="ghost" disabled={disabled} onClick={onClick} aria-label={`${kind}恢復預設`}
        icon={<RotateCcw className="size-4" aria-hidden />}>
        恢復預設
      </Button>
    </div>
  );
}

function Hint({ children }: { children: ReactNode }) {
  return <p className="text-xs leading-relaxed text-slate-500">{children}</p>;
}
