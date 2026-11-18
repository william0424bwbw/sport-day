import { useEffect } from 'react';
import { useLocation } from 'react-router';
import { UpdatePrompt } from './components/common/UpdatePrompt';
import { RecordApp } from './features/results/RecordApp';
import { useAutoAudiences } from './hooks/useAutoAudiences';
import { useIsDesktop } from './hooks/useIsDesktop';
import { DesktopApp } from './layouts/DesktopApp';
import { MobileApp } from './layouts/MobileApp';
import { startSync } from './services/sync';
import { ToastViewport } from './ui/Toast';

/** 依螢幕寬度切換排版；兩種排版功能相同（docs/mobile-ux.md）。/record 是紀錄組的成績登錄頁（手機、電腦同一個畫面） */
export function App() {
  const isDesktop = useIsDesktop();
  const { pathname } = useLocation();
  const onRecord = pathname === '/record' || pathname.startsWith('/record/');
  useEffect(() => startSync(), []);
  useAutoAudiences();
  return (
    <>
      {onRecord ? <RecordApp /> : isDesktop ? <DesktopApp /> : <MobileApp />}
      <ToastViewport />
      <UpdatePrompt />
    </>
  );
}
