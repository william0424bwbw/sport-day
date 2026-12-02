// 檢錄名單要印給誰：每個賽程在編輯畫面勾選（例如檢錄、起點、終點、發令、播報、第一～三接力區），
// 列印檢錄名單時勾幾個就印幾份，每份右上角用大框寫給誰。沒有勾 = 印一份、不標。
// 存在 ev.checkInCopies（不是資料表欄位，存在 extra）。
import type { ScheduleEvent } from './types';

/** 可以勾的對象（依這個順序列印） */
export const CHECK_IN_COPIES = ['檢錄', '起點', '終點', '發令', '播報', '第一接力區', '第二接力區', '第三接力區'] as const;

/** 這個賽程的檢錄名單要印給誰（依 CHECK_IN_COPIES 的順序；不認得的略過） */
export function checkInCopiesOf(ev: Pick<ScheduleEvent, 'checkInCopies'>): string[] {
  const list = Array.isArray(ev.checkInCopies) ? ev.checkInCopies : [];
  return CHECK_IN_COPIES.filter((c) => list.includes(c));
}

/** 勾／取消一個對象（存成 CHECK_IN_COPIES 的順序） */
export function toggleCheckInCopy(list: readonly string[] | undefined, copy: string): string[] {
  const set = new Set(list ?? []);
  if (set.has(copy)) set.delete(copy);
  else set.add(copy);
  return CHECK_IN_COPIES.filter((c) => set.has(c));
}
