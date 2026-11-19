// 進入／離開練習場：記下專案代碼後重新載入頁面（所有資料、成績、名單都重新讀取，不會混到另一個專案）
import { isPracticeId, officialIdOf, practiceIdOf } from '@shared/practice';
import { KEYS, writeString } from '../../services/storage';

/** 目前頁面換成另一個專案的網址（拿掉 ?project=，改由這台裝置記住的專案決定） */
export function pathWithoutProject(loc: Pick<Location, 'pathname' | 'search' | 'hash'>): string {
  const params = new URLSearchParams(loc.search);
  params.delete('project');
  const qs = params.toString();
  return `${loc.pathname}${qs ? `?${qs}` : ''}${loc.hash}`;
}

/** 練習場的完整網址（給其他裝置打開；path 例如 '/' 或 '/admin/record'） */
export function practiceUrl(officialId: string, path = '/'): string {
  const id = practiceIdOf(officialId) ?? officialId;
  return `${location.origin}${path}?project=${encodeURIComponent(id)}`;
}

function switchTo(projectId: string) {
  writeString(KEYS.projectId, projectId);
  location.assign(pathWithoutProject(location));
}

/** 進入練習場（目前是正式專案時） */
export function enterPractice(officialId: string) {
  const id = practiceIdOf(officialId);
  if (id) switchTo(id);
}

/** 回到正式版 */
export function leavePractice(projectId: string) {
  if (isPracticeId(projectId)) switchTo(officialIdOf(projectId));
}

/** 分頁標題：練習場前面加「【練習】」 */
export function withPracticePrefix(title: string, projectId: string): string {
  return isPracticeId(projectId) ? `【練習】${title}` : title;
}
