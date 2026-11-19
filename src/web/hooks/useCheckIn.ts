// 賽程的檢錄時間、地點（沒有提早檢錄 = null）；地點見 shared/venueInfo.ts
import { checkInStart } from '@shared/schedule';
import { minToTime } from '@shared/time';
import type { ScheduleEvent } from '@shared/types';
import { checkInMapVenueOrder, checkInPlaceOf, checkInPlaceVenueId } from '@shared/venueInfo';
import { useProject } from '../stores/project';

export interface CheckInInfo {
  time: string;
  place: string;
  /** 檢錄地點來自哪個場地（找檢錄處地圖用）；null = 沒有 */
  placeVenueId: string | null;
  /** 賽程沒有自己的檢錄處地圖時，依序找這些場地的檢錄處地圖 */
  mapVenueIds: string[];
}

export function useCheckIn(event: ScheduleEvent): CheckInInfo | null {
  const venues = useProject((s) => s.venues);
  if (checkInStart(event) >= event.startMin) return null;
  return {
    time: minToTime(checkInStart(event)),
    place: checkInPlaceOf(event, venues),
    placeVenueId: checkInPlaceVenueId(event, venues),
    mapVenueIds: checkInMapVenueOrder(event, venues),
  };
}
