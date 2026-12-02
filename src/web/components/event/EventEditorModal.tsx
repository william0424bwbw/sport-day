// I5：新增／編輯賽程表單（手機全螢幕、電腦對話框）
// 編輯草稿，按「儲存」才寫入 store；取消則捨棄
import { Check, Plus, Star, X } from 'lucide-react';
import { useId, useState, type ReactNode } from 'react';
import { audiencesOf, equipmentPresetsOf, formatAudiences, guessAudienceIds, hasAudience, checkInCopyBlocksOf, refereeRolesOf, studentRolesOf } from '@shared/blocks';
import { COLOR_OPTIONS } from '@shared/constants';
import { toggleCheckInCopy } from '@shared/checkInCopies';
import { createEvent } from '@shared/schedule';
import { STAFF_GROUP_LABEL, staffGroupOf, staffSourceOptions, withGroup, type StaffGroup } from '@shared/staff';
import { formatRange } from '@shared/time';
import type { Attachment, Referee, ScheduleEvent } from '@shared/types';
import { CHECK_IN_PLACE_MAX, checkInMapVenueOrder, defaultCheckInPlace, validMarker } from '@shared/venueInfo';
import { useProject } from '../../stores/project';
import { useSession } from '../../stores/session';
import { availabilityOf, useVenueImages } from '../../stores/venueImages';
import { ImageSlot } from '../venue/ImageSlot';
import { MarkerField } from '../venue/MarkerEditor';
import { Button, IconButton } from '../../ui/Button';
import { Chip } from '../../ui/Chip';
import { cn } from '../../ui/cn';
import { eventColor } from '../../ui/eventColors';
import { FieldLabel, NumberField, SelectField, TextArea, TextField, TimeSelect, Toggle } from '../../ui/Field';
import { Modal } from '../../ui/Modal';
import { toast } from '../../ui/Toast';
import { AttachmentList, AttachmentUploader } from './Attachments';
import { SortableList } from './SortableList';
import { EquipmentField } from './EquipmentField';
import { moveStartKeepDuration, toggleItem, toggleVenue, validateDraft, type EventDraft } from './editorUtils';

export interface EventEditorModalProps {
  open: boolean;
  onClose: () => void;
  /** 編輯既有賽程 */
  eventId?: string;
  /** 新增賽程的初始值（例如點擊格狀表空白處帶入的日期、場地、時間） */
  init?: Partial<ScheduleEvent> & { dateId: string; venueIds: string[]; startMin: number };
  /** 新增成功後回傳新 id */
  onSaved?: (id: string) => void;
}

export function EventEditorModal(props: EventEditorModalProps) {
  // 關閉時整個卸載：每次開啟都重新建立草稿
  if (!props.open) return null;
  return <EditorInner key={props.eventId ?? 'new'} {...props} />;
}

/** 建立草稿：編輯時複製既有賽程，新增時用 createEvent 的預設值 */
function initialDraft(eventId: string | undefined, init: EventEditorModalProps['init']): EventDraft | null {
  const { events, dates, venues } = useProject.getState();
  if (eventId) {
    const ev = events.find((e) => e.id === eventId);
    if (!ev) return null;
    const draft = structuredClone(ev);
    return { ...draft, audienceIds: hasAudience(ev) ? [...ev.audienceIds] : guessAudienceIds(ev.title) };
  }
  const currentDayId = useSession.getState().currentDayId;
  const dateId = init?.dateId ?? (dates.find((d) => d.id === currentDayId) ?? dates[0])?.id ?? '';
  const venueIds = init?.venueIds?.length ? init.venueIds : venues[0] ? [venues[0].id] : [];
  const created = createEvent({ title: '', ...init, dateId, venueIds, startMin: init?.startMin ?? 540 }, 'draft');
  return { ...created, audienceIds: init?.audienceIds ?? guessAudienceIds(created.title) };
}

/** 一區人員（裁判或公差）：一列一個職務＋姓名，可排序；職務可以點積木或自己打 */
function StaffRows({ kind, group, rows, onChange, blocks, onSaveBlock, idPrefix, namePlaceholder }: {
  kind: '裁判' | '公差';
  group: StaffGroup;
  rows: Referee[];
  onChange: (rows: Referee[]) => void;
  blocks: string[];
  onSaveBlock: (role: string) => void;
  idPrefix: string;
  namePlaceholder: string;
}) {
  const listId = `${idPrefix}-roles`;
  const blockSet = new Set(blocks);
  const set = (idx: number, p: Partial<Referee>) => onChange(rows.map((r, i) => (i === idx ? { ...r, ...p } : r)));
  const add = (role: string) => onChange([...rows, withGroup({ role, name: '' }, group)]);
  return (
    <div className="space-y-3" data-testid={group === 'teacher' ? 'staff-teachers' : 'staff-students'}>
      <datalist id={listId}>
        {blocks.map((r) => (
          <option key={r} value={r} />
        ))}
      </datalist>
      {/* 可拖曳把手或上移／下移調整順序；儲存時依此順序寫入 */}
      <SortableList
        idPrefix={idPrefix}
        items={rows}
        onReorder={onChange}
        itemLabel={(_, idx) => `${kind} ${idx + 1}`}
        stackArrows
        // 手機上職務與姓名分兩行，用外框分隔每一列
        itemClassName="rounded-xl border border-slate-200 p-1 sm:border-0 sm:p-0"
        renderItem={(r, idx) => (
          <div className="flex flex-col gap-1.5 sm:flex-row sm:items-center sm:gap-2">
            <input aria-label={`${kind} ${idx + 1} 職務`} list={listId} value={r.role ?? ''} placeholder="職務"
              onChange={(e) => set(idx, { role: e.target.value })}
              className="min-h-11 w-full min-w-0 rounded-xl border border-slate-200 bg-slate-50 px-2 text-base focus:bg-white focus:outline-none focus:ring-2 focus:ring-blue-500 sm:w-40 sm:shrink-0" />
            <input aria-label={`${kind} ${idx + 1} 姓名`} value={r.name ?? ''} placeholder={namePlaceholder}
              onChange={(e) => set(idx, { name: e.target.value })}
              className="min-h-11 w-full min-w-0 rounded-xl border border-slate-200 bg-white px-3 text-base focus:outline-none focus:ring-2 focus:ring-blue-500 sm:flex-1" />
          </div>
        )}
        renderActions={(r, idx) => (
          <>
            {(r.role ?? '').trim() && !blockSet.has((r.role ?? '').trim()) && (
              <IconButton label={`把「${(r.role ?? '').trim()}」存成常用職務`} className="shrink-0 hover:text-amber-600"
                onClick={() => onSaveBlock(r.role ?? '')}>
                <Star className="size-4" />
              </IconButton>
            )}
            <IconButton label={`移除${kind} ${idx + 1}`} className="shrink-0 hover:text-rose-600"
              onClick={() => onChange(rows.filter((_, i) => i !== idx))}>
              <X className="size-4" />
            </IconButton>
          </>
        )}
      />
      <div className="flex flex-wrap gap-2">
        <Button size="md" icon={<Plus className="size-4" />} onClick={() => add('')}>
          新增{kind}
        </Button>
        {blocks.map((role) => (
          <Chip key={role} className="min-h-11" aria-label={`新增 ${role}`} onClick={() => add(role)}>
            + {role}
          </Chip>
        ))}
      </div>
    </div>
  );
}

/** 分工沿用時：列出來源的裁判和公差（唯讀） */
function StaffPreview({ source }: { source: ScheduleEvent }) {
  const rows = source.referees.filter((r) => (r.role || '').trim() || (r.name || '').trim());
  return (
    <div className="rounded-xl bg-slate-50 p-3 text-sm" data-testid="staff-from-preview">
      <p className="mb-1.5 text-slate-500">裁判和公差都跟著「{source.title}」，要修改請到那一項；改「不沿用」可以自己填。</p>
      <ul className="space-y-0.5">
        {rows.map((r, i) => (
          <li key={i} className="flex gap-2">
            <span className={cn('shrink-0 rounded px-1.5 text-xs font-semibold', staffGroupOf(r) === 'student' ? 'bg-emerald-50 text-emerald-700' : 'bg-slate-200 text-slate-600')}>
              {STAFF_GROUP_LABEL[staffGroupOf(r)]}
            </span>
            <span className="min-w-0 break-words">{[r.role, r.name].filter(Boolean).join('：')}</span>
          </li>
        ))}
      </ul>
    </div>
  );
}

function Group({ title, children, hint }: { title: string; children: ReactNode; hint?: ReactNode }) {
  return (
    <fieldset className="space-y-3 border-t border-slate-100 pt-4 first:border-t-0 first:pt-0">
      <legend className="sr-only">{title}</legend>
      <div aria-hidden className="flex items-baseline justify-between gap-2">
        <span className="text-base font-bold text-slate-900">{title}</span>
        {hint && <span className="text-xs text-slate-400">{hint}</span>}
      </div>
      {children}
    </fieldset>
  );
}

/**
 * 這個賽程的檢錄處（檢錄位置依賽程微調時用）：在校園地圖上標的位置（按「儲存」才存），或上傳一張圖（馬上存到雲端）。
 * 都沒有就用場地的檢錄處（老師畫面的規則見 shared/venueInfo.ts 的 checkInMapSource）。
 */
function EventCheckInMap({ eventId, draft, patch }: { eventId?: string; draft: EventDraft; patch: (p: Partial<EventDraft>) => void }) {
  const venues = useProject((s) => s.venues);
  const images = useVenueImages((s) => s.images);
  const eventImages = useVenueImages((s) => s.eventImages);
  const baseMaps = useVenueImages((s) => s.baseMaps);
  const mapsLoaded = useVenueImages((s) => s.loaded);
  const has = availabilityOf({ images, eventImages, baseMaps });
  const place = (draft.checkInPlace ?? '').trim() || defaultCheckInPlace(draft, venues);
  // 沒有另外指定時用哪個場地的檢錄處（和老師畫面的規則相同）
  const fallback = checkInMapVenueOrder(draft, venues)
    .map((id) => venues.find((v) => v.id === id))
    .find((v) => v && (validMarker(v.checkInMarker, has) || has.venueImage(v.id, 'checkin')));
  const fallbackText = fallback
    ? `使用場地預設：「${fallback.name}」的檢錄處${validMarker(fallback.checkInMarker, has) ? '位置' : '地圖'}`
    : mapsLoaded
      ? '使用場地預設（場地還沒有標檢錄處）'
      : '使用場地預設（地圖讀取中…）';
  const ownImage = eventId ? has.eventImage(eventId) : false;
  return (
    <div className="space-y-2" data-testid="event-checkin-map">
      <MarkerField
        label="這個賽程的檢錄處"
        value={draft.checkInMarker}
        onChange={(m) => patch({ checkInMarker: m })}
        dialogTitle={`這個賽程的檢錄處${place ? `：${place}` : ''}`}
        emptyText={ownImage ? '使用下面上傳的檢錄處地圖' : fallbackText}
        clearLabel="改回場地預設"
        testId="event-checkin-marker"
      />
      <details open={ownImage || undefined}>
        <summary className="flex min-h-10 cursor-pointer items-center text-sm font-semibold text-slate-600">或上傳這個賽程的檢錄處圖片</summary>
        {eventId ? (
          <ImageSlot
            target={{ owner: 'event', id: eventId, kind: 'checkin' }}
            label="檢錄處地圖（這個賽程）"
            subject={draft.title || '這個賽程'}
            viewerTitle="檢錄處地圖"
            viewerCaption={place ? `檢錄處：${place}` : '檢錄處'}
            hint="上傳後馬上生效，不用按儲存"
            empty={draft.checkInMarker ? '有標位置時以標的位置為準' : `沒有上傳：${fallbackText}`}
            testId="event-checkin-image"
            className="mt-1 max-w-sm"
          />
        ) : (
          <p className="mt-1 text-sm text-slate-500">先儲存這個賽程，再打開「編輯」就可以上傳。</p>
        )}
      </details>
    </div>
  );
}

function EditorInner({ onClose, eventId, init, onSaved }: EventEditorModalProps) {
  const dates = useProject((s) => s.dates);
  const venues = useProject((s) => s.venues);
  const events = useProject((s) => s.events);
  const settings = useProject((s) => s.settings);
  const audiences = audiencesOf(settings);
  const roleBlocks = refereeRolesOf(settings);
  const studentBlocks = studentRolesOf(settings);
  const copyBlocks = checkInCopyBlocksOf(settings);
  const equipmentBlocks = equipmentPresetsOf(settings);
  const [draft, setDraft] = useState<EventDraft | null>(() => initialDraft(eventId, init));
  // 新增賽程時，還沒手動點過受眾前，依標題自動建議
  const [audienceTouched, setAudienceTouched] = useState(!!eventId);
  const audienceLabelId = `${useId()}-audience`;
  const [error, setError] = useState<string | null>(null);
  const uid = useId();
  const colorLabelId = `${uid}-color`;
  const venueLabelId = `${uid}-venue`;

  const isNew = !eventId;
  const title = isNew ? '新增賽程' : '編輯賽程';

  if (!draft) {
    return (
      <Modal open onClose={onClose} title={title} variant="fullscreen" footer={<Button onClick={onClose}>取消</Button>}>
        <p className="text-sm text-slate-500">找不到這個賽程（可能已被其他裝置刪除）。</p>
      </Modal>
    );
  }

  const patch = (p: Partial<EventDraft>) => {
    setDraft((d) => (d ? { ...d, ...p } : d));
    setError(null);
  };
  // 裁判（老師）和公差（學生）分開編輯，存在同一個 referees 陣列：老師在前、學生在後
  const teachers = draft.referees.filter((r) => staffGroupOf(r) === 'teacher');
  const students = draft.referees.filter((r) => staffGroupOf(r) === 'student');
  const setStaff = (group: StaffGroup, rows: Referee[]) =>
    patch({ referees: group === 'teacher' ? [...rows, ...students] : [...teachers, ...rows] });
  // 分工沿用：可選的來源（有填人員、本身沒有沿用別人），和目前選的來源
  const staffSources = staffSourceOptions(events, eventId ?? null);
  const staffFrom = draft.staffFrom ? (staffSources.find((s) => s.id === draft.staffFrom) ?? null) : null;
  const venueOrder = venues.map((v) => v.id);
  const allVenues = venues.length > 0 && venues.every((v) => draft.venueIds.includes(v.id));

  const save = () => {
    const err = validateDraft(draft);
    if (err) {
      setError(err);
      toast(err, 'error');
      return;
    }
    const store = useProject.getState();
    const data: EventDraft = {
      ...draft,
      title: draft.title.trim() || '新比賽項目',
      referees: draft.referees.filter((r) => (r.role || '').trim() || (r.name || '').trim()),
      // 沿用的來源已刪除或不能再沿用時，改回自己填
      staffFrom: staffFrom ? staffFrom.id : undefined,
      volunteerCount: Math.max(0, Math.round(draft.volunteerCount || 0)),
      studentCount: Math.max(0, Math.round(draft.studentCount || 0)),
      checkInOffsetMin: Math.max(0, Math.round(draft.checkInOffsetMin)),
      // 空白 = 用場地的檢錄地點
      checkInPlace: (draft.checkInPlace ?? '').trim() || undefined,
      // 一律存成陣列：之後以勾選為準，不再依標題判斷
      audienceIds: (draft.audienceIds ?? []).filter((id) => audiences.some((a) => a.id === id)),
    };
    // 不使用草稿的 id：新增時由 store 產生，編輯時以 eventId 為準
    const { id: _draftId, ...fields } = data;
    if (isNew) {
      const id = store.addEvent(fields);
      toast(`已新增賽程：${data.title}`, 'success');
      onSaved?.(id);
    } else {
      const current = store.events.find((e) => e.id === eventId);
      if (!current) {
        toast('這個賽程已被刪除，無法儲存', 'error');
        onClose();
        return;
      }
      const { startMin, endMin, ...rest } = fields;
      store.updateEvent(eventId, rest);
      // 時間改變時走 setEventTime，讓同場地後續賽程套用磁吸連動
      if (startMin !== current.startMin || endMin !== current.endMin) store.setEventTime(eventId, startMin, endMin);
      toast('已儲存賽程', 'success');
      onSaved?.(eventId);
    }
    onClose();
  };

  const presetSet = new Set<string>(equipmentBlocks);
  const draftAudience = draft.audienceIds ?? [];
  /** 把自訂器材／職務存成積木，之後其他賽程可以直接點 */
  const saveEquipmentBlock = (eq: string) => {
    const v = eq.trim();
    if (!v || presetSet.has(v)) return;
    useProject.getState().updateSettings({ equipmentPresets: [...equipmentBlocks, v] });
    toast(`已存成常用器材：${v}`, 'success');
  };
  const saveRoleBlock = (role: string, group: StaffGroup) => {
    const v = role.trim();
    const list = group === 'teacher' ? roleBlocks : studentBlocks;
    if (!v || list.includes(v)) return;
    useProject.getState().updateSettings(group === 'teacher' ? { refereeRoles: [...list, v] } : { studentRoles: [...list, v] });
    toast(`已存成常用${group === 'teacher' ? '裁判' : '公差'}職務：${v}`, 'success');
  };

  return (
    <Modal
      open
      onClose={onClose}
      title={title}
      variant="fullscreen"
      width="xl"
      footer={
        <>
          {error && <p className="mr-auto self-center text-sm font-semibold text-rose-600" role="alert">{error}</p>}
          <Button onClick={onClose}>取消</Button>
          <Button variant="primary" icon={<Check className="size-4" />} onClick={save}>
            儲存
          </Button>
        </>
      }
    >
      <form
        className="space-y-5 pb-4"
        // 輸入框按 Enter 不送出（避免打字時誤關表單），一律按「儲存」
        onSubmit={(e) => e.preventDefault()}
      >
        <Group title="基本資料">
          <TextField label="標題" value={draft.title} placeholder="例如：60M 預賽"
            onChange={(e) => patch(audienceTouched ? { title: e.target.value } : { title: e.target.value, audienceIds: guessAudienceIds(e.target.value) })} />
          <div>
            <FieldLabel>
              <span id={audienceLabelId}>受眾</span>
              <span className="ml-2 text-xs font-normal text-slate-400">可多選；都不選 = 所有人都看得到</span>
            </FieldLabel>
            <div role="group" aria-labelledby={audienceLabelId} className="flex flex-wrap gap-2" data-testid="audience-chips">
              {audiences.map((a) => (
                <Chip key={a.id} className="min-h-11" active={draftAudience.includes(a.id)}
                  onClick={() => {
                    setAudienceTouched(true);
                    patch({ audienceIds: toggleItem(draftAudience, a.id) });
                  }}>
                  {a.label}
                </Chip>
              ))}
            </div>
            <p className="mt-1.5 text-sm text-slate-600" data-testid="audience-summary">
              {draftAudience.length
                ? <>顯示為：<strong className="text-slate-900">{formatAudiences(draftAudience, audiences)}</strong></>
                : '未指定：所有年級都看得到'}
            </p>
          </div>
          <div>
            <FieldLabel>
              <span id={colorLabelId}>顏色</span>
            </FieldLabel>
            <div role="radiogroup" aria-labelledby={colorLabelId} className="flex flex-wrap gap-2">
              {COLOR_OPTIONS.map((c) => {
                const active = draft.color === c.id;
                return (
                  <button
                    key={c.id}
                    type="button"
                    role="radio"
                    aria-checked={active}
                    aria-label={c.label}
                    onClick={() => patch({ color: c.id })}
                    className={cn(
                      'flex min-h-11 min-w-11 items-center justify-center gap-1.5 rounded-xl border-2 px-3 text-sm font-semibold',
                      active ? 'border-slate-900 bg-slate-50' : 'border-slate-200 bg-white',
                    )}
                  >
                    <span className={cn('size-4 rounded-full', eventColor(c.id).dot)} aria-hidden />
                    {c.label}
                  </button>
                );
              })}
            </div>
          </div>
          <SelectField label="比賽日" value={draft.dateId} onChange={(e) => patch({ dateId: e.target.value })}>
            {!dates.some((d) => d.id === draft.dateId) && <option value={draft.dateId}>（未選擇）</option>}
            {dates.map((d) => (
              <option key={d.id} value={d.id}>
                {d.category ? `${d.category}｜` : ''}
                {d.label}
              </option>
            ))}
          </SelectField>
        </Group>

        <Group title="時間">
          <div className="grid grid-cols-2 gap-3">
            <TimeSelect label="開始時間" value={draft.startMin}
              onValueChange={(v) => patch(moveStartKeepDuration(draft.startMin, draft.endMin, v))} />
            <TimeSelect label="結束時間" value={draft.endMin} onValueChange={(v) => patch({ endMin: v })} />
          </div>
          <NumberField label="檢錄提早（分鐘）" min={0} max={120} step={5} value={draft.checkInOffsetMin}
            onValueChange={(v) => patch({ checkInOffsetMin: v })} hint="0 = 不需檢錄" />
          <TextField label="檢錄地點" value={draft.checkInPlace ?? ''} maxLength={CHECK_IN_PLACE_MAX}
            placeholder={defaultCheckInPlace(draft, venues) ? `預設：${defaultCheckInPlace(draft, venues)}` : '例如：司令台左側'}
            hint="空白 = 用場地的檢錄地點" onChange={(e) => patch({ checkInPlace: e.target.value })} />
          <div className="space-y-1.5">
            <p id={`${uid}-copies`} className="text-sm font-semibold text-slate-700">
              檢錄名單要給誰 <span className="font-normal text-slate-400">勾幾個就印幾份，右上角標示給誰；不勾 = 印一份。對象可在「設定 → 積木」增改</span>
            </p>
            <div role="group" aria-labelledby={`${uid}-copies`} className="flex flex-wrap gap-2" data-testid="checkin-copies">
              {/* 積木（設定可改）＋已勾但積木裡已經沒有的舊對象 */}
              {[...copyBlocks, ...(draft.checkInCopies ?? []).filter((c) => !copyBlocks.includes(c))].map((c) => (
                <Chip key={c} className="min-h-11" active={(draft.checkInCopies ?? []).includes(c)}
                  onClick={() => patch({ checkInCopies: toggleCheckInCopy(draft.checkInCopies, c, copyBlocks) })}>
                  {(draft.checkInCopies ?? []).includes(c) && <Check className="size-3.5" aria-hidden />}
                  {c}
                </Chip>
              ))}
            </div>
          </div>
          <EventCheckInMap eventId={eventId} draft={draft} patch={patch} />
          <Toggle label="自動接續前一項" description="前一項提早結束或延後時，本項目自動跟著移動"
            checked={draft.linkPrev} onChange={(v) => patch({ linkPrev: v })} />
        </Group>

        <Group title="場地" hint="可多選；第一個為主要場地">
          <span id={venueLabelId} className="sr-only">場地</span>
          <div role="group" aria-labelledby={venueLabelId} className="flex flex-wrap gap-2">
            <Chip className="min-h-11" active={allVenues}
              onClick={() => patch({ venueIds: allVenues ? [draft.venueIds[0] ?? venueOrder[0]].filter(Boolean) : venueOrder.slice() })}>
              全部場地
            </Chip>
            {venues.map((v) => (
              <Chip key={v.id} className="min-h-11" active={draft.venueIds.includes(v.id)}
                onClick={() => {
                  const next = toggleVenue(draft.venueIds, v.id, venueOrder);
                  if (next) patch({ venueIds: next });
                  else toast('至少需保留一個場地');
                }}>
                {v.name}
              </Chip>
            ))}
          </div>
        </Group>

        <Group title="裁判" hint="大隊接力等同一批人可以沿用其他項目的分工">
          <label className="flex flex-col gap-1 text-sm font-semibold text-slate-700 sm:flex-row sm:items-center sm:gap-2">
            分工沿用
            <select
              data-testid="staff-from"
              value={staffFrom ? draft.staffFrom : ''}
              onChange={(e) => {
                const id = e.target.value;
                const src = staffSources.find((s) => s.id === id);
                patch(src ? { staffFrom: id, referees: src.referees.map((r) => ({ ...r })) } : { staffFrom: undefined });
              }}
              className="min-h-11 w-full rounded-xl border border-slate-200 bg-white px-3 text-base font-normal sm:w-auto sm:flex-1"
            >
              <option value="">不沿用（自己填）</option>
              {staffSources.map((s) => (
                <option key={s.id} value={s.id}>
                  {formatRange(s.startMin, s.endMin)} {s.title || '未命名賽程'}
                </option>
              ))}
            </select>
          </label>
          {staffFrom ? (
            <StaffPreview source={staffFrom} />
          ) : (
            <StaffRows kind="裁判" group="teacher" rows={teachers} onChange={(rows) => setStaff('teacher', rows)}
              blocks={roleBlocks} onSaveBlock={(r) => saveRoleBlock(r, 'teacher')} idPrefix={`${uid}-referees`} namePlaceholder="老師姓名" />
          )}
        </Group>

        {!staffFrom && (
          <Group title="公差" hint="學生工作人員，例如接力區、號碼衣整理；不會出現在裁判名單">
            <StaffRows kind="公差" group="student" rows={students} onChange={(rows) => setStaff('student', rows)}
              blocks={studentBlocks} onSaveBlock={(r) => saveRoleBlock(r, 'student')} idPrefix={`${uid}-students`} namePlaceholder="學生姓名" />
          </Group>
        )}

        <Group title="器材" hint="可分發令、起點、終點等位置">
          <EquipmentField value={draft.equipment} onChange={(equipment) => patch({ equipment })}
            presets={equipmentBlocks} onSaveBlock={saveEquipmentBlock} />
        </Group>

        <Group title="志工與公差" hint="導師視角不顯示">
          <div className="grid grid-cols-[6rem_1fr] gap-3">
            <NumberField label="志工人數" min={0} value={draft.volunteerCount ?? 0} onValueChange={(v) => patch({ volunteerCount: v })} />
            <TextField label="志工任務" value={draft.volunteerTask ?? ''} placeholder="例如：終點拉線、安全維護"
              onChange={(e) => patch({ volunteerTask: e.target.value })} />
            <NumberField label="公差人數" min={0} value={draft.studentCount ?? 0} onValueChange={(v) => patch({ studentCount: v })} />
            <TextField label="公差任務" value={draft.studentTask ?? ''} placeholder="例如：撿橫桿、撿球"
              onChange={(e) => patch({ studentTask: e.target.value })} />
          </div>
        </Group>

        <Group title="道次表">
          <TextArea label="道次備註" value={draft.laneNote ?? ''} placeholder="例如：第1道紅、第2道黃；最後一棒穿白色背心"
            onChange={(e) => patch({ laneNote: e.target.value })} />
          <div>
            <FieldLabel>附件</FieldLabel>
            <div className="space-y-2">
              <AttachmentList attachments={draft.attachments} titlePrefix={draft.title}
                onRemove={(idx) => patch({ attachments: draft.attachments.filter((_, i) => i !== idx) })} />
              <AttachmentUploader onAdd={(list: Attachment[]) => setDraft((d) => (d ? { ...d, attachments: [...d.attachments, ...list] } : d))} />
            </div>
          </div>
        </Group>
      </form>
    </Modal>
  );
}
