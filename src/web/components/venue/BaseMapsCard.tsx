// 「管理場地」最上面的「校園地圖」：上傳一張或幾張學校平面圖（例「全校配置圖」「操場」），之後在圖上圈場地、檢錄處。
// 更換圖片時 id 不變（圈都還在），換完列出這張圖上的圈請管理者確認；長寬比差超過 3% 時用黃色提醒位置可能跑掉。
import { AlertTriangle, ImagePlus, Info, RefreshCw, Trash2 } from 'lucide-react';
import { useRef, useState } from 'react';
import type { MapMarker } from '@shared/types';
import { aspectChanged, classAreasOf, markersOnMap, type MarkerRef } from '@shared/venueInfo';
import { useProject } from '../../stores/project';
import { useBaseMapUrl, useVenueImages } from '../../stores/venueImages';
import { Button, IconButton } from '../../ui/Button';
import { cn } from '../../ui/cn';
import { confirmDialog } from '../../ui/ConfirmDialog';
import { toast } from '../../ui/Toast';
import { MarkerEditorDialog } from './MarkerEditor';

const errText = (err: unknown, fallback: string) => (err instanceof Error ? err.message : fallback);

export function BaseMapsCard() {
  const maps = useVenueImages((s) => s.baseMaps);
  const input = useRef<HTMLInputElement>(null);
  const [busy, setBusy] = useState(false);
  /** 剛更換圖片的地圖：列出上面的圈請管理者確認 */
  const [replaced, setReplaced] = useState<{ mapId: string; shifted: boolean } | null>(null);

  const add = async (file: File | undefined) => {
    if (!file) return;
    setBusy(true);
    try {
      const name = file.name.replace(/\.[^.]+$/, '').slice(0, 40).trim() || '校園地圖';
      await useVenueImages.getState().addBaseMap(file, maps.length ? name : '全校配置圖');
      toast('已上傳校園地圖', 'success');
    } catch (err) {
      toast(errText(err, '上傳失敗'), 'error');
    } finally {
      setBusy(false);
      if (input.current) input.current.value = '';
    }
  };

  return (
    <section className="rounded-xl border border-indigo-200 bg-indigo-50/50 p-3" data-testid="base-maps">
      <h3 className="text-base font-bold text-slate-900">校園地圖</h3>
      <p className="mt-0.5 text-sm text-slate-600">上傳學校平面圖（圖片或 PDF，PDF 取第 1 頁），再到下面每個場地按「在地圖上標位置」圈出場地和檢錄處。老師點場地名稱、檢錄地點就會看到圈起來的位置。</p>
      <ul className="mt-2 space-y-2">
        {maps.map((m) => (
          <BaseMapRow key={m.id} mapId={m.id} name={m.name} onReplaced={(shifted) => setReplaced({ mapId: m.id, shifted })} />
        ))}
      </ul>
      {replaced && maps.some((m) => m.id === replaced.mapId) && (
        <ReplacedNotice mapId={replaced.mapId} shifted={replaced.shifted} onDismiss={() => setReplaced(null)} />
      )}
      <input
        ref={input}
        type="file"
        accept="image/*,application/pdf,.pdf"
        className="hidden"
        aria-label="上傳校園地圖"
        data-testid="base-map-input"
        onChange={(e) => void add(e.target.files?.[0])}
      />
      <Button className="mt-2" icon={<ImagePlus className="size-4" />} disabled={busy} onClick={() => input.current?.click()}>
        {busy ? '處理中…' : maps.length ? '再上傳一張校園地圖' : '上傳校園地圖'}
      </Button>
    </section>
  );
}

function BaseMapRow({ mapId, name, onReplaced }: { mapId: string; name: string; onReplaced: (shifted: boolean) => void }) {
  const url = useBaseMapUrl(mapId);
  const venues = useProject((s) => s.venues);
  const events = useProject((s) => s.events);
  const settings = useProject((s) => s.settings);
  const input = useRef<HTMLInputElement>(null);
  const [busy, setBusy] = useState(false);
  const [draft, setDraft] = useState(name);
  const used = markersOnMap(mapId, venues, events, classAreasOf(settings)).length;

  const rename = async () => {
    const next = draft.trim();
    if (!next || next === name) {
      setDraft(name);
      return;
    }
    try {
      await useVenueImages.getState().renameBaseMap(mapId, next.slice(0, 40));
      toast('已改名稱', 'success');
    } catch (err) {
      setDraft(name);
      toast(errText(err, '改名稱失敗'), 'error');
    }
  };

  const replace = async (file: File | undefined) => {
    if (!file) return;
    setBusy(true);
    try {
      const { oldAspect, newAspect } = await useVenueImages.getState().replaceBaseMap(mapId, file);
      toast(`已更換「${name}」的圖片`, 'success');
      onReplaced(aspectChanged(oldAspect, newAspect));
    } catch (err) {
      toast(errText(err, '更換失敗'), 'error');
    } finally {
      setBusy(false);
      if (input.current) input.current.value = '';
    }
  };

  const remove = async () => {
    const ok = await confirmDialog({
      title: '刪除校園地圖？',
      message: used
        ? `「${name}」上有 ${used} 個圈（場地或檢錄處）。刪除後這些圈不會再顯示（有上傳圖片的會改顯示圖片）。確定要刪除嗎？`
        : `確定要刪除「${name}」嗎？`,
      confirmText: '刪除',
      danger: true,
    });
    if (!ok) return;
    setBusy(true);
    try {
      await useVenueImages.getState().removeBaseMap(mapId);
      toast(`已刪除「${name}」`);
    } catch (err) {
      toast(errText(err, '刪除失敗'), 'error');
      setBusy(false);
    }
  };

  return (
    <li className="flex items-center gap-2 rounded-lg border border-slate-200 bg-white p-2" data-testid="base-map-row">
      <div className="size-16 shrink-0 overflow-hidden rounded-md border border-slate-200 bg-slate-100">
        {url && <img src={url} alt={name} className="size-full object-cover" data-testid="base-map-thumb" />}
      </div>
      <div className="min-w-0 flex-1">
        <input
          className="w-full min-h-10 rounded-lg border border-slate-200 px-2 text-base font-semibold focus:ring-2 focus:ring-blue-500 focus:outline-none"
          value={draft}
          maxLength={40}
          aria-label="地圖名稱"
          onChange={(e) => setDraft(e.target.value)}
          onBlur={() => void rename()}
          onKeyDown={(e) => {
            if (e.key === 'Enter') e.currentTarget.blur();
          }}
        />
        <div className="mt-0.5 text-xs text-slate-500">{used ? `上面有 ${used} 個圈` : '還沒有圈'}</div>
      </div>
      <input
        ref={input}
        type="file"
        accept="image/*,application/pdf,.pdf"
        className="hidden"
        aria-label={`更換「${name}」的圖片`}
        data-testid="base-map-replace-input"
        onChange={(e) => void replace(e.target.files?.[0])}
      />
      <Button size="sm" className="min-h-10 shrink-0" disabled={busy} icon={<RefreshCw className="size-3.5" />} onClick={() => input.current?.click()}>
        {busy ? '處理中…' : '更換圖片'}
      </Button>
      <IconButton label={`刪除「${name}」`} className="size-10 shrink-0 hover:text-rose-600" disabled={busy} onClick={() => void remove()}>
        <Trash2 className="size-4" />
      </IconButton>
    </li>
  );
}

/** 更換圖片後：「這張地圖上有 N 個標記，請確認位置」＋每個圈的「確認位置」按鈕 */
function ReplacedNotice({ mapId, shifted, onDismiss }: { mapId: string; shifted: boolean; onDismiss: () => void }) {
  const venues = useProject((s) => s.venues);
  const events = useProject((s) => s.events);
  const settings = useProject((s) => s.settings);
  const refs = markersOnMap(mapId, venues, events, classAreasOf(settings));
  const [editing, setEditing] = useState<MarkerRef | null>(null);
  const label = (r: MarkerRef) => {
    if (r.owner === 'event') return `賽程「${events.find((e) => e.id === r.id)?.title || '未命名賽程'}」的檢錄處`;
    if (r.owner === 'class') return `${r.id} 班的休息區`;
    const name = venues.find((v) => v.id === r.id)?.name ?? r.id;
    return r.field === 'mapMarker' ? `場地「${name}」` : `場地「${name}」的檢錄處`;
  };
  const save = (r: MarkerRef, marker: MapMarker | undefined) => {
    if (r.owner === 'event') useProject.getState().updateEvent(r.id, { checkInMarker: marker });
    else if (r.owner === 'class') {
      const { [r.id]: _, ...rest } = classAreasOf(useProject.getState().settings);
      const next = marker ? { ...rest, [r.id]: marker } : rest;
      useProject.getState().updateSettings({ classAreas: Object.keys(next).length ? next : undefined });
    }
    else useProject.getState().updateVenue(r.id, { [r.field]: marker });
  };
  const Icon = shifted ? AlertTriangle : Info;
  return (
    <div
      role="status"
      data-testid="base-map-replaced"
      data-shifted={shifted || undefined}
      className={cn('mt-2 rounded-lg border p-3 text-sm', shifted ? 'border-amber-400 bg-amber-50 text-amber-900' : 'border-blue-200 bg-blue-50 text-blue-900')}
    >
      <p className="flex items-start gap-1.5 font-bold">
        <Icon className="mt-0.5 size-4 shrink-0" aria-hidden />
        <span>
          {refs.length ? `這張地圖上有 ${refs.length} 個標記，請確認位置` : '這張地圖上還沒有標記'}
          {shifted && refs.length > 0 && '：新圖片的長寬比例和原本不同，圈的位置可能跑掉了'}
        </span>
      </p>
      {refs.length > 0 && (
        <ul className="mt-2 space-y-1">
          {refs.map((r) => (
            <li key={`${r.owner}-${r.id}-${r.field}`} className="flex items-center justify-between gap-2">
              <span className="min-w-0 break-words">{label(r)}</span>
              <Button size="sm" className="min-h-10 shrink-0" onClick={() => setEditing(r)}>
                確認位置
              </Button>
            </li>
          ))}
        </ul>
      )}
      <Button size="sm" variant="ghost" className="mt-2 min-h-10" onClick={onDismiss}>
        知道了
      </Button>
      {editing && (
        <MarkerEditorDialog
          open
          title={`確認位置：${label(editing)}`}
          value={editing.marker}
          onSave={(m) => save(editing, m)}
          onClose={() => setEditing(null)}
        />
      )}
    </div>
  );
}
