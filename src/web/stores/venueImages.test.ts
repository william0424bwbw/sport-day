import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

// 地圖清單讀取失敗時要自動重試（網路慢、伺服器暫時沒回應時，地圖紅圈不能就此消失）
const fetchVenueImages = vi.fn();
vi.mock('../services/api', async (orig) => ({ ...(await orig<typeof import('../services/api')>()), fetchVenueImages }));

const ok = { images: [], eventImages: [], baseMaps: [{ id: 'map-1', name: '全校配置圖', updatedAt: 1 }] };

describe('useVenueImages.load', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    fetchVenueImages.mockReset();
  });
  afterEach(() => vi.useRealTimers());

  it('前兩次讀不到，第三次讀到：清單有讀進來，loaded 變成 true', async () => {
    const { useVenueImages } = await import('./venueImages');
    fetchVenueImages.mockRejectedValueOnce(new Error('502')).mockRejectedValueOnce(new Error('timeout')).mockResolvedValueOnce(ok);
    expect(useVenueImages.getState().loaded).toBe(false);
    const done = useVenueImages.getState().load();
    await vi.advanceTimersByTimeAsync(2_000);
    await vi.advanceTimersByTimeAsync(5_000);
    await done;
    expect(fetchVenueImages).toHaveBeenCalledTimes(3);
    expect(useVenueImages.getState().baseMaps.map((m) => m.id)).toEqual(['map-1']);
    expect(useVenueImages.getState().loaded).toBe(true);
  });

  it('一直讀不到：試 4 次就停，原本的清單不變', async () => {
    const { useVenueImages } = await import('./venueImages');
    useVenueImages.setState({ baseMaps: [], loaded: false });
    fetchVenueImages.mockRejectedValue(new Error('offline'));
    const done = useVenueImages.getState().load();
    await vi.advanceTimersByTimeAsync(30_000);
    await done;
    expect(fetchVenueImages).toHaveBeenCalledTimes(4);
    expect(useVenueImages.getState().loaded).toBe(false);
  });
});
