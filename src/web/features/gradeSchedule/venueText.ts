/** 4 個場地以上（例如全校典禮）縮成「全場（N 處）」，完整場地在細節裡看（年級賽程、簡易賽程表共用） */
export const MANY_VENUES = 4;

export function venueText(names: string[]): string {
  return names.length >= MANY_VENUES ? `全場（${names.length} 處）` : names.join('、');
}
