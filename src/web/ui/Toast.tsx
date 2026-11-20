import { create } from 'zustand';

interface ToastItem {
  id: number;
  text: string;
  tone: 'info' | 'success' | 'error';
}

const useToastStore = create<{ items: ToastItem[] }>(() => ({ items: [] }));

let seq = 0;
/** 顯示提示訊息（任何地方都可以呼叫，不需要 hook） */
export function toast(text: string, tone: ToastItem['tone'] = 'info') {
  const id = ++seq;
  useToastStore.setState((s) => ({ items: [...s.items, { id, text, tone }].slice(-3) }));
  setTimeout(() => useToastStore.setState((s) => ({ items: s.items.filter((t) => t.id !== id) })), 3500);
}

const tones = {
  info: 'bg-slate-900 text-white',
  success: 'bg-emerald-600 text-white',
  error: 'bg-rose-600 text-white',
};

/**
 * 放在 App 最外層一次即可。
 * 手機（< 1024px）：放在底部分頁列與「新增賽程」浮動按鈕的上方，不蓋住頂部的比賽日切換與底部按鈕；
 * 電腦：畫面上方置中。提示本身不接收點擊（pointer-events-none），就算疊在內容上也不會擋住下面的按鈕。
 */
export function ToastViewport() {
  const items = useToastStore((s) => s.items);
  return (
    <div
      aria-live="polite"
      data-testid="toast-viewport"
      className="pointer-events-none fixed inset-x-0 bottom-[calc(9rem+env(safe-area-inset-bottom,0px))] z-[100] flex flex-col items-center gap-2 px-4 lg:top-3 lg:bottom-auto"
    >
      {items.map((t) => (
        <div key={t.id} className={`max-w-md rounded-xl px-4 py-2.5 text-sm font-semibold shadow-lg ${tones[t.tone]}`}>
          {t.text}
        </div>
      ))}
    </div>
  );
}
