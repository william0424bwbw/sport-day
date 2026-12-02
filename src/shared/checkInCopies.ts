// 檢錄名單要印給誰：每個賽程在編輯畫面勾選（對象是設定裡的積木，預設檢錄、起點、終點、發令、司令台、第一～三接力區，
// 各校可以自己新增、改名、排序；見 blocks.ts 的 checkInCopyBlocksOf），
// 列印檢錄名單時勾幾個就印幾份，每份右上角用大框寫給誰。沒有勾 = 印一份、不標。
// 存在 ev.checkInCopies（不是資料表欄位，存在 extra），依勾選當時的積木順序存。
import type { ScheduleEvent } from './types';

/** 這個賽程的檢錄名單要印給誰（照存的順序；去掉空白、重複） */
export function checkInCopiesOf(ev: Pick<ScheduleEvent, 'checkInCopies'>): string[] {
  const list = Array.isArray(ev.checkInCopies) ? ev.checkInCopies : [];
  return [...new Set(list.filter((c): c is string => typeof c === 'string').map((c) => c.trim()).filter(Boolean))];
}

/**
 * 勾／取消一個對象；依積木順序排，積木裡已經沒有的（改名或刪掉的舊對象）接在後面，
 * 這樣舊的勾選不會不見，可以在編輯畫面取消。
 */
export function toggleCheckInCopy(list: readonly string[] | undefined, copy: string, blocks: readonly string[]): string[] {
  const set = new Set(list ?? []);
  if (set.has(copy)) set.delete(copy);
  else set.add(copy);
  return [...blocks.filter((b) => set.has(b)), ...[...set].filter((c) => !blocks.includes(c))];
}
