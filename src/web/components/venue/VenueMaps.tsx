// 場地地圖、檢錄地點的顯示：場地有位置（校園地圖上的圈或上傳的圖）時名稱可以點、檢錄地點有檢錄處地圖時可以點，
// 點了打開同一個看地圖視窗（MapViewerHost，掛在手機版、電腦版最外層）。要打開哪張圖見 shared/venueInfo.ts。
import { Map as MapIcon } from 'lucide-react';
import { useState, type KeyboardEvent, type MouseEvent, type ReactNode } from 'react';
import type { ScheduleEvent, Venue } from '@shared/types';
import { checkInMapSource, classAreaSource, venueMapSource } from '@shared/venueInfo';
import { PhotoViewer } from '../../features/results/ResultBits';
import { useCheckIn, type CheckInInfo } from '../../hooks/useCheckIn';
import { useProject } from '../../stores/project';
import { availabilityOf, useVenueImages, type MapViewerState } from '../../stores/venueImages';
import { cn } from '../../ui/cn';
import { Modal } from '../../ui/Modal';
import { MarkedMap, ZoomedMap } from './MarkedMap';

/** 看地圖的視窗（整個 App 一個）：上傳的圖直接顯示；校園地圖上的圈先放大到圈附近，下面再放全圖 */
export function MapViewerHost() {
  const viewer = useVenueImages((s) => s.viewer);
  const close = () => useVenueImages.getState().closeMap();
  if (viewer && !viewer.marker) return <PhotoViewer url={viewer.url} title={viewer.title} caption={viewer.caption} onClose={close} />;
  return (
    <Modal open={viewer !== null} onClose={close} title={viewer?.title ?? ''} variant="fullscreen" width="2xl">
      {viewer?.marker && <MarkerView key={viewer.url + JSON.stringify(viewer.marker)} viewer={viewer as MapViewerState & { marker: NonNullable<MapViewerState['marker']> }} />}
    </Modal>
  );
}

function MarkerView({ viewer }: { viewer: MapViewerState & { marker: NonNullable<MapViewerState['marker']> } }) {
  const [aspect, setAspect] = useState<number | null>(null);
  return (
    <div className="space-y-3" data-testid="photo-viewer">
      {viewer.caption && (
        <p className="text-center text-base font-bold text-slate-800" data-testid="photo-viewer-caption">
          {viewer.caption}
        </p>
      )}
      {aspect !== null && !viewer.fullOnly && (
        <section className="space-y-1">
          <h3 className="text-xs font-bold text-slate-500">放大（紅圈就是位置）</h3>
          <ZoomedMap src={viewer.url} marker={viewer.marker} alt={viewer.caption || viewer.title} aspect={aspect} />
        </section>
      )}
      <section className="space-y-1">
        {!viewer.fullOnly && <h3 className="text-xs font-bold text-slate-500">全圖</h3>}
        <MarkedMap
          src={viewer.url}
          marker={viewer.marker}
          alt={viewer.caption || viewer.title}
          className="overflow-hidden rounded-lg border border-slate-200"
          onAspect={setAspect}
        />
      </section>
      <p className="text-center text-xs text-slate-500">
        <a href={viewer.url} target="_blank" rel="noreferrer" className="font-semibold text-blue-700 underline">
          在新分頁打開原圖（可以放大）
        </a>
      </p>
    </div>
  );
}

/** 地圖可用狀態（三個欄位分開選，避免每次都產生新物件而一直重新渲染） */
function useAvailability() {
  const images = useVenueImages((s) => s.images);
  const eventImages = useVenueImages((s) => s.eventImages);
  const baseMaps = useVenueImages((s) => s.baseMaps);
  return availabilityOf({ images, eventImages, baseMaps });
}

/**
 * 可以點開地圖的文字。
 * inButton：放在整列可點的按鈕裡面（年級賽程、賽程卡片），不能再放 <button>，改用 role="button"，並且不觸發外層的點擊。
 * 點擊範圍用 ::after 往上下延伸到至少 40px，外觀不變。
 */
function MapTap({
  label,
  onOpen,
  inButton,
  testId,
  className,
  children,
}: {
  label: string;
  onOpen: () => void;
  inButton?: boolean;
  testId: string;
  className?: string;
  children: ReactNode;
}) {
  const cls = cn(
    'relative inline-flex items-center gap-0.5 rounded font-semibold text-blue-700 underline decoration-blue-300 decoration-dotted underline-offset-4',
    'hover:text-blue-800 hover:decoration-blue-500 focus-visible:outline-2 focus-visible:outline-blue-500',
    "after:absolute after:-inset-x-1 after:-inset-y-2.5 after:content-['']",
    className,
  );
  const body = (
    <>
      {children}
      <MapIcon className="size-3.5 shrink-0" aria-hidden />
    </>
  );
  if (!inButton) {
    return (
      <button type="button" className={cls} onClick={onOpen} aria-label={label} title={label} data-testid={testId}>
        {body}
      </button>
    );
  }
  const open = (e: MouseEvent | KeyboardEvent) => {
    e.stopPropagation();
    e.preventDefault();
    onOpen();
  };
  return (
    <span
      role="button"
      tabIndex={0}
      className={cls}
      aria-label={label}
      title={label}
      data-testid={testId}
      onClick={open}
      onKeyDown={(e) => {
        if (e.key === 'Enter' || e.key === ' ') open(e);
      }}
    >
      {body}
    </span>
  );
}

/** 賽程的場地名稱（「、」分隔）；有場地地圖的可以點 */
export function VenueNames({ event, inButton, className }: { event: Pick<ScheduleEvent, 'venueIds'>; inButton?: boolean; className?: string }) {
  const venues = useProject((s) => s.venues);
  const has = useAvailability();
  const ids = event.venueIds || [];
  return (
    <span className={cn('min-w-0', className)}>
      {ids.map((id, i) => {
        const v = venues.find((x) => x.id === id);
        const name = v?.name ?? id;
        const source = venueMapSource(v, has);
        return (
          <span key={`${id}-${i}`}>
            {i > 0 && '、'}
            {source ? (
              <MapTap
                label={`看${name}的場地地圖`}
                testId="venue-map-link"
                inButton={inButton}
                onOpen={() => useVenueImages.getState().openSource(source, `場地地圖：${name}`, venueCaption(v, name))}
              >
                {name}
              </MapTap>
            ) : (
              name
            )}
          </span>
        );
      })}
    </span>
  );
}

const venueCaption = (v: Venue | undefined, name: string) => (v?.subtitle ? `${name}（${v.subtitle}）` : name);

/**
 * 檢錄地點文字，前面加 prefix（例「・」「檢錄地點：」）；有檢錄處地圖的可以點。
 * 地圖依序：這個賽程的圈 → 這個賽程上傳的圖 → 場地的檢錄處圈 → 場地上傳的檢錄處地圖（shared/venueInfo.ts 的 checkInMapSource）。
 * 沒有地點文字但有地圖時，顯示「檢錄處地圖」連結；都沒有 = 不顯示。
 */
export function CheckInPlace({ event, info, prefix, inButton }: { event: ScheduleEvent; info: CheckInInfo; prefix?: string; inButton?: boolean }) {
  const venues = useProject((s) => s.venues);
  const target = checkInMapSource(event, venues, useAvailability());
  const { place } = info;
  if (!place && !target) return null;
  if (!target) {
    return (
      <>
        {prefix}
        <span data-testid="checkin-place">{place}</span>
      </>
    );
  }
  return (
    <>
      {prefix}
      <MapTap
        label={place ? `看檢錄處地圖：${place}` : '看檢錄處地圖'}
        testId="checkin-map-link"
        inButton={inButton}
        onOpen={() => useVenueImages.getState().openSource(target, '檢錄處地圖', place ? `檢錄處：${place}` : '檢錄處')}
      >
        <span data-testid="checkin-place">{place || '檢錄處地圖'}</span>
      </MapTap>
    </>
  );
}

/** 「本班休息區」連結（年級賽程選了班級時）；這班沒有標休息區 = 不顯示 */
export function ClassAreaLink({ classCode, className }: { classCode: string | null; className?: string }) {
  const settings = useProject((s) => s.settings);
  const source = classAreaSource(settings, classCode, useAvailability());
  if (!source || !classCode) return null;
  const name = `${classCode} 班`;
  return (
    <MapTap
      label={`看${name}的休息區`}
      testId="class-area-link"
      className={className}
      onOpen={() => useVenueImages.getState().openSource(source, '本班休息區', `${name}休息區`, { fullOnly: true })}
    >
      本班休息區
    </MapTap>
  );
}

/** 「檢錄 08:30・司令台左側」（地點可以點）；沒有提早檢錄時不顯示 */
export function CheckInText({ event, inButton, className }: { event: ScheduleEvent; inButton?: boolean; className?: string }) {
  const ci = useCheckIn(event);
  if (!ci) return null;
  return (
    <span className={className} data-testid="checkin-text">
      檢錄 {ci.time}
      <CheckInPlace event={event} info={ci} prefix="・" inButton={inButton} />
    </span>
  );
}
