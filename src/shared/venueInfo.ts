// 檢錄地點與場地地圖（前端、Worker 共用；資料表見 migrations/0010_venue_maps.sql）
// 檢錄地點：場地有預設值（venue.checkInPlace），賽程可以另外指定（event.checkInPlace；空白 = 用場地的）。
import type { MapMarker, ScheduleEvent, Venue } from './types';

/** 檢錄地點最多幾個字 */
export const CHECK_IN_PLACE_MAX = 40;

export const VENUE_IMAGE_KINDS = ['venue', 'checkin'] as const;
export type VenueImageKind = (typeof VENUE_IMAGE_KINDS)[number];

export const VENUE_IMAGE_LABELS: Record<VenueImageKind, string> = { venue: '場地地圖', checkin: '檢錄處地圖' };

/** GET /api/projects/:id/venue-images 的一筆（不含圖片內容） */
export interface VenueImageMeta {
  venueId: string;
  kind: VenueImageKind;
  size: number;
  updatedAt: number;
}

const text = (v: unknown): string => (typeof v === 'string' ? v.trim() : '');

/** 場地的檢錄地點（沒有 = 空字串） */
export function venueCheckInPlace(venue: Venue | undefined): string {
  return text(venue?.checkInPlace);
}

/** 賽程的場地（依賽程中的順序；找不到的略過） */
function venuesOf(ev: Pick<ScheduleEvent, 'venueIds'>, venues: Venue[]): Venue[] {
  return (ev.venueIds || []).map((id) => venues.find((v) => v.id === id)).filter((v): v is Venue => Boolean(v));
}

/** 場地的預設檢錄地點：第一個有填檢錄地點的場地；都沒有 = 空字串 */
export function defaultCheckInPlace(ev: Pick<ScheduleEvent, 'venueIds'>, venues: Venue[]): string {
  for (const v of venuesOf(ev, venues)) {
    const place = venueCheckInPlace(v);
    if (place) return place;
  }
  return '';
}

/** 賽程的檢錄地點：賽程有指定就用賽程的，否則用場地的預設值；都沒有 = 空字串 */
export function checkInPlaceOf(ev: Pick<ScheduleEvent, 'venueIds' | 'checkInPlace'>, venues: Venue[]): string {
  return text(ev.checkInPlace) || defaultCheckInPlace(ev, venues);
}

/**
 * 檢錄地點來自哪個場地（用來找「檢錄處地圖」）：
 * 賽程沒有另外指定 → 提供預設值的場地；賽程有指定 → 檢錄地點文字相同的場地；都不是 = null（不顯示地圖）
 */
export function checkInPlaceVenueId(ev: Pick<ScheduleEvent, 'venueIds' | 'checkInPlace'>, venues: Venue[]): string | null {
  const place = checkInPlaceOf(ev, venues);
  if (!place) return null;
  return venuesOf(ev, venues).find((v) => venueCheckInPlace(v) === place)?.id ?? null;
}


/**
 * 找場地檢錄處地圖的順序（賽程沒有自己的檢錄處地圖時用）：
 * 提供檢錄地點的場地優先，其次依賽程的場地順序（找不到的場地略過）。呼叫端取第一個有檢錄處地圖的。
 */
export function checkInMapVenueOrder(ev: Pick<ScheduleEvent, 'venueIds' | 'checkInPlace'>, venues: Venue[]): string[] {
  const first = checkInPlaceVenueId(ev, venues);
  const rest = venuesOf(ev, venues).map((v) => v.id);
  return [...new Set(first ? [first, ...rest] : rest)];
}

/** 個別賽程的圖片種類（目前只有檢錄處地圖；沒有 = 用場地的） */
export const EVENT_IMAGE_KINDS = ['checkin'] as const;
export type EventImageKind = (typeof EVENT_IMAGE_KINDS)[number];

export interface EventImageMeta {
  eventId: string;
  kind: EventImageKind;
  size: number;
  updatedAt: number;
}

// ---- 校園地圖（底圖）＋圈 ----

/** 圈的半徑範圍（佔圖寬的比例） */
export const MARKER_R_MIN = 0.005;
export const MARKER_R_MAX = 0.5;
/** 新圈的預設半徑 */
export const MARKER_R_DEFAULT = 0.04;

/** GET /api/projects/:id/base-maps 的一筆（不含圖片內容） */
export interface BaseMapMeta {
  id: string;
  name: string;
  size: number;
  updatedAt: number;
}

/** 有哪些圖可以用（判斷「點了打開什麼」用） */
export interface MapAvailability {
  /** 這張校園地圖還在嗎 */
  baseMap: (mapId: string) => boolean;
  /** 場地上傳的圖片 */
  venueImage: (venueId: string, kind: VenueImageKind) => boolean;
  /** 賽程上傳的檢錄處地圖 */
  eventImage: (eventId: string) => boolean;
}

/** 點了打開什麼：校園地圖＋圈，或上傳的圖片 */
export type MapSource =
  | { type: 'marker'; marker: MapMarker }
  | { type: 'venueImage'; venueId: string; kind: VenueImageKind }
  | { type: 'eventImage'; eventId: string };

/** 圈有效：是物件、數字合理、底圖還在 */
export function validMarker(m: unknown, has: Pick<MapAvailability, 'baseMap'>): m is MapMarker {
  if (!m || typeof m !== 'object') return false;
  const { mapId, x, y, r } = m as Record<string, unknown>;
  const n = (v: unknown, lo: number, hi: number) => typeof v === 'number' && Number.isFinite(v) && v >= lo && v <= hi;
  return typeof mapId === 'string' && has.baseMap(mapId) && n(x, 0, 1) && n(y, 0, 1) && n(r, MARKER_R_MIN, MARKER_R_MAX);
}

/** 場地地圖：校園地圖上的圈優先，其次上傳的場地地圖；都沒有 = null */
export function venueMapSource(venue: Venue | undefined, has: MapAvailability): MapSource | null {
  if (!venue) return null;
  if (validMarker(venue.mapMarker, has)) return { type: 'marker', marker: venue.mapMarker };
  if (has.venueImage(venue.id, 'venue')) return { type: 'venueImage', venueId: venue.id, kind: 'venue' };
  return null;
}

/**
 * 檢錄處地圖，依序：這個賽程的圈 → 這個賽程上傳的圖 → 場地的檢錄處圈 → 場地上傳的檢錄處地圖。
 * 場地依 checkInMapVenueOrder 找第一個有圈或圖的（同一個場地圈優先）。都沒有 = null。
 */
export function checkInMapSource(ev: Pick<ScheduleEvent, 'id' | 'venueIds' | 'checkInPlace' | 'checkInMarker'>, venues: Venue[], has: MapAvailability): MapSource | null {
  if (validMarker(ev.checkInMarker, has)) return { type: 'marker', marker: ev.checkInMarker };
  if (has.eventImage(ev.id)) return { type: 'eventImage', eventId: ev.id };
  for (const id of checkInMapVenueOrder(ev, venues)) {
    const v = venues.find((x) => x.id === id);
    if (validMarker(v?.checkInMarker, has)) return { type: 'marker', marker: v.checkInMarker };
    if (has.venueImage(id, 'checkin')) return { type: 'venueImage', venueId: id, kind: 'checkin' };
  }
  return null;
}

/** 用到某張校園地圖的圈（更換圖片後請管理者確認位置） */
export type MarkerRef =
  | { owner: 'venue'; field: 'mapMarker' | 'checkInMarker'; id: string; marker: MapMarker }
  | { owner: 'event'; field: 'checkInMarker'; id: string; marker: MapMarker }
  | { owner: 'class'; field: 'classArea'; id: string; marker: MapMarker };

export function markersOnMap(
  mapId: string,
  venues: Venue[],
  events: Pick<ScheduleEvent, 'id' | 'checkInMarker'>[],
  classAreas: Record<string, MapMarker> = {},
): MarkerRef[] {
  const out: MarkerRef[] = [];
  for (const v of venues) {
    if (v.mapMarker?.mapId === mapId) out.push({ owner: 'venue', field: 'mapMarker', id: v.id, marker: v.mapMarker });
    if (v.checkInMarker?.mapId === mapId) out.push({ owner: 'venue', field: 'checkInMarker', id: v.id, marker: v.checkInMarker });
  }
  for (const e of events) if (e.checkInMarker?.mapId === mapId) out.push({ owner: 'event', field: 'checkInMarker', id: e.id, marker: e.checkInMarker });
  for (const [code, m] of Object.entries(classAreas)) if (m.mapId === mapId) out.push({ owner: 'class', field: 'classArea', id: code, marker: m });
  return out;
}

// ---- 各班休息區（settings.classAreas：三碼班級 → 圈） ----

/** 設定裡的各班休息區（格式不對的略過；不檢查底圖還在不在） */
export function classAreasOf(settings: { classAreas?: unknown } | undefined): Record<string, MapMarker> {
  const raw = settings?.classAreas;
  const out: Record<string, MapMarker> = {};
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return out;
  for (const [code, m] of Object.entries(raw as Record<string, unknown>)) {
    if (/^\d{3}$/.test(code) && validMarker(m, { baseMap: () => true })) out[code] = m;
  }
  return out;
}

/** 某班的休息區（沒有標、或底圖已刪除 = null） */
export function classAreaSource(settings: { classAreas?: unknown } | undefined, code: string | null, has: Pick<MapAvailability, 'baseMap'>): MapSource | null {
  if (!code) return null;
  const m = classAreasOf(settings)[code];
  return m && validMarker(m, has) ? { type: 'marker', marker: m } : null;
}

/** 更換圖片後長寬比差多少才算「位置可能跑掉」（3%） */
export const ASPECT_TOLERANCE = 0.03;

/** 新舊圖的長寬比差超過 3%；讀不到 = false */
export function aspectChanged(oldAspect: number | null, newAspect: number | null): boolean {
  if (!oldAspect || !newAspect) return false;
  return Math.abs(newAspect - oldAspect) / oldAspect > ASPECT_TOLERANCE;
}
