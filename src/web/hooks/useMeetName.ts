// 活動名稱（後台「設定」的 settings.meetName，例「大灣國小107週年校慶運動會」）：
// 網站標題、頁首、各種表格和賽程表的抬頭都用它；沒填時用系統的通用名稱。
import { meetNameOf } from '@shared/competition';
import { useProject } from '../stores/project';

/** 沒填活動名稱時的網站標題（同 index.html 的 <title>） */
export const DEFAULT_APP_TITLE = '小學運動會賽程系統';

/** 活動名稱；沒填 = 空字串 */
export function useMeetName(): string {
  return useProject((s) => meetNameOf(s.settings));
}
