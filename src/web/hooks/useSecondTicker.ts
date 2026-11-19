// 每秒更新一次的共用計時器（數位時鐘用）：
// 全部元件共用一個計時器；分頁切到背景時停止，回到前景時立刻對時。
// 只有呼叫 useSecondTicker 的元件會每秒重畫，其他畫面不受影響。
import { useSyncExternalStore } from 'react';

const listeners = new Set<() => void>();
let current = Math.floor(Date.now() / 1000);
let timer: ReturnType<typeof setTimeout> | null = null;

const hidden = () => typeof document !== 'undefined' && document.visibilityState === 'hidden';

function tick() {
  const next = Math.floor(Date.now() / 1000);
  if (next !== current) {
    current = next;
    for (const l of listeners) l();
  }
}

function schedule() {
  stop();
  if (!listeners.size || hidden()) return;
  // 對齊到下一個整秒（多 20ms 保險），秒數才不會跳兩格或停一格
  timer = setTimeout(() => {
    timer = null;
    tick();
    schedule();
  }, 1000 - (Date.now() % 1000) + 20);
}

function stop() {
  if (timer) clearTimeout(timer);
  timer = null;
}

function onVisibility() {
  if (hidden()) stop();
  else {
    tick();
    schedule();
  }
}

function subscribe(cb: () => void) {
  listeners.add(cb);
  if (listeners.size === 1) {
    if (typeof document !== 'undefined') document.addEventListener('visibilitychange', onVisibility);
    tick();
    schedule();
  }
  return () => {
    listeners.delete(cb);
    if (!listeners.size) {
      stop();
      if (typeof document !== 'undefined') document.removeEventListener('visibilitychange', onVisibility);
    }
  };
}

const snapshot = () => current;

/** 現在時間（Unix 秒），每秒更新 */
export function useSecondTicker(): number {
  return useSyncExternalStore(subscribe, snapshot, snapshot);
}
