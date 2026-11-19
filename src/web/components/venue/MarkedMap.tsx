// 校園地圖＋紅圈（看地圖、標位置共用）。
// 圈的位置：x、r 是佔圖寬的比例，y 是佔圖高的比例（見 shared/venueInfo.ts）。
import { useState, type PointerEvent, type ReactNode } from 'react';
import type { MapMarker } from '@shared/types';
import { cn } from '../../ui/cn';

/** 紅圈（半透明填色＋紅框），放在 position: relative 的地圖外框裡 */
function Circle({ marker }: { marker: Pick<MapMarker, 'x' | 'y' | 'r'> }) {
  return (
    <span
      aria-hidden
      data-testid="map-circle"
      className="pointer-events-none absolute aspect-square -translate-x-1/2 -translate-y-1/2 rounded-full border-[3px] border-red-600 bg-red-500/20 shadow-[0_0_0_2px_rgba(255,255,255,0.85)]"
      style={{ left: `${marker.x * 100}%`, top: `${marker.y * 100}%`, width: `${marker.r * 200}%` }}
    />
  );
}

/** 地圖圖片＋圈（寬度撐滿外框） */
export function MarkedMap({
  src,
  marker,
  alt,
  className,
  onAspect,
  onPointer,
  children,
}: {
  src: string;
  marker?: Pick<MapMarker, 'x' | 'y' | 'r'> | null;
  alt: string;
  className?: string;
  /** 圖片載入後回報高／寬 */
  onAspect?: (aspect: number) => void;
  /** 標位置：點或拖曳時回報位置（比例） */
  onPointer?: (p: { x: number; y: number }, phase: 'down' | 'move') => void;
  children?: ReactNode;
}) {
  const [dragging, setDragging] = useState(false);
  const at = (e: PointerEvent<HTMLDivElement>) => {
    const rect = e.currentTarget.getBoundingClientRect();
    const clamp = (v: number) => Math.min(1, Math.max(0, v));
    return { x: clamp((e.clientX - rect.left) / rect.width), y: clamp((e.clientY - rect.top) / rect.height) };
  };
  return (
    <div
      className={cn('relative select-none', onPointer && 'cursor-crosshair touch-none', className)}
      data-testid="marked-map"
      onPointerDown={
        onPointer &&
        ((e) => {
          e.currentTarget.setPointerCapture(e.pointerId);
          setDragging(true);
          onPointer(at(e), 'down');
        })
      }
      onPointerMove={onPointer && dragging ? (e) => onPointer(at(e), 'move') : undefined}
      onPointerUp={onPointer ? () => setDragging(false) : undefined}
      onPointerCancel={onPointer ? () => setDragging(false) : undefined}
    >
      <img
        src={src}
        alt={alt}
        draggable={false}
        className="block h-auto w-full"
        onLoad={(e) => {
          const img = e.currentTarget;
          if (img.naturalWidth) onAspect?.(img.naturalHeight / img.naturalWidth);
        }}
      />
      {marker && <Circle marker={marker} />}
      {children}
    </div>
  );
}

/** 放大到圈附近的一塊（手機上看得清楚）：外框 4:3，圈在正中間 */
export function ZoomedMap({ src, marker, alt, aspect }: { src: string; marker: Pick<MapMarker, 'x' | 'y' | 'r'>; alt: string; aspect: number }) {
  // 放大倍數：讓圈的直徑約佔外框寬的 1/3，最少 1.5 倍、最多 8 倍
  const zoom = Math.min(8, Math.max(1.5, 1 / (marker.r * 6)));
  const BOX = 0.75; // 外框高／寬
  // 圖片寬 = zoom × 外框寬；把圈移到外框中心，邊緣不留白
  const imgH = zoom * aspect; // 以外框寬為 1
  const left = Math.min(0, Math.max(1 - zoom, 0.5 - marker.x * zoom));
  const top = Math.min(0, Math.max(BOX - imgH, BOX / 2 - marker.y * imgH));
  return (
    <div className="relative w-full overflow-hidden rounded-lg border border-slate-200 bg-slate-100" style={{ aspectRatio: `${1 / BOX}` }} data-testid="zoomed-map">
      <div className="absolute" style={{ width: `${zoom * 100}%`, left: `${left * 100}%`, top: `${(top / BOX) * 100}%` }}>
        <MarkedMap src={src} marker={marker} alt={alt} />
      </div>
    </div>
  );
}
