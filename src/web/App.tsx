import { useEffect } from 'react';
import { Navigate, Route, Routes, useLocation } from 'react-router';
import { UpdatePrompt } from './components/common/UpdatePrompt';
import { MapViewerHost } from './components/venue/VenueMaps';
import { AdminApp } from './features/admin/AdminApp';
import { FinalDrawShowPage } from './features/results/FinalDrawShow';
import { useAutoAudiences } from './hooks/useAutoAudiences';
import { useIsDesktop } from './hooks/useIsDesktop';
import { useVenueImagesLoader } from './hooks/useVenueImagesLoader';
import { DEFAULT_APP_TITLE, useMeetName } from './hooks/useMeetName';
import { DesktopApp } from './layouts/DesktopApp';
import { MobileApp } from './layouts/MobileApp';
import { withPracticePrefix } from './features/practice/practiceNav';
import { startSync } from './services/sync';
import { useSession } from './stores/session';
import { startSimClockSync } from './stores/simClockSync';
import { ToastViewport } from './ui/Toast';

const under = (pathname: string, base: string) => pathname === base || pathname.startsWith(`${base}/`);

/**
 * 依螢幕寬度切換排版；兩種排版功能相同（docs/mobile-ux.md）。
 * /admin 是後台（競賽組、紀錄組；手機、電腦同一個頁面，見 features/admin/AdminApp.tsx）。
 * 舊的成績登錄網址 /record?unit=… 轉到後台的「成績登錄」。
 */
export function App() {
  const isDesktop = useIsDesktop();
  const { pathname, search } = useLocation();
  useEffect(() => startSync(), []);
  // 練習場的模擬時間：所有裝置跟著雲端同一個時間
  useEffect(() => startSimClockSync(), []);
  useAutoAudiences();
  // 場地地圖清單（點場地名稱、檢錄地點看地圖）
  useVenueImagesLoader();
  // 網站標題 = 活動名稱（後台自己設「後台｜…」，見 AdminApp）
  const meetName = useMeetName();
  const inAdmin = under(pathname, '/admin') || under(pathname, '/record');
  const projectId = useSession((s) => s.projectId);
  useEffect(() => {
    if (!inAdmin) document.title = withPracticePrefix(meetName || DEFAULT_APP_TITLE, projectId);
  }, [meetName, inAdmin, projectId]);
  let page;
  if (under(pathname, '/record')) page = <Navigate to={`/admin/record${search}`} replace />;
  else if (under(pathname, '/admin'))
    page = (
      <Routes>
        {/* 決賽抽籤展示（投影用、全螢幕；管理者）：/admin/draw-show?unit=6-60M-男-final */}
        <Route path="/admin/draw-show" element={<FinalDrawShowPage />} />
        <Route path="/admin/:section?" element={<AdminApp />} />
        <Route path="*" element={<Navigate to={`/admin${search}`} replace />} />
      </Routes>
    );
  else page = isDesktop ? <DesktopApp /> : <MobileApp />;
  return (
    <>
      {page}
      {!inAdmin && <MapViewerHost />}
      <ToastViewport />
      <UpdatePrompt />
    </>
  );
}
