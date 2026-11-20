// 離線橫幅：斷線時在畫面上方顯示一條提示（放在頂部列裡，不蓋住內容與按鈕），恢復連線後自動消失。
// 判斷：瀏覽器回報沒有網路（navigator.onLine），或同步服務連不上雲端（sync.connection === 'offline'）。
import { WifiOff } from 'lucide-react';
import { useSyncExternalStore } from 'react';
import { useSession } from '../../stores/session';
import { cn } from '../../ui/cn';

const subscribe = (cb: () => void) => {
  window.addEventListener('online', cb);
  window.addEventListener('offline', cb);
  return () => {
    window.removeEventListener('online', cb);
    window.removeEventListener('offline', cb);
  };
};
const getOnline = () => (typeof navigator === 'undefined' ? true : navigator.onLine !== false);

export function OfflineBanner({ className }: { className?: string }) {
  const browserOnline = useSyncExternalStore(subscribe, getOnline, () => true);
  const connection = useSession((s) => s.sync.connection);
  const pending = useSession((s) => s.sync.pending);
  if (browserOnline && connection !== 'offline') return null;
  return (
    <div
      role="status"
      data-testid="offline-banner"
      className={cn('flex shrink-0 items-center gap-2 bg-rose-700 px-3 py-1.5 text-sm font-bold text-white', className)}
    >
      <WifiOff className="size-4 shrink-0" aria-hidden />
      <p className="min-w-0 flex-1 leading-snug">
        目前離線，顯示的是上次下載的資料
        {pending && <span className="font-semibold">；你的修改會在恢復連線後自動上傳</span>}
      </p>
    </div>
  );
}
