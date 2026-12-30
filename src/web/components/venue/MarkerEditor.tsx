// 在校園地圖上標位置（管理者）：選一張校園地圖 → 點一下放紅圈、拖曳移動、滑桿調大小 → 儲存。
// 管理場地（場地位置、檢錄處）、賽程編輯（這個賽程的檢錄處）、更換校園地圖後的確認清單共用。
import { MapPinned, Trash2 } from 'lucide-react';
import { useState } from 'react';
import type { MapMarker } from '@shared/types';
import { MARKER_R_DEFAULT, MARKER_R_MAX, MARKER_R_MIN } from '@shared/venueInfo';
import { useBaseMapUrl, useVenueImages } from '../../stores/venueImages';
import { Button } from '../../ui/Button';
import { SelectField } from '../../ui/Field';
import { Modal } from '../../ui/Modal';
import { MarkedMap } from './MarkedMap';

/** 滑桿的範圍（佔圖寬的 %）：太小看不到、太大沒意義 */
const SLIDER_MIN = 1;
const SLIDER_MAX = 20;

export function MarkerEditorDialog({
  open,
  title,
  value,
  onSave,
  onClose,
  clearLabel = '清除標記',
}: {
  open: boolean;
  title: string;
  value: MapMarker | undefined;
  /** undefined = 清除 */
  onSave: (marker: MapMarker | undefined) => void;
  onClose: () => void;
  clearLabel?: string;
}) {
  return (
    <Modal open={open} onClose={onClose} title={title} variant="fullscreen" width="2xl">
      {open && <EditorBody value={value} onSave={onSave} onClose={onClose} clearLabel={clearLabel} />}
    </Modal>
  );
}

function EditorBody({
  value,
  onSave,
  onClose,
  clearLabel,
}: {
  value: MapMarker | undefined;
  onSave: (marker: MapMarker | undefined) => void;
  onClose: () => void;
  clearLabel: string;
}) {
  const maps = useVenueImages((s) => s.baseMaps);
  const initialMap = value && maps.some((m) => m.id === value.mapId) ? value.mapId : (maps[0]?.id ?? '');
  const [mapId, setMapId] = useState(initialMap);
  // 圈的位置（換地圖時保留大小、清掉位置）
  const [pos, setPos] = useState<{ x: number; y: number } | null>(value && value.mapId === initialMap ? { x: value.x, y: value.y } : null);
  const [r, setR] = useState(value?.r ?? MARKER_R_DEFAULT);
  const url = useBaseMapUrl(mapId);

  if (!maps.length) {
    return (
      <div className="space-y-3 text-sm text-slate-600">
        <p>還沒有校園地圖。請先在後台「場地・比賽日」場地最上面的「校園地圖」上傳一張學校平面圖。</p>
        <Button onClick={onClose}>關閉</Button>
      </div>
    );
  }

  const save = () => {
    if (!pos) return;
    onSave({ mapId, x: round(pos.x), y: round(pos.y), r: round(r) });
    onClose();
  };

  return (
    <div className="space-y-3" data-testid="marker-editor">
      <div className="grid gap-2 sm:grid-cols-[1fr_auto] sm:items-end">
        <SelectField
          label="校園地圖"
          value={mapId}
          onChange={(e) => {
            setMapId(e.target.value);
            setPos(null);
          }}
        >
          {maps.map((m) => (
            <option key={m.id} value={m.id}>
              {m.name}
            </option>
          ))}
        </SelectField>
        <label className="flex min-h-11 items-center gap-2 text-sm font-semibold text-slate-700">
          圈的大小
          <input
            type="range"
            min={SLIDER_MIN}
            max={SLIDER_MAX}
            step={0.5}
            value={Math.min(SLIDER_MAX, Math.max(SLIDER_MIN, r * 100))}
            onChange={(e) => setR(Math.min(MARKER_R_MAX, Math.max(MARKER_R_MIN, Number(e.target.value) / 100)))}
            className="h-11 w-40 accent-red-600"
            aria-label="圈的大小"
            data-testid="marker-size"
          />
        </label>
      </div>
      <p className="flex items-center gap-1.5 text-sm text-slate-600">
        <MapPinned className="size-4 shrink-0 text-red-600" aria-hidden />
        {pos ? '可以拖曳紅圈移動位置，或點別的地方重新放。' : '在地圖上點一下要圈的位置。'}
      </p>
      {url && (
        <div className="overflow-hidden rounded-lg border border-slate-300">
          <MarkedMap src={url} alt="校園地圖" marker={pos ? { ...pos, r } : null} onPointer={(p) => setPos(p)} />
        </div>
      )}
      <div className="sticky bottom-0 flex flex-wrap gap-2 border-t border-slate-100 bg-white py-3">
        <Button variant="primary" onClick={save} disabled={!pos} data-testid="marker-save">
          儲存位置
        </Button>
        <Button onClick={onClose}>取消</Button>
        {value && (
          <Button
            variant="ghost"
            className="ml-auto text-rose-600 hover:bg-rose-50"
            icon={<Trash2 className="size-4" />}
            onClick={() => {
              onSave(undefined);
              onClose();
            }}
          >
            {clearLabel}
          </Button>
        )}
      </div>
    </div>
  );
}

const round = (v: number) => Math.round(v * 10000) / 10000;

/** 一個「地圖上的位置」欄位：目前狀態＋「在地圖上標位置」按鈕（打開 MarkerEditorDialog） */
export function MarkerField({
  label,
  value,
  onChange,
  dialogTitle,
  emptyText = '還沒有標',
  clearLabel = '清除標記',
  testId,
}: {
  label: string;
  value: MapMarker | undefined;
  onChange: (marker: MapMarker | undefined) => void;
  dialogTitle: string;
  /** 沒有標記時的說明（例「使用場地預設」） */
  emptyText?: string;
  clearLabel?: string;
  testId: string;
}) {
  const [open, setOpen] = useState(false);
  const maps = useVenueImages((s) => s.baseMaps);
  const map = value ? maps.find((m) => m.id === value.mapId) : undefined;
  const status = !value ? emptyText : map ? `已標在「${map.name}」` : '標記的校園地圖已刪除，請重新標';
  return (
    <div className="min-w-0 rounded-lg border border-slate-200 bg-slate-50 p-2" data-testid={testId}>
      <div className="text-xs font-bold text-slate-600">{label}</div>
      <div className="mt-0.5 text-sm text-slate-700" data-testid="marker-status">
        {status}
      </div>
      <div className="mt-1.5 flex flex-wrap gap-1">
        <Button size="sm" className="min-h-10" icon={<MapPinned className="size-3.5" />} onClick={() => setOpen(true)} disabled={!maps.length}>
          {value ? '修改位置' : '在地圖上標位置'}
        </Button>
        {value && (
          <Button size="sm" variant="ghost" className="min-h-10 text-rose-600 hover:bg-rose-50" onClick={() => onChange(undefined)}>
            {clearLabel}
          </Button>
        )}
      </div>
      {!maps.length && <p className="mt-1 text-xs text-slate-400">先在後台「場地・比賽日」上傳校園地圖</p>}
      <MarkerEditorDialog open={open} title={dialogTitle} value={value} onSave={onChange} onClose={() => setOpen(false)} clearLabel={clearLabel} />
    </div>
  );
}
