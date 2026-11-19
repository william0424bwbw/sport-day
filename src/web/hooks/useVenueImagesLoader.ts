// 讀場地地圖清單：換專案、賽程有新版本、回到這個分頁時重新讀（清單很小，不含圖片內容）
import { useEffect } from 'react';
import { useSession } from '../stores/session';
import { useVenueImages } from '../stores/venueImages';

export function useVenueImagesLoader(): void {
  const projectId = useSession((s) => s.projectId);
  const version = useSession((s) => s.sync.updatedAt);
  useEffect(() => {
    void useVenueImages.getState().load();
  }, [projectId, version]);
  useEffect(() => {
    const onVisible = () => {
      if (document.visibilityState === 'visible') void useVenueImages.getState().load();
    };
    document.addEventListener('visibilitychange', onVisible);
    return () => document.removeEventListener('visibilitychange', onVisible);
  }, []);
}
