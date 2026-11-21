// 獎狀名單頁面另外打包（一般頁面不用下載），打開 /award-list 時才載入
import { lazy } from 'react';

/** /award-list 是不是獎狀名單連結的頁面 */
export const isAwardListPath = (pathname: string) => pathname.replace(/\/+$/, '') === '/award-list';

export const AwardListPageLazy = lazy(() => import('./AwardListPage'));
