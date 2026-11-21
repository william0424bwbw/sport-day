import { StrictMode, Suspense } from 'react';
import { createRoot } from 'react-dom/client';
import { BrowserRouter } from 'react-router';
import { App } from './App';
import { AwardListPageLazy, isAwardListPath } from './features/awardList/lazyPage';
import './index.css';

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    {/* 「獎狀名單」連結（給印獎狀的老師）：獨立的一頁，不啟動同步、不顯示其他頁面（見 features/awardList/AwardListPage.tsx） */}
    {isAwardListPath(location.pathname) ? (
      <Suspense fallback={null}>
        <AwardListPageLazy />
      </Suspense>
    ) : (
      <BrowserRouter>
        <App />
      </BrowserRouter>
    )}
  </StrictMode>,
);
