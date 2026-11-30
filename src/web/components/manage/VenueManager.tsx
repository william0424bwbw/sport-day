// I5：場地管理（新增、改名、副標、檢錄地點、地圖、刪除），手機設定頁與電腦對話框共用
import { MapPin, Plus, Trash2 } from 'lucide-react';
import { CHECK_IN_PLACE_MAX, VENUE_IMAGE_KINDS, VENUE_IMAGE_LABELS } from '@shared/venueInfo';
import { useCanEdit } from '../../hooks/useCanEdit';
import { useProject } from '../../stores/project';
import { Button, IconButton } from '../../ui/Button';
import { confirmDialog } from '../../ui/ConfirmDialog';
import { TextField } from '../../ui/Field';
import { toast } from '../../ui/Toast';
import { BaseMapsCard } from '../venue/BaseMapsCard';
import { ClassAreasCard } from '../venue/ClassAreasCard';
import { ImageSlot } from '../venue/ImageSlot';
import { MarkerField } from '../venue/MarkerEditor';
import { VenueNames } from '../venue/VenueMaps';

export function VenueManager() {
  const venues = useProject((s) => s.venues);
  const events = useProject((s) => s.events);
  const canEdit = useCanEdit();

  const add = () => {
    useProject.getState().addVenue();
    toast('已新增場地', 'success');
  };

  const remove = async (id: string, name: string) => {
    if (useProject.getState().venues.length <= 1) {
      toast('至少需保留一個場地', 'error');
      return;
    }
    const used = events.filter((e) => e.venueIds.includes(id)).length;
    const ok = await confirmDialog({
      title: '刪除場地？',
      message: used
        ? `確定要刪除「${name}」嗎？有 ${used} 個賽程使用這個場地，會改到其他場地（只有這個場地的賽程會移到第一個場地）。`
        : `確定要刪除「${name}」嗎？`,
      confirmText: '刪除',
      danger: true,
    });
    if (!ok) return;
    const before = useProject.getState().venues.length;
    useProject.getState().deleteVenue(id);
    if (useProject.getState().venues.length === before) toast('至少需保留一個場地', 'error');
    else toast(`已刪除場地「${name}」`);
  };

  if (!canEdit) {
    return (
      <ul className="space-y-2">
        {venues.map((v) => (
          <li key={v.id} className="flex items-start gap-2 rounded-xl border border-slate-200 bg-white p-3">
            <MapPin className="mt-0.5 size-4 shrink-0 text-slate-400" aria-hidden />
            <div className="min-w-0">
              <div className="font-semibold break-words">
                <VenueNames event={{ venueIds: [v.id] }} />
              </div>
              {v.subtitle && <div className="text-sm text-slate-500 break-words">{v.subtitle}</div>}
              {v.checkInPlace && <div className="text-sm text-slate-600 break-words">檢錄地點：{v.checkInPlace}</div>}
            </div>
          </li>
        ))}
        {venues.length === 0 && <li className="text-sm text-slate-400">尚未建立場地</li>}
      </ul>
    );
  }

  return (
    <div className="space-y-3">
      <BaseMapsCard />
      <ClassAreasCard />
      <p className="text-sm text-slate-500">
        「檢錄地點」會顯示在每個賽程的檢錄時間後面（賽程也可以另外指定）。在校園地圖上標出場地和檢錄處，老師點場地名稱或檢錄地點就能看到位置。
      </p>
      <ul className="space-y-3">
        {venues.map((v, i) => (
          <li key={v.id} className="rounded-xl border border-slate-200 bg-white p-3" data-testid="venue-row">
            <div className="flex items-start gap-2">
              <div className="grid min-w-0 flex-1 gap-2 sm:grid-cols-2">
                <TextField label={`場地 ${i + 1} 名稱`} value={v.name}
                  onChange={(e) => useProject.getState().updateVenue(v.id, { name: e.target.value })} />
                <TextField label="副標" value={v.subtitle ?? ''} placeholder="例如：100M 直線跑道"
                  onChange={(e) => useProject.getState().updateVenue(v.id, { subtitle: e.target.value })} />
                <TextField label="檢錄地點" className="sm:col-span-2" value={v.checkInPlace ?? ''} placeholder="例如：司令台左側"
                  maxLength={CHECK_IN_PLACE_MAX} hint="選手在哪裡集合檢錄"
                  onChange={(e) => useProject.getState().updateVenue(v.id, { checkInPlace: e.target.value })} />
              </div>
              <IconButton label={`刪除場地 ${v.name}`} className="mt-6 shrink-0 hover:text-rose-600" onClick={() => void remove(v.id, v.name)}>
                <Trash2 className="size-4" />
              </IconButton>
            </div>
            <div className="mt-3 grid grid-cols-2 gap-2 sm:pr-[3.25rem]">
              <MarkerField
                label="場地位置"
                value={v.mapMarker}
                onChange={(m) => useProject.getState().updateVenue(v.id, { mapMarker: m })}
                dialogTitle={`在地圖上標位置：${v.name}`}
                testId="venue-marker-map"
              />
              <MarkerField
                label="檢錄處位置"
                value={v.checkInMarker}
                onChange={(m) => useProject.getState().updateVenue(v.id, { checkInMarker: m })}
                dialogTitle={`在地圖上標檢錄處：${v.checkInPlace || v.name}`}
                testId="venue-marker-checkin"
              />
            </div>
            <details className="mt-2 sm:pr-[3.25rem]">
              <summary className="flex min-h-10 cursor-pointer items-center text-sm font-semibold text-slate-600">或上傳圖片（有標位置時以標的位置為準）</summary>
              <div className="mt-1 grid grid-cols-2 gap-2">
              {VENUE_IMAGE_KINDS.map((kind) => (
                <ImageSlot
                  key={kind}
                  target={{ owner: 'venue', id: v.id, kind }}
                  label={VENUE_IMAGE_LABELS[kind]}
                  subject={v.name || '這個場地'}
                  viewerTitle={`${VENUE_IMAGE_LABELS[kind]}：${v.name}`}
                  viewerCaption={kind === 'checkin' && v.checkInPlace ? `檢錄處：${v.checkInPlace}` : v.name}
                  testId={`venue-image-${kind}`}
                />
              ))}
              </div>
            </details>
          </li>
        ))}
      </ul>
      <Button icon={<Plus className="size-4" />} onClick={add}>
        新增場地
      </Button>
    </div>
  );
}
