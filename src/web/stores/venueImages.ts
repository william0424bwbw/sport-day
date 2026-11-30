// 場地地圖（場地地圖、檢錄處地圖）與賽程的檢錄處地圖：和賽程分開讀；所有人都能看，管理者上傳。
// 另外管理「看地圖」的彈出視窗（任何畫面點場地名稱或檢錄地點都開同一個）。
import { create } from 'zustand';
import type { MapMarker } from '@shared/types';
import type { BaseMapMeta, EventImageMeta, MapAvailability, MapSource, VenueImageKind, VenueImageMeta } from '@shared/venueInfo';
import {
  baseMapUrl,
  deleteBaseMap,
  deleteImage,
  fetchVenueImages,
  imageUrl,
  newMapId,
  renameBaseMap,
  uploadBaseMap,
  uploadImage,
  type ImageTarget,
} from '../services/api';
import { toMapImage } from '../components/venue/pdfToImage';
import { shrinkPhoto } from '../features/results/photo';
import { useSession } from './session';

/** 場地 id → 種類 → 更新時間 */
export type VenueImageIndex = Record<string, Partial<Record<VenueImageKind, number>>>;
/** 賽程 id → 檢錄處地圖的更新時間 */
export type EventImageIndex = Record<string, number>;

export interface MapViewerState {
  url: string;
  /** 校園地圖上的圈（沒有 = 上傳的圖片，直接顯示） */
  marker?: MapMarker;
  /** 視窗標題，例「場地地圖：田徑場」 */
  title: string;
  /** 圖片下方的說明，例「檢錄處：司令台左側」 */
  caption: string;
  /** 只顯示全圖，不放大到圈附近（各班休息區：圈小、放大反而看不出在哪） */
  fullOnly?: boolean;
}

interface VenueImagesStore {
  images: VenueImageIndex;
  eventImages: EventImageIndex;
  /** 校園地圖（依上傳順序） */
  baseMaps: BaseMapMeta[];
  /** 讀過清單了沒（還沒讀到前，畫面不要說「還沒有地圖」） */
  loaded: boolean;
  viewer: MapViewerState | null;
  /** 上傳新的校園地圖，回傳 id */
  addBaseMap: (file: Blob, name: string) => Promise<string>;
  /** 更換圖片（id 不變，圈都還在）；回傳新舊圖的高／寬（讀不到 = null），用來提醒確認位置 */
  replaceBaseMap: (mapId: string, file: Blob) => Promise<{ oldAspect: number | null; newAspect: number | null }>;
  renameBaseMap: (mapId: string, name: string) => Promise<void>;
  removeBaseMap: (mapId: string) => Promise<void>;
  /** 打開 shared/venueInfo.ts 算出來的地圖（圈或上傳的圖） */
  openSource: (source: MapSource, title: string, caption: string, opts?: { fullOnly?: boolean }) => void;
  load: () => Promise<void>;
  upload: (target: ImageTarget, file: Blob) => Promise<void>;
  remove: (target: ImageTarget) => Promise<void>;
  /** 打開地圖（沒有這張圖時不動作） */
  openMap: (target: ImageTarget, title: string, caption: string) => void;
  closeMap: () => void;
}

/** 讀地圖清單失敗時，隔多久再試（毫秒） */
const LOAD_RETRY_MS = [2_000, 5_000, 15_000];

const venueIndex = (list: VenueImageMeta[]): VenueImageIndex => {
  const out: VenueImageIndex = {};
  for (const m of list) (out[m.venueId] ??= {})[m.kind] = m.updatedAt;
  return out;
};
const eventIndex = (list: EventImageMeta[]): EventImageIndex => Object.fromEntries(list.map((m) => [m.eventId, m.updatedAt]));

const adminToken = () => {
  const s = useSession.getState();
  return s.sync.adminVerified ? s.adminToken : '';
};

/** 這張圖片的更新時間（沒有 = undefined） */
export const versionOf = (s: Pick<VenueImagesStore, 'images' | 'eventImages'>, t: ImageTarget): number | undefined =>
  t.owner === 'venue' ? s.images[t.id]?.[t.kind] : s.eventImages[t.id];

export const useVenueImages = create<VenueImagesStore>()((set, get) => {
  const setVersion = (t: ImageTarget, v: number | undefined) => {
    if (t.owner === 'venue') {
      const entry = { ...get().images[t.id] };
      if (v === undefined) delete entry[t.kind];
      else entry[t.kind] = v;
      set({ images: { ...get().images, [t.id]: entry } });
    } else {
      const next = { ...get().eventImages };
      if (v === undefined) delete next[t.id];
      else next[t.id] = v;
      set({ eventImages: next });
    }
  };

  const token = () => {
    const t = adminToken();
    if (!t) throw new Error('需要管理者密碼');
    return t;
  };
  const pid = () => useSession.getState().projectId;
  const putMap = (meta: BaseMapMeta) => {
    const maps = get().baseMaps;
    set({ baseMaps: maps.some((m) => m.id === meta.id) ? maps.map((m) => (m.id === meta.id ? meta : m)) : [...maps, meta] });
  };

  return {
    images: {},
    eventImages: {},
    baseMaps: [],
    loaded: false,
    viewer: null,

    addBaseMap: async (file, name) => {
      const blob = await shrinkPhoto(await toMapImage(file), BASE_MAP_MAX_SIDE);
      const meta = await uploadBaseMap(pid(), newMapId(), blob, token(), name);
      putMap(meta);
      return meta.id;
    },
    replaceBaseMap: async (mapId, file) => {
      const old = get().baseMaps.find((m) => m.id === mapId);
      const oldAspect = old ? await imageAspect(baseMapUrl(pid(), mapId, old.updatedAt)) : null;
      const blob = await shrinkPhoto(await toMapImage(file), BASE_MAP_MAX_SIDE);
      const newAspect = await imageAspect(blob);
      putMap(await uploadBaseMap(pid(), mapId, blob, token()));
      return { oldAspect, newAspect };
    },
    renameBaseMap: async (mapId, name) => {
      await renameBaseMap(pid(), mapId, name, token());
      set({ baseMaps: get().baseMaps.map((m) => (m.id === mapId ? { ...m, name } : m)) });
    },
    removeBaseMap: async (mapId) => {
      await deleteBaseMap(pid(), mapId, token());
      set({ baseMaps: get().baseMaps.filter((m) => m.id !== mapId) });
    },
    openSource: (source, title, caption, opts) => {
      if (source.type === 'marker') {
        const map = get().baseMaps.find((m) => m.id === source.marker.mapId);
        if (!map) return;
        set({ viewer: { url: baseMapUrl(pid(), map.id, map.updatedAt), marker: source.marker, title, caption, fullOnly: opts?.fullOnly } });
        return;
      }
      const target: ImageTarget =
        source.type === 'eventImage' ? { owner: 'event', id: source.eventId, kind: 'checkin' } : { owner: 'venue', id: source.venueId, kind: source.kind };
      get().openMap(target, title, caption);
    },

    load: async () => {
      // 網路慢、伺服器暫時沒回應時隔幾秒再試（以前只讀一次，失敗後要等賽程有新版本才會再讀，地圖紅圈都不見）
      for (let attempt = 0; attempt < LOAD_RETRY_MS.length + 1; attempt++) {
        if (attempt) await new Promise((r) => setTimeout(r, LOAD_RETRY_MS[attempt - 1]));
        try {
          const res = await fetchVenueImages(useSession.getState().projectId);
          set({ images: venueIndex(res.images), eventImages: eventIndex(res.eventImages), baseMaps: res.baseMaps, loaded: true });
          return;
        } catch {
          // 離線或讀不到：維持原本的（只是少了地圖，不影響賽程），稍後再試
        }
      }
    },

    upload: async (target, file) => {
      const token = adminToken();
      if (!token) throw new Error('需要管理者密碼');
      const blob = await shrinkPhoto(file);
      setVersion(target, await uploadImage(useSession.getState().projectId, target, blob, token));
    },

    remove: async (target) => {
      const token = adminToken();
      if (!token) throw new Error('需要管理者密碼');
      await deleteImage(useSession.getState().projectId, target, token);
      setVersion(target, undefined);
    },

    openMap: (target, title, caption) => {
      const v = versionOf(get(), target);
      if (!v) return;
      set({ viewer: { url: imageUrl(useSession.getState().projectId, target, v), title, caption } });
    },
    closeMap: () => set({ viewer: null }),
  };
});

/** 圖片的高／寬；讀不到 = null */
async function imageAspect(src: string | Blob): Promise<number | null> {
  const url = typeof src === 'string' ? src : URL.createObjectURL(src);
  try {
    const img = new Image();
    img.src = url;
    await img.decode();
    return img.naturalWidth ? img.naturalHeight / img.naturalWidth : null;
  } catch {
    return null;
  } finally {
    if (typeof src !== 'string') URL.revokeObjectURL(url);
  }
}

/** 校園地圖要保留較多細節（教室名稱）：長邊最多 2400px，仍壓在 1.5 MB 以內 */
const BASE_MAP_MAX_SIDE = 2400;

/** 有哪些圖可以用（給 shared/venueInfo.ts 的 venueMapSource、checkInMapSource） */
export function availabilityOf(s: Pick<VenueImagesStore, 'images' | 'eventImages' | 'baseMaps'>): MapAvailability {
  return {
    baseMap: (id) => s.baseMaps.some((m) => m.id === id),
    venueImage: (venueId, kind) => Boolean(s.images[venueId]?.[kind]),
    eventImage: (eventId) => Boolean(s.eventImages[eventId]),
  };
}

/** 校園地圖的網址；沒有這張 = null */
export function useBaseMapUrl(mapId: string | null | undefined): string | null {
  const v = useVenueImages((s) => (mapId ? s.baseMaps.find((m) => m.id === mapId)?.updatedAt : undefined));
  const projectId = useSession((s) => s.projectId);
  return mapId && v ? baseMapUrl(projectId, mapId, v) : null;
}

/** 某張圖片的網址；沒有 = null */
export function useImageUrl(target: ImageTarget | null): string | null {
  const v = useVenueImages((s) => (target ? versionOf(s, target) : undefined));
  const projectId = useSession((s) => s.projectId);
  return target && v ? imageUrl(projectId, target, v) : null;
}
